import { spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Server as SocketIOServer } from "socket.io";
import { TranscodeStatus } from "@prisma/client";
import { prisma } from "../prisma";
import { config, storagePaths } from "../config";
import {
  assertSufficientDiskSpace,
  detectNvencSupport,
  inspectMedia,
  MediaInspection,
} from "./ffmpegService";
import { cacheDel } from "./redis";

interface Rendition {
  label: string;
  height: number;
  videoBitrate: string;
  maxrate: string;
  bufsize: string;
  audioBitrate: string;
  bandwidth: number;
}

const ALL_RENDITIONS: Rendition[] = [
  {
    label: "480p",
    height: 480,
    videoBitrate: "1400k",
    maxrate: "1550k",
    bufsize: "2200k",
    audioBitrate: config.video.audioBitrate || "96k",
    bandwidth: 1550000,
  },
  {
    label: "720p",
    height: 720,
    videoBitrate: "2800k",
    maxrate: "3000k",
    bufsize: "4200k",
    audioBitrate: "128k",
    bandwidth: 3000000,
  },
  {
    label: "1080p",
    height: 1080,
    videoBitrate: "5000k",
    maxrate: "5350k",
    bufsize: "7500k",
    audioBitrate: "128k",
    bandwidth: 5200000,
  },
];

let ioInstance: SocketIOServer | null = null;
let isWorkerRunning = false;

export function setTranscoderSocket(io: SocketIOServer) {
  ioInstance = io;
}

function emitProgress(
  videoId: string,
  status: TranscodeStatus,
  progress: number,
  extra?: Record<string, unknown>
) {
  if (ioInstance) {
    ioInstance.emit("transcode:update", {
      videoId,
      status,
      transcodeProgress: progress,
      ...extra,
    });
  }
}

function runFfmpegFrame(args: string[], outputPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn("ffmpeg", args, { stdio: "ignore" });
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      resolve(false);
    }, 30_000);
    proc.on("close", (code) => {
      clearTimeout(timer);
      try {
        resolve(code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0);
      } catch {
        resolve(false);
      }
    });
    proc.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

export async function generateThumbnail(
  inputPath: string,
  outputPath: string,
  seekSec: number
): Promise<void> {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const targetSeek = Math.max(0, Math.floor(seekSec));
  const fallbackSeek = Math.min(5, targetSeek);

  const strategies: string[][] = [
    [
      "-y",
      "-ss",
      String(targetSeek),
      "-i",
      inputPath,
      "-frames:v",
      "1",
      "-vf",
      "scale=640:-2",
      "-strict",
      "unofficial",
      "-q:v",
      "3",
      "-update",
      "1",
      outputPath,
    ],
    [
      "-y",
      "-i",
      inputPath,
      "-ss",
      String(fallbackSeek),
      "-frames:v",
      "1",
      "-vf",
      "scale=640:-2",
      "-strict",
      "unofficial",
      "-q:v",
      "3",
      "-update",
      "1",
      outputPath,
    ],
    [
      "-y",
      "-i",
      inputPath,
      "-frames:v",
      "1",
      "-vf",
      "scale=640:-2",
      "-strict",
      "unofficial",
      "-q:v",
      "3",
      "-update",
      "1",
      outputPath,
    ],
  ];

  for (const args of strategies) {
    if (await runFfmpegFrame(args, outputPath)) return;
  }
  throw new Error("Thumbnail generation failed across all FFmpeg fallback strategies");
}

export function generatePreviewSprite(
  inputPath: string,
  hlsVideoDir: string,
  videoId: string,
  durationSec: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(hlsVideoDir, { recursive: true });
    const safeDuration = Math.max(1, durationSec);
    const interval = Math.max(1, Math.ceil(safeDuration / 100));
    const count = Math.max(1, Math.ceil(safeDuration / interval));
    const cols = Math.min(10, count);
    const rows = Math.ceil(count / cols);
    const width = 160;
    const height = 90;

    const spritePath = path.join(hlsVideoDir, "preview_sprite.jpg");
    const metaPath = path.join(hlsVideoDir, "preview_meta.json");

    const vf = `fps=1/${interval},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,tile=${cols}x${rows}`;
    const args = [
      "-y",
      "-i",
      inputPath,
      "-vf",
      vf,
      "-frames:v",
      "1",
      "-strict",
      "unofficial",
      "-q:v",
      "5",
      "-update",
      "1",
      spritePath,
    ];

    const proc = spawn("ffmpeg", args);
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("Preview sprite generation timed out"));
    }, 180_000);

    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(spritePath)) {
        const meta = {
          spriteUrl: `/api/stream/${videoId}/preview_sprite.jpg`,
          interval,
          width,
          height,
          cols,
          rows,
          count,
        };
        fs.writeFileSync(metaPath, JSON.stringify(meta), "utf-8");
        resolve();
      } else {
        reject(new Error(`Preview sprite generation failed (${code}): ${stderr.slice(-300)}`));
      }
    });
  });
}

