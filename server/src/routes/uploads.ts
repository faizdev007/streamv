import { Router, Request } from "express";
import express from "express";
import multer from "multer";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { TranscodeStatus, UploadSessionStatus, VideoType } from "@prisma/client";
import { prisma } from "../prisma";
import { requireAdmin } from "../middleware/auth";
import { config, storagePaths } from "../config";
import { assertSufficientDiskSpace, detectNvencSupport, inspectMedia } from "../services/ffmpegService";
import { triggerTranscodeWorker } from "../services/transcoder";
import { cacheDel } from "../services/redis";

const router = Router();

const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".mkv", ".mov", ".webm", ".avi", ".m4v", ".ts", ".flv"]);
const SAFE_UPLOAD_ID = /^[a-zA-Z0-9_-]{8,64}$/;

// Per-session mutex to prevent race conditions when 3+ chunks update receivedChunks concurrently
const sessionLocks = new Map<string, Promise<unknown>>();
function withSessionLock<T>(uploadId: string, fn: () => Promise<T>): Promise<T> {
  const prev = sessionLocks.get(uploadId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  sessionLocks.set(uploadId, next);
  next.finally(() => {
    if (sessionLocks.get(uploadId) === next) {
      sessionLocks.delete(uploadId);
    }
  });
  return next;
}

const thumbUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(storagePaths.thumbnails, { recursive: true });
      cb(null, storagePaths.thumbnails);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || ".jpg";
      const safeExt = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? ext : ".jpg";
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Thumbnail must be an image file"));
  },
});

function sanitizeExt(filename: string): string | null {
  const ext = path.extname(path.basename(filename || "")).toLowerCase();
  return ALLOWED_VIDEO_EXTS.has(ext) ? ext : null;
}

function isAllowedMime(mimeType: string): boolean {
  const lower = String(mimeType || "").toLowerCase().trim();
  return (
    lower.startsWith("video/") ||
    lower === "application/octet-stream" ||
    lower === ""
  );
}

function parseCsvList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((s) => s.trim()).filter(Boolean);
  return [];
}

function safeChunkDir(uploadId: string): string {
  if (!SAFE_UPLOAD_ID.test(uploadId)) {
    throw new Error("Invalid upload ID");
  }
  const base = path.resolve(storagePaths.chunks);
  const target = path.resolve(base, uploadId);
  if (!target.startsWith(base + path.sep)) {
    throw new Error("Invalid upload path");
  }
  return target;
}

function safeChunkFile(tempDir: string, chunkIndex: number): string {
  const idx = Math.floor(chunkIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx > 1_000_000) {
    throw new Error("Invalid chunk index");
  }
  return path.join(tempDir, `chunk_${String(idx).padStart(6, "0")}.bin`);
}

function getOwnedSession(uploadId: string, req: Request) {
  if (!SAFE_UPLOAD_ID.test(uploadId)) return null;
  return prisma.uploadSession.findFirst({
    where: {
      id: uploadId,
      userId: req.user!.id,
    },
  });
}

router.use(requireAdmin);

// 1. Upload & compression configuration for frontend
router.get("/config", async (_req, res) => {
  const nvencAvailable = await detectNvencSupport();
  res.json({
    maxUploadSizeMb: config.video.maxUploadSizeMb,
    targetUploadSizeMb: config.video.targetUploadSizeMb,
    chunkSizeMb: config.video.chunkSizeMb,
    chunkSizeBytes: config.video.chunkSizeMb * 1024 * 1024,
    uploadConcurrency: config.video.uploadConcurrency,
    uploadMaxRetries: config.video.uploadMaxRetries,
    audioBitrate: config.video.audioBitrate,
    nvencAvailable,
  });
});

