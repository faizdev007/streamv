import { spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Server as SocketIOServer } from "socket.io";
import { TranscodeStatus } from "@prisma/client";
import { prisma } from "../prisma";
import { storagePaths } from "../config";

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
    label: "360p",
    height: 360,
    videoBitrate: "800k",
    maxrate: "856k",
    bufsize: "1200k",
    audioBitrate: "96k",
    bandwidth: 900000,
  },
  {
    label: "480p",
    height: 480,
    videoBitrate: "1400k",
    maxrate: "1498k",
    bufsize: "2100k",
    audioBitrate: "128k",
    bandwidth: 1550000,
  },
  {
    label: "720p",
    height: 720,
    videoBitrate: "2800k",
    maxrate: "2996k",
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
    audioBitrate: "192k",
    bandwidth: 5200000,
  },
];

interface ProbeResult {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

let ioInstance: SocketIOServer | null = null;
let isWorkerRunning = false;

export function setTranscoderSocket(io: SocketIOServer) {
  ioInstance = io;
}

function emitProgress(videoId: string, status: TranscodeStatus, progress: number, extra?: Record<string, unknown>) {
  if (ioInstance) {
    ioInstance.emit("transcode:update", {
      videoId,
      status,
      transcodeProgress: progress,
      ...extra,
    });
  }
}

export function probeVideo(filePath: string): Promise<ProbeResult> {
  return new Promise((resolve, reject) => {
    const args = [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ];
    const proc = spawn("ffprobe", args);
    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`ffprobe failed (${code}): ${stderr}`));
      }
      try {
        const parsed = JSON.parse(stdout);
        const videoStream = parsed.streams?.find((s: { codec_type: string }) => s.codec_type === "video");
        const audioStream = parsed.streams?.find((s: { codec_type: string }) => s.codec_type === "audio");
        if (!videoStream) {
          return reject(new Error("No video stream found in uploaded file"));
        }
        const durationSec = parseFloat(parsed.format?.duration || videoStream.duration || "0") || 0;
        const width = Number(videoStream.width) || 1280;
        const height = Number(videoStream.height) || 720;
        resolve({
          durationSec,
          width,
          height,
          hasAudio: Boolean(audioStream),
        });
      } catch (err) {
        reject(err);
      }
    });
  });
}