function selectRenditions(sourceHeight: number): Rendition[] {
  // Never upscale; include 480p, 720p, 1080p up to sourceHeight (or 480p minimum rung for smaller clips)
  const selected = ALL_RENDITIONS.filter((r) => r.height <= sourceHeight);
  if (selected.length === 0) {
    return [ALL_RENDITIONS[0]];
  }
  return selected;
}

/**
 * Checks if a rendition can skip video re-encoding and use stream copy (-c:v copy).
 */
function canStreamCopyVideo(probe: MediaInspection, rung: Rendition): boolean {
  const heightMatches = Math.abs(probe.height - rung.height) <= 16;
  const reasonableBitrate = probe.bitrateBps === 0 || probe.bitrateBps <= rung.bandwidth * 1.4;
  return probe.isH264Compatible && heightMatches && reasonableBitrate;
}

function runFfmpegJob(
  args: string[],
  durationSec: number,
  onProgress: (ratio: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", args);
    let stderr = "";
    const timeoutMs = config.video.processingTimeoutSec * 1000;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGTERM");
      setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, 3000).unref();
      reject(new Error(`FFmpeg HLS job timed out after ${config.video.processingTimeoutSec}s`));
    }, timeoutMs);

    proc.stdout.on("data", (chunk) => {
      const lines = chunk.toString().split("\n");
      for (const line of lines) {
        if (line.startsWith("out_time_us=") && durationSec > 0) {
          const us = parseInt(line.split("=")[1], 10);
          if (!Number.isNaN(us)) {
            onProgress(Math.min(1, Math.max(0, us / 1_000_000 / durationSec)));
          }
        }
      }
    });

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-4000);
    });

    proc.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return;
      if (code === 0) {
        onProgress(1);
        resolve();
      } else {
        reject(new Error(`FFmpeg HLS failed (exit ${code}): ${stderr.slice(-400)}`));
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      if (!timedOut) reject(err);
    });
  });
}

/**
 * Packages a stream-copy compatible rendition with zero video re-encoding
 * (-c:v copy -c:a copy when audio is AAC, or -c:v copy -c:a aac for incompatible audio).
 */
async function packageStreamCopyRendition(
  inputPath: string,
  outDir: string,
  rung: Rendition,
  probe: MediaInspection,
  keyInfoPath: string,
  onProgress: (ratio: number) => void
): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  const playlistPath = path.join(outDir, "index.m3u8");
  const segmentPattern = path.join(outDir, "seg_%04d.ts");

  const audioArgs = !probe.hasAudio
    ? ["-an"]
    : probe.isAacCompatible
      ? ["-c:a", "copy"]
      : ["-c:a", "aac", "-b:a", rung.audioBitrate, "-ac", "2", "-ar", "48000"];

  const args = [
    "-y",
    "-i",
    inputPath,
    "-c:v",
    "copy",
    ...audioArgs,
    "-f",
    "hls",
    "-hls_time",
    "4",
    "-hls_playlist_type",
    "vod",
    "-hls_flags",
    "independent_segments",
    "-hls_key_info_file",
    keyInfoPath,
    "-hls_segment_filename",
    segmentPattern,
    "-progress",
    "pipe:1",
    "-nostats",
    playlistPath,
  ];

  await runFfmpegJob(args, probe.durationSec, onProgress);
}

/**
 * Single-decode multi-output FFmpeg filter graph: decodes the source ONCE and encodes
 * all required HLS renditions in parallel within a single FFmpeg process (NVENC GPU or libx264 CPU).
 */