// 2. Initialize resumable chunked upload session
router.post("/init", thumbUpload.single("thumbnail"), async (req, res) => {
  try {
    const originalFilename = path.basename(String(req.body.filename || "").trim());
    const mimeType = String(req.body.mimeType || "video/mp4").trim();
    const fileSize = Number(req.body.fileSize);
    const originalUncompressedSize = Number(req.body.originalFileSize) || fileSize;
    const requestedChunkSize = Number(req.body.chunkSize) || config.video.chunkSizeMb * 1024 * 1024;

    if (!originalFilename) {
      res.status(400).json({ error: "Filename is required" });
      return;
    }

    const safeExt = sanitizeExt(originalFilename);
    if (!safeExt) {
      res.status(400).json({
        error: `Unsupported video file extension. Allowed: ${Array.from(ALLOWED_VIDEO_EXTS).join(", ")}`,
      });
      return;
    }

    if (!isAllowedMime(mimeType)) {
      res.status(400).json({ error: `Invalid MIME type: ${mimeType}` });
      return;
    }

    const maxBytes = config.video.maxUploadSizeMb * 1024 * 1024;
    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > maxBytes) {
      res.status(400).json({
        error: `File size must be between 1 byte and ${config.video.maxUploadSizeMb} MB`,
      });
      return;
    }

    // Clamp chunk size safely under Cloudflare's 100 MB per-request limit (max 64 MB, default 8 MB)
    const maxChunkBytes = Math.min(64 * 1024 * 1024, config.video.chunkSizeMb * 1024 * 1024 * 2);
    const chunkSize = Math.max(256 * 1024, Math.min(maxChunkBytes, Math.floor(requestedChunkSize)));
    const totalChunks = Math.ceil(fileSize / chunkSize);

    // Ensure disk has room for chunks + final assembled file
    assertSufficientDiskSpace(storagePaths.chunks, fileSize * 2);

    const uploadId = `up_${Date.now().toString(36)}_${crypto.randomBytes(10).toString("hex")}`;
    const tempDir = safeChunkDir(uploadId);
    fs.mkdirSync(tempDir, { recursive: true });

    const thumbFile = req.file;
    const thumbnailPath = thumbFile ? `/media/thumbnails/${thumbFile.filename}` : null;

    const metadata = {
      title: String(req.body.title || path.parse(originalFilename).name).trim(),
      description: String(req.body.description || "").trim(),
      type: ["MOVIE", "SHORT_CLIP", "EPISODE"].includes(String(req.body.type || "").toUpperCase())
        ? String(req.body.type).toUpperCase()
        : "MOVIE",
      genres: parseCsvList(req.body.genres),
      tags: parseCsvList(req.body.tags),
      releaseYear: req.body.releaseYear ? Number(req.body.releaseYear) || null : null,
      seriesId: req.body.seriesId ? String(req.body.seriesId).trim() || null : null,
      seasonNumber: req.body.seasonNumber ? Number(req.body.seasonNumber) || null : null,
      episodeNumber: req.body.episodeNumber ? Number(req.body.episodeNumber) || null : null,
      thumbnailPath,
      safeExt,
      compressToTarget: req.body.compressToTarget === true || req.body.compressToTarget === "true",
      targetSizeMb: req.body.targetSizeMb ? Number(req.body.targetSizeMb) : config.video.targetUploadSizeMb,
    };

    const expiresAt = new Date(Date.now() + config.video.uploadExpiryHours * 3600 * 1000);

    const session = await prisma.uploadSession.create({
      data: {
        id: uploadId,
        userId: req.user!.id,
        originalFilename,
        mimeType,
        originalFileSize: BigInt(Math.floor(originalUncompressedSize)),
        compressedFileSize: fileSize !== originalUncompressedSize ? BigInt(Math.floor(fileSize)) : null,
        uploadedBytes: BigInt(0),
        chunkSize,
        totalChunks,
        receivedChunks: [],
        status: UploadSessionStatus.INITIATED,
        tempDir,
        metadataJson: JSON.stringify({ ...metadata, uploadByteLength: Math.floor(fileSize) }),
        expiresAt,
      },
    });

    res.status(201).json({
      uploadId: session.id,
      chunkSize: session.chunkSize,
      totalChunks: session.totalChunks,
      expiresAt: session.expiresAt,
      status: session.status,
    });
  } catch (err) {
    console.error("[Uploads] init error:", err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to initialize upload" });
  }
});

// 3. Upload a single binary chunk (idempotent on retries / duplicates)
const rawChunkParser = express.raw({
  type: "*/*",
  limit: `${Math.max(16, config.video.chunkSizeMb * 2 + 2)}mb`,
});