function runFfmpegFrame(args: string[], outputPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn("ffmpeg", args, { stdio: "ignore" });
    proc.on("close", (code) => {
      try {
        resolve(code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0);
      } catch {
        resolve(false);
      }
    });
    proc.on("error", () => resolve(false));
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

  // Attempt 1: Fast keyframe seek at target timestamp (e.g. 15% into video)
  const ok1 = await runFfmpegFrame(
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
    outputPath
  );
  if (ok1) return;

  // Attempt 2: Accurate output seek (handles VP8/VP9/WebM/MKV with sparse keyframes)
  const ok2 = await runFfmpegFrame(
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
    outputPath
  );
  if (ok2) return;

  // Attempt 3: Very first decodable frame (guaranteed fallback)
  const ok3 = await runFfmpegFrame(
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
    outputPath
  );
  if (!ok3) {
    throw new Error("Thumbnail generation failed across all FFmpeg fallback strategies");
  }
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
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("close", (code) => {
      if (code === 0 && fs.existsSync(spritePath)) {
        const meta = {
          spriteUrl: `/media/hls/${videoId}/preview_sprite.jpg`,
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

function transcodeRendition(
  inputPath: string,
  outDir: string,
  rendition: Rendition,
  hasAudio: boolean,
  durationSec: number,
  keyInfoPath: string,
  onProgress: (ratio: number) => void
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(outDir, { recursive: true });
    const playlistPath = path.join(outDir, "index.m3u8");
    const segmentPattern = path.join(outDir, "seg_%04d.ts");

    const args: string[] = [
      "-y",
      "-i",
      inputPath,
      "-vf",
      `scale=-2:${rendition.height}:flags=lanczos`,
      "-c:v",
      "libx264",
      "-profile:v",
      "main",
      "-crf",
      "21",
      "-preset",
      "veryfast",
      "-b:v",
      rendition.videoBitrate,
      "-maxrate",
      rendition.maxrate,
      "-bufsize",
      rendition.bufsize,
      "-pix_fmt",
      "yuv420p",
      "-g",
      "48",
      "-keyint_min",
      "48",
      "-sc_threshold",
      "0",
    ];

    if (hasAudio) {
      args.push("-c:a", "aac", "-b:a", rendition.audioBitrate, "-ac", "2", "-ar", "48000");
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
      "-progress",
      "pipe:1",
      "-nostats",
      playlistPath
    );

    const proc = spawn("ffmpeg", args);
    let stderr = "";
    let actualWidth = Math.round((rendition.height * 16) / 9);
    if (actualWidth % 2 !== 0) actualWidth += 1;

    proc.stdout.on("data", (chunk) => {
      const lines = chunk.toString().split("\n");
      for (const line of lines) {
        if (line.startsWith("out_time_us=") && durationSec > 0) {
          const us = parseInt(line.split("=")[1], 10);
          if (!Number.isNaN(us)) {
            const sec = us / 1_000_000;
            onProgress(Math.min(1, Math.max(0, sec / durationSec)));
          }
        }
      }
    });

    proc.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      const match = text.match(/Stream #0:0.*Video:.* (\d+)x(\d+)/);
      if (match) {
        actualWidth = parseInt(match[1], 10) || actualWidth;
      }
    });

    proc.on("close", (code) => {
      if (code === 0) {
        onProgress(1);
        resolve({ width: actualWidth, height: rendition.height });
      } else {
        reject(new Error(`FFmpeg failed for ${rendition.label} (exit ${code}): ${stderr.slice(-400)}`));
      }
    });
  });
}

function selectRenditions(sourceHeight: number): Rendition[] {
  // Always generate 360p for low-bandwidth devices, plus every rung <= sourceHeight
  const selected = ALL_RENDITIONS.filter((r) => r.height <= sourceHeight);
  if (selected.length === 0) {
    return [ALL_RENDITIONS[0]];
  }
  return selected;
}

async function processVideo(videoId: string) {
  const video = await prisma.video.findUnique({ where: { id: videoId } });
  if (!video) return;

  console.log(`[Transcoder] Starting video ${video.id} (${video.title})`);

  await prisma.video.update({
    where: { id: videoId },
    data: { status: TranscodeStatus.PROCESSING, transcodeProgress: 2, transcodeError: null },
  });
  emitProgress(videoId, TranscodeStatus.PROCESSING, 2);

  try {
    const inputPath = video.originalPath;
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Uploaded source file not found: ${inputPath}`);
    }

    const probe = await probeVideo(inputPath);
    const renditions = selectRenditions(probe.height);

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
        thumbnailPath: thumbnailRelPath,
        transcodeProgress: 5,
      },
    });
    emitProgress(videoId, TranscodeStatus.PROCESSING, 5, {
      durationSec: probe.durationSec,
      thumbnailPath: thumbnailRelPath,
    });

    const hlsVideoDir = path.join(storagePaths.hls, videoId);
    fs.rmSync(hlsVideoDir, { recursive: true, force: true });
    fs.mkdirSync(hlsVideoDir, { recursive: true });

    // Generate per-video AES-128 encryption key so HLS segments cannot be stolen/played externally
    fs.mkdirSync(storagePaths.keys, { recursive: true });
    const keyPath = path.join(storagePaths.keys, `${videoId}.key`);
    const keyInfoPath = path.join(storagePaths.keys, `${videoId}.keyinfo`);
    fs.writeFileSync(keyPath, crypto.randomBytes(16));
    const ivHex = crypto.randomBytes(16).toString("hex");
    fs.writeFileSync(
      keyInfoPath,
      `/api/stream/${videoId}/key\n${keyPath}\n${ivHex}\n`,
      "utf-8"
    );

    const masterLines: string[] = ["#EXTM3U", "#EXT-X-VERSION:3"];
    const totalRungs = renditions.length;
    let lastReportedPct = 5;

    for (let i = 0; i < totalRungs; i++) {
      const rung = renditions[i];
      const rungDir = path.join(hlsVideoDir, rung.label);

      const dims = await transcodeRendition(
        inputPath,
        rungDir,
        rung,
        probe.hasAudio,
        probe.durationSec,
        keyInfoPath,
        (ratio) => {
          const overall = Math.min(98, Math.round(5 + ((i + ratio) / totalRungs) * 93));
          if (overall >= lastReportedPct + 3 || overall === 98) {
            lastReportedPct = overall;
            prisma.video
              .update({
                where: { id: videoId },
                data: { transcodeProgress: overall },
              })
              .catch(() => { });
            emitProgress(videoId, TranscodeStatus.PROCESSING, overall);
          }
        }
      );

      const aspectRatio = probe.width / (probe.height || 1);
      let computedW = Math.round(rung.height * aspectRatio);
      if (computedW % 2 !== 0) computedW += 1;
      const resW = computedW || dims.width;

      masterLines.push(
        `#EXT-X-STREAM-INF:BANDWIDTH=${rung.bandwidth},RESOLUTION=${resW}x${rung.height},NAME="${rung.label}"`
      );
      masterLines.push(`${rung.label}/index.m3u8`);
    }

    const masterPath = path.join(hlsVideoDir, "master.m3u8");
    fs.writeFileSync(masterPath, masterLines.join("\n") + "\n", "utf-8");
    try { fs.unlinkSync(keyInfoPath); } catch { /* ignore */ }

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
        transcodeProgress: 100,
        transcodeError: null,
      },
    });

    emitProgress(videoId, TranscodeStatus.READY, 100, {
      hlsMasterPath: hlsMasterRel,
      availableQualities: qualities,
      thumbnailPath: thumbnailRelPath,
    });
    console.log(`[Transcoder] Finished video ${videoId} (${qualities.join(", ")})`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[Transcoder] Error for ${videoId}:`, message);
    await prisma.video.update({
      where: { id: videoId },
      data: {
        status: TranscodeStatus.FAILED,
        transcodeError: message.slice(0, 1000),
      },
    });
    emitProgress(videoId, TranscodeStatus.FAILED, 0, { transcodeError: message.slice(0, 500) });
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
  // Reset any interrupted PROCESSING jobs back to QUEUED on startup
  await prisma.video.updateMany({
    where: { status: TranscodeStatus.PROCESSING },
    data: { status: TranscodeStatus.QUEUED, transcodeProgress: 0 },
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