async function transcodeMultiOutputHls(
  inputPath: string,
  hlsVideoDir: string,
  rungs: Rendition[],
  probe: MediaInspection,
  keyInfoPath: string,
  useNvenc: boolean,
  onProgress: (ratio: number) => void
): Promise<void> {
  if (rungs.length === 0) return;

  for (const r of rungs) {
    fs.mkdirSync(path.join(hlsVideoDir, r.label), { recursive: true });
  }

  const splitLabels = rungs.map((_, i) => `[v${i}]`).join("");
  const scaleChains = rungs
    .map((r, i) => `[v${i}]scale=-2:${Math.min(r.height, probe.height)}:flags=lanczos[v${i}out]`)
    .join(";");
  const filterComplex =
    rungs.length === 1
      ? `[0:v]scale=-2:${Math.min(rungs[0].height, probe.height)}:flags=lanczos[v0out]`
      : `[0:v]split=${rungs.length}${splitLabels};${scaleChains}`;

  const args: string[] = ["-y", "-i", inputPath, "-filter_complex", filterComplex];

  for (let i = 0; i < rungs.length; i++) {
    const r = rungs[i];
    const outDir = path.join(hlsVideoDir, r.label);
    const playlistPath = path.join(outDir, "index.m3u8");
    const segmentPattern = path.join(outDir, "seg_%04d.ts");

    args.push("-map", `[v${i}out]`);
    if (probe.hasAudio) {
      args.push("-map", "0:a:0");
    }

    if (useNvenc) {
      args.push(
        "-c:v",
        "h264_nvenc",
        "-preset",
        "p4",
        "-rc",
        "vbr",
        "-b:v",
        r.videoBitrate,
        "-maxrate",
        r.maxrate,
        "-bufsize",
        r.bufsize,
        "-pix_fmt",
        "yuv420p",
        "-g",
        "48",
        "-keyint_min",
        "48"
      );
    } else {
      args.push(
        "-c:v",
        "libx264",
        "-profile:v",
        "main",
        "-crf",
        "21",
        "-preset",
        "veryfast",
        "-b:v",
        r.videoBitrate,
        "-maxrate",
        r.maxrate,
        "-bufsize",
        r.bufsize,
        "-pix_fmt",
        "yuv420p",
        "-g",
        "48",
        "-keyint_min",
        "48",
        "-sc_threshold",
        "0"
      );
    }

    if (probe.hasAudio) {
      if (probe.isAacCompatible) {
        args.push("-c:a", "copy");
      } else {
        args.push("-c:a", "aac", "-b:a", r.audioBitrate, "-ac", "2", "-ar", "48000");
      }
    } else {
      args.push("-an");
    }

    args.push(
      "-f",
      "hls",
      "-hls_time",
      "4",
      "-hls_playlist_type",
      "vod",
      "-hls_flags",
      "independent_segments",
      "-hls_key_info_file",
      keyInfoPath,
      "-hls_segment_filename",
      segmentPattern,
      playlistPath
    );
  }

  args.push("-progress", "pipe:1", "-nostats");
  await runFfmpegJob(args, probe.durationSec, onProgress);
}