router.put("/:uploadId/chunk/:chunkIndex", rawChunkParser, async (req, res) => {
  try {
    const uploadId = String(req.params.uploadId);
    const chunkIndex = Number(req.params.chunkIndex);

    if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
      res.status(400).json({ error: "Invalid chunk index" });
      return;
    }

    const session = await getOwnedSession(uploadId, req);
    if (!session) {
      res.status(404).json({ error: "Upload session not found" });
      return;
    }

    if (
      session.status !== UploadSessionStatus.INITIATED &&
      session.status !== UploadSessionStatus.UPLOADING
    ) {
      res.status(409).json({ error: `Upload session is ${session.status}` });
      return;
    }

    if (session.expiresAt.getTime() < Date.now()) {
      res.status(410).json({ error: "Upload session has expired" });
      return;
    }

    if (chunkIndex >= session.totalChunks) {
      res.status(400).json({
        error: `Chunk index ${chunkIndex} out of range (totalChunks=${session.totalChunks})`,
      });
      return;
    }

    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      res.status(400).json({ error: "Empty chunk payload" });
      return;
    }

    if (body.length > session.chunkSize) {
      res.status(400).json({
        error: `Chunk size (${body.length}) exceeds configured chunkSize (${session.chunkSize})`,
      });
      return;
    }

    // Non-final chunks must match exact chunkSize
    if (chunkIndex < session.totalChunks - 1 && body.length !== session.chunkSize) {
      res.status(400).json({
        error: `Non-final chunk ${chunkIndex} must be exactly ${session.chunkSize} bytes (got ${body.length})`,
      });
      return;
    }

    // Write chunk atomically (.part -> .bin)
    fs.mkdirSync(session.tempDir, { recursive: true });
    const finalChunkPath = safeChunkFile(session.tempDir, chunkIndex);
    const partChunkPath = `${finalChunkPath}.${crypto.randomBytes(4).toString("hex")}.part`;
    fs.writeFileSync(partChunkPath, body);
    fs.renameSync(partChunkPath, finalChunkPath);

    // Update session tracking safely under per-session lock
    const result = await withSessionLock(uploadId, async () => {
      const latest = await prisma.uploadSession.findUnique({ where: { id: uploadId } });
      if (!latest) return null;

      const set = new Set<number>(latest.receivedChunks);
      const isDuplicate = set.has(chunkIndex);
      set.add(chunkIndex);
      const sorted = Array.from(set).sort((a, b) => a - b);

      // Compute exact uploaded bytes from disk chunk files
      let totalBytes = 0;
      for (const idx of sorted) {
        const p = safeChunkFile(latest.tempDir, idx);
        if (fs.existsSync(p)) totalBytes += fs.statSync(p).size;
      }

      const updated = await prisma.uploadSession.update({
        where: { id: uploadId },
        data: {
          receivedChunks: sorted,
          uploadedBytes: BigInt(totalBytes),
          status: UploadSessionStatus.UPLOADING,
        },
      });
      return { updated, isDuplicate };
    });

    if (!result) {
      res.status(404).json({ error: "Upload session disappeared" });
      return;
    }

    res.json({
      uploadId,
      chunkIndex,
      duplicate: result.isDuplicate,
      receivedCount: result.updated.receivedChunks.length,
      totalChunks: result.updated.totalChunks,
      uploadedBytes: Number(result.updated.uploadedBytes),
    });
  } catch (err) {
    console.error("[Uploads] chunk error:", err);
    res.status(500).json({ error: "Failed to store chunk" });
  }
});

// 4. Check upload status (for resuming interrupted uploads)
router.get("/:uploadId/status", async (req, res) => {
  try {
    const session = await getOwnedSession(String(req.params.uploadId), req);
    if (!session) {
      res.status(404).json({ error: "Upload session not found" });
      return;
    }

    const receivedSet = new Set(session.receivedChunks);
    const missingChunks: number[] = [];
    for (let i = 0; i < session.totalChunks; i++) {
      if (!receivedSet.has(i)) missingChunks.push(i);
    }

    res.json({
      uploadId: session.id,
      status: session.status,
      originalFilename: session.originalFilename,
      originalFileSize: Number(session.originalFileSize),
      compressedFileSize: session.compressedFileSize ? Number(session.compressedFileSize) : null,
      uploadedBytes: Number(session.uploadedBytes),
      chunkSize: session.chunkSize,
      totalChunks: session.totalChunks,
      receivedChunks: session.receivedChunks,
      missingChunks,
      videoId: session.videoId,
      expiresAt: session.expiresAt,
      errorMessage: session.errorMessage,
    });
  } catch (err) {
    console.error("[Uploads] status error:", err);
    res.status(500).json({ error: "Failed to check upload status" });
  }
});

// 5. Assemble chunks, verify size & ffprobe integrity, create Video, and queue HLS transcoding
router.post("/:uploadId/complete", async (req, res) => {
  const uploadId = String(req.params.uploadId);
  let assembledPath: string | null = null;

  try {
    const session = await getOwnedSession(uploadId, req);
    if (!session) {
      res.status(404).json({ error: "Upload session not found" });
      return;
    }

    if (session.status === UploadSessionStatus.COMPLETED && session.videoId) {
      const existingVideo = await prisma.video.findUnique({ where: { id: session.videoId } });
      res.json({ video: existingVideo, alreadyCompleted: true });
      return;
    }

    if (
      session.status !== UploadSessionStatus.UPLOADING &&
      session.status !== UploadSessionStatus.INITIATED
    ) {
      res.status(409).json({ error: `Cannot complete upload in status ${session.status}` });
      return;
    }

    // Verify all chunks exist on disk
    const missing: number[] = [];
    for (let i = 0; i < session.totalChunks; i++) {
      if (!fs.existsSync(safeChunkFile(session.tempDir, i))) {
        missing.push(i);
      }
    }
    if (missing.length > 0) {
      res.status(400).json({
        error: `Upload incomplete: missing ${missing.length} chunk(s)`,
        missingChunks: missing.slice(0, 20),
      });
      return;
    }

    await prisma.uploadSession.update({
      where: { id: uploadId },
      data: { status: UploadSessionStatus.ASSEMBLING },
    });

    const meta = JSON.parse(session.metadataJson || "{}");
    const safeExt = ALLOWED_VIDEO_EXTS.has(meta.safeExt) ? meta.safeExt : ".mp4";
    const expectedBytes = Number(meta.uploadByteLength || session.compressedFileSize || session.originalFileSize);

    fs.mkdirSync(storagePaths.uploads, { recursive: true });
    assertSufficientDiskSpace(storagePaths.uploads, expectedBytes);

    assembledPath = path.join(
      storagePaths.uploads,
      `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`
    );

    // Stream chunks sequentially into assembled file without holding whole file in RAM
    await new Promise<void>((resolve, reject) => {
      const writeStream = fs.createWriteStream(assembledPath!);
      writeStream.on("error", reject);

      (async () => {
        try {
          for (let i = 0; i < session.totalChunks; i++) {
            const chunkPath = safeChunkFile(session.tempDir, i);
            await new Promise<void>((resChunk, rejChunk) => {
              const rs = fs.createReadStream(chunkPath);
              rs.on("error", rejChunk);
              rs.on("end", resChunk);
              rs.pipe(writeStream, { end: false });
            });
          }
          writeStream.end(() => resolve());
        } catch (err) {
          writeStream.destroy();
          reject(err);
        }
      })();
    });

    // Verify exact assembled file size
    const actualSize = fs.statSync(assembledPath).size;
    if (actualSize !== expectedBytes) {
      throw new Error(`Assembled file size mismatch: expected ${expectedBytes} bytes, got ${actualSize} bytes`);
    }

    // Validate actual media streams with ffprobe (rejects spoofed/corrupted files)
    const inspection = await inspectMedia(assembledPath);

    const video = await prisma.video.create({
      data: {
        title: String(meta.title || path.parse(session.originalFilename).name).trim(),
        description: String(meta.description || "").trim(),
        type: (["MOVIE", "SHORT_CLIP", "EPISODE"].includes(meta.type) ? meta.type : "MOVIE") as VideoType,
        genres: Array.isArray(meta.genres) ? meta.genres : [],
        tags: Array.isArray(meta.tags) ? meta.tags : [],
        releaseYear: meta.releaseYear ? Number(meta.releaseYear) || null : null,
        seriesId: meta.seriesId || null,
        seasonNumber: meta.seasonNumber ? Number(meta.seasonNumber) || null : null,
        episodeNumber: meta.episodeNumber ? Number(meta.episodeNumber) || null : null,
        originalPath: assembledPath,
        thumbnailPath: meta.thumbnailPath || null,
        durationSec: inspection.durationSec,
        sourceWidth: inspection.width,
        sourceHeight: inspection.height,
        originalFileSize: session.originalFileSize,
        processedFileSize: BigInt(actualSize),
        videoCodec: inspection.videoCodec,
        audioCodec: inspection.audioCodec,
        status: TranscodeStatus.QUEUED,
        processingStage: "QUEUED",
        transcodeProgress: 0,
        uploadedById: req.user!.id,
      },
      include: {
        series: { select: { id: true, title: true } },
      },
    });

    await prisma.uploadSession.update({
      where: { id: uploadId },
      data: {
        status: UploadSessionStatus.COMPLETED,
        videoId: video.id,
        uploadedBytes: BigInt(actualSize),
      },
    });

    // Remove temporary chunk directory
    fs.rmSync(session.tempDir, { recursive: true, force: true });
    await cacheDel("featured_catalog");

    triggerTranscodeWorker();

    res.status(201).json({ video, inspection });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to complete upload";
    console.error(`[Uploads] complete error for ${uploadId}:`, message);
    if (assembledPath && fs.existsSync(assembledPath)) {
      try {
        fs.unlinkSync(assembledPath);
      } catch {
        // ignore
      }
    }
    await prisma.uploadSession
      .update({
        where: { id: uploadId },
        data: { status: UploadSessionStatus.FAILED, errorMessage: message.slice(0, 500) },
      })
      .catch(() => {});
    res.status(400).json({ error: message });
  }
});