async function processVideo(videoId: string) {
  const video = await prisma.video.findUnique({ where: { id: videoId } });
  if (!video) return;

  console.log(`[Transcoder] Starting video ${video.id} (${video.title})`);

  await prisma.video.update({
    where: { id: videoId },
    data: {
      status: TranscodeStatus.PROCESSING,
      processingStage: "INSPECTING",
      transcodeProgress: 2,
      transcodeError: null,
    },
  });
  emitProgress(videoId, TranscodeStatus.PROCESSING, 2, { processingStage: "INSPECTING" });

  let keyInfoPath: string | null = null;

  try {
    const inputPath = video.originalPath;
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Uploaded source file not found: ${inputPath}`);
    }

    const probe = await inspectMedia(inputPath);
    assertSufficientDiskSpace(storagePaths.hls, Math.max(probe.fileSizeBytes * 2, 100 * 1024 * 1024));
    const renditions = selectRenditions(probe.height);
    const useNvenc = await detectNvencSupport();

    // Generate thumbnail if not already provided
    let thumbnailRelPath = video.thumbnailPath;
    if (!thumbnailRelPath) {
      const thumbFilename = `${videoId}.jpg`;
      const thumbAbsPath = path.join(storagePaths.thumbnails, thumbFilename);
      const seekSec = probe.durationSec > 4 ? probe.durationSec * 0.15 : 0;
      try {
        await generateThumbnail(inputPath, thumbAbsPath, seekSec);
        thumbnailRelPath = `/media/thumbnails/${thumbFilename}`;
      } catch (thumbErr) {
        console.warn(`[Transcoder] Thumbnail warning for ${videoId}:`, thumbErr);
      }
    }

    await prisma.video.update({
      where: { id: videoId },
      data: {
        durationSec: probe.durationSec,
        sourceWidth: probe.width,
        sourceHeight: probe.height,
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        originalFileSize: video.originalFileSize || BigInt(probe.fileSizeBytes),
        thumbnailPath: thumbnailRelPath,
        processingStage: "GENERATING_HLS",
        transcodeProgress: 5,
      },
    });
    emitProgress(videoId, TranscodeStatus.PROCESSING, 5, {
      durationSec: probe.durationSec,
      thumbnailPath: thumbnailRelPath,
      processingStage: "GENERATING_HLS",
    });

    const hlsVideoDir = path.join(storagePaths.hls, videoId);
    fs.rmSync(hlsVideoDir, { recursive: true, force: true });
    fs.mkdirSync(hlsVideoDir, { recursive: true });

    // Generate per-video AES-128 encryption key so HLS segments cannot be stolen/played externally
    fs.mkdirSync(storagePaths.keys, { recursive: true });
    const keyPath = path.join(storagePaths.keys, `${videoId}.key`);
    keyInfoPath = path.join(storagePaths.keys, `${videoId}.keyinfo`);
    fs.writeFileSync(keyPath, crypto.randomBytes(16));
    const ivHex = crypto.randomBytes(16).toString("hex");
    fs.writeFileSync(keyInfoPath, `/api/stream/${videoId}/key\n${keyPath}\n${ivHex}\n`, "utf-8");

    // Partition renditions: avoid unnecessary re-encoding via stream copy where compatible
    const copyRungs = renditions.filter((r) => canStreamCopyVideo(probe, r));
    const encodeRungs = renditions.filter((r) => !canStreamCopyVideo(probe, r));

    let lastReportedPct = 5;
    const reportPct = (pct: number) => {
      const clamped = Math.min(96, Math.max(5, Math.round(pct)));
      if (clamped >= lastReportedPct + 3 || clamped === 96) {
        lastReportedPct = clamped;
        prisma.video
          .update({ where: { id: videoId }, data: { transcodeProgress: clamped } })
          .catch(() => {});
        emitProgress(videoId, TranscodeStatus.PROCESSING, clamped, {
          processingStage: "GENERATING_HLS",
        });
      }
    };

    const copyWeight = copyRungs.length > 0 && encodeRungs.length > 0 ? 15 : copyRungs.length > 0 ? 90 : 0;
    const encodeWeight = 90 - copyWeight;

    // 1. Stream-copy compatible rendition(s) — zero video re-encoding!
    for (let i = 0; i < copyRungs.length; i++) {
      const rung = copyRungs[i];
      console.log(
        `[Transcoder] Stream-copying ${rung.label} for ${videoId} (avoiding unnecessary re-encode)`
      );
      await packageStreamCopyRendition(
        inputPath,
        path.join(hlsVideoDir, rung.label),
        rung,
        probe,
        keyInfoPath,
        (ratio) => reportPct(5 + ((i + ratio) / copyRungs.length) * copyWeight)
      );
    }

    // 2. Single-decode multi-output encode for remaining renditions
    if (encodeRungs.length > 0) {
      console.log(
        `[Transcoder] Single-decode multi-output HLS (${encodeRungs.map((r) => r.label).join(", ")}) via ${useNvenc ? "h264_nvenc" : "libx264"}`
      );
      await transcodeMultiOutputHls(
        inputPath,
        hlsVideoDir,
        encodeRungs,
        probe,
        keyInfoPath,
        useNvenc,
        (ratio) => reportPct(5 + copyWeight + ratio * encodeWeight)
      );
    }

    // Write master.m3u8 in ascending bandwidth order
    const masterLines: string[] = ["#EXTM3U", "#EXT-X-VERSION:3"];
    const aspectRatio = probe.width / (probe.height || 1);
    for (const rung of renditions) {
      const outH = Math.min(rung.height, probe.height);
      let outW = Math.round(outH * aspectRatio);
      if (outW % 2 !== 0) outW += 1;
      masterLines.push(
        `#EXT-X-STREAM-INF:BANDWIDTH=${rung.bandwidth},RESOLUTION=${outW}x${outH},NAME="${rung.label}"`
      );
      masterLines.push(`${rung.label}/index.m3u8`);
    }

    const masterPath = path.join(hlsVideoDir, "master.m3u8");
    fs.writeFileSync(masterPath, masterLines.join("\n") + "\n", "utf-8");
    try {
      fs.unlinkSync(keyInfoPath);
    } catch {
      // ignore
    }

    await prisma.video.update({
      where: { id: videoId },
      data: { processingStage: "GENERATING_SPRITE", transcodeProgress: 97 },
    });
    emitProgress(videoId, TranscodeStatus.PROCESSING, 97, {
      processingStage: "GENERATING_SPRITE",
    });

    try {
      await generatePreviewSprite(inputPath, hlsVideoDir, videoId, probe.durationSec);
    } catch (spriteErr) {
      console.warn(`[Transcoder] Preview sprite warning for ${videoId}:`, spriteErr);
    }

    const qualities = renditions.map((r) => r.label);
    const hlsMasterRel = `/media/hls/${videoId}/master.m3u8`;

    await prisma.video.update({
      where: { id: videoId },
      data: {
        hlsMasterPath: hlsMasterRel,
        availableQualities: qualities,
        status: TranscodeStatus.READY,
        processingStage: "READY",
        transcodeProgress: 100,
        transcodeError: null,
      },
    });
    await cacheDel("featured_catalog");

    emitProgress(videoId, TranscodeStatus.READY, 100, {
      hlsMasterPath: hlsMasterRel,
      availableQualities: qualities,
      thumbnailPath: thumbnailRelPath,
      processingStage: "READY",
    });
    console.log(`[Transcoder] Finished video ${videoId} (${qualities.join(", ")})`);
  } catch (err) {
    if (keyInfoPath && fs.existsSync(keyInfoPath)) {
      try {
        fs.unlinkSync(keyInfoPath);
      } catch {
        // ignore
      }
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[Transcoder] Error for ${videoId}:`, message);
    await prisma.video.update({
      where: { id: videoId },
      data: {
        status: TranscodeStatus.FAILED,
        processingStage: "FAILED",
        transcodeError: message.slice(0, 1000),
      },
    });
    emitProgress(videoId, TranscodeStatus.FAILED, 0, {
      processingStage: "FAILED",
      transcodeError: message.slice(0, 500),
    });
  }
}

export function triggerTranscodeWorker() {
  if (isWorkerRunning) return;
  isWorkerRunning = true;

  (async () => {
    try {
      while (true) {
        const nextJob = await prisma.video.findFirst({
          where: { status: TranscodeStatus.QUEUED },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        });
        if (!nextJob) break;
        await processVideo(nextJob.id);
      }
    } finally {
      isWorkerRunning = false;
    }
  })().catch((err) => {
    console.error("[Transcoder] Worker loop error:", err);
    isWorkerRunning = false;
  });
}

export async function recoverPendingTranscodes() {
  await detectNvencSupport();

  // Reset any interrupted PROCESSING jobs back to QUEUED on startup
  await prisma.video.updateMany({
    where: { status: TranscodeStatus.PROCESSING },
    data: { status: TranscodeStatus.QUEUED, processingStage: "QUEUED", transcodeProgress: 0 },
  });
  triggerTranscodeWorker();

  // Backfill missing thumbnails and timeline preview sprites for existing READY videos
  const readyVideos = await prisma.video.findMany({
    where: { status: TranscodeStatus.READY },
    select: { id: true, originalPath: true, durationSec: true, thumbnailPath: true },
  });
  for (const v of readyVideos) {
    if (!v.originalPath || !fs.existsSync(v.originalPath)) continue;

    if (!v.thumbnailPath) {
      const thumbFilename = `${v.id}.jpg`;
      const thumbAbsPath = path.join(storagePaths.thumbnails, thumbFilename);
      const seekSec = v.durationSec > 4 ? v.durationSec * 0.15 : 0;
      generateThumbnail(v.originalPath, thumbAbsPath, seekSec)
        .then(async () => {
          const rel = `/media/thumbnails/${thumbFilename}`;
          await prisma.video.update({ where: { id: v.id }, data: { thumbnailPath: rel } });
          console.log(`[Transcoder] Backfilled missing thumbnail for ${v.id}`);
        })
        .catch((err) => console.warn(`[Transcoder] Backfill thumbnail warning for ${v.id}:`, err));
    }

    const hlsDir = path.join(storagePaths.hls, v.id);
    const metaPath = path.join(hlsDir, "preview_meta.json");
    if (!fs.existsSync(metaPath)) {
      generatePreviewSprite(v.originalPath, hlsDir, v.id, v.durationSec || 10)
        .then(() => console.log(`[Transcoder] Backfilled timeline preview sprite for ${v.id}`))
        .catch((err) => console.warn(`[Transcoder] Backfill sprite warning for ${v.id}:`, err));
    }
  }
}