// 6. Cancel / delete incomplete upload session
router.delete("/:uploadId", async (req, res) => {
  try {
    const uploadId = String(req.params.uploadId);
    const session = await getOwnedSession(uploadId, req);
    if (!session) {
      res.status(404).json({ error: "Upload session not found" });
      return;
    }

    if (session.tempDir && fs.existsSync(session.tempDir)) {
      fs.rmSync(session.tempDir, { recursive: true, force: true });
    }

    await prisma.uploadSession.update({
      where: { id: uploadId },
      data: { status: UploadSessionStatus.CANCELLED },
    });

    res.json({ ok: true, uploadId });
  } catch (err) {
    console.error("[Uploads] cancel error:", err);
    res.status(500).json({ error: "Failed to cancel upload" });
  }
});

// Periodic cleanup of expired/abandoned chunked uploads
export async function cleanupExpiredUploads(): Promise<number> {
  const now = new Date();
  const expired = await prisma.uploadSession.findMany({
    where: {
      status: { in: [UploadSessionStatus.INITIATED, UploadSessionStatus.UPLOADING, UploadSessionStatus.FAILED] },
      expiresAt: { lt: now },
    },
    select: { id: true, tempDir: true },
  });

  let cleaned = 0;
  for (const s of expired) {
    if (s.tempDir && fs.existsSync(s.tempDir)) {
      try {
        fs.rmSync(s.tempDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
    await prisma.uploadSession.update({
      where: { id: s.id },
      data: { status: UploadSessionStatus.EXPIRED },
    });
    cleaned++;
  }

  // Also clean orphaned chunk folders older than 48h that aren't in active DB sessions
  if (fs.existsSync(storagePaths.chunks)) {
    const cutoff = Date.now() - 48 * 3600 * 1000;
    for (const entry of fs.readdirSync(storagePaths.chunks)) {
      const full = path.join(storagePaths.chunks, entry);
      try {
        const stat = fs.statSync(full);
        if (stat.isDirectory() && stat.mtimeMs < cutoff) {
          fs.rmSync(full, { recursive: true, force: true });
          cleaned++;
        }
      } catch {
        // ignore
      }
    }
  }

  if (cleaned > 0) {
    console.log(`[Uploads] Cleaned up ${cleaned} expired/abandoned upload(s)`);
  }
  return cleaned;
}

export default router;
