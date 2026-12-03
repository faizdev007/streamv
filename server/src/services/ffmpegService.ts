import { spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { config, storagePaths } from "../config";

export interface MediaInspection {
  container: string;
  videoCodec: string;
  audioCodec: string | null;
  width: number;
  height: number;
  fps: number;
  pixelFormat: string;
  durationSec: number;
  bitrateBps: number;
  fileSizeBytes: number;
  hasAudio: boolean;
  isH264Compatible: boolean;
  isAacCompatible: boolean;
}

let nvencChecked = false;
let nvencAvailable = false;

/**
 * Runtime detection of NVIDIA NVENC hardware encoding support (e.g., GTX 1050).
 * Never assumes NVENC works just because the encoder is compiled in — runs a 0.1s probe.
 */
export async function detectNvencSupport(): Promise<boolean> {
  if (!config.video.enableNvenc) return false;
  if (nvencChecked) return nvencAvailable;

  nvencChecked = true;
  nvencAvailable = await new Promise<boolean>((resolve) => {
    const proc = spawn(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=128x128:d=0.1",
        "-c:v",
        "h264_nvenc",
        "-f",
        "null",
        "-",
      ],
      { stdio: "ignore" }
    );
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      resolve(false);
    }, 5000);

    proc.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
    proc.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });

  console.log(
    `[FFmpeg] Hardware encoder h264_nvenc: ${nvencAvailable ? "AVAILABLE (using GPU)" : "unavailable (using libx264 CPU)"}`
  );
  return nvencAvailable;
}

export function getFreeDiskSpaceBytes(dirPath: string): number {
  try {
    const stats = fs.statfsSync(dirPath);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

export function assertSufficientDiskSpace(dirPath: string, requiredBytes: number): void {
  const freeBytes = getFreeDiskSpaceBytes(dirPath);
  const safetyBuffer = 512 * 1024 * 1024; // Keep at least 512 MB free
  if (freeBytes < requiredBytes + safetyBuffer) {
    throw new Error(
      `Insufficient disk space in ${dirPath}. Required: ${Math.ceil(requiredBytes / 1024 / 1024)} MB, Free: ${Math.floor(freeBytes / 1024 / 1024)} MB`
    );
  }
}

function parseFrameRate(raw?: string): number {
  if (!raw || raw === "0/0") return 30;
  const parts = raw.split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num / den)) return Math.round((num / den) * 100) / 100;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

/**
 * Inspects a media file via ffprobe using safe argument arrays (no shell interpolation).
 */
export function inspectMedia(filePath: string): Promise<MediaInspection> {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(filePath)) {
      return reject(new Error(`Media file not found: ${filePath}`));
    }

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

    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("ffprobe inspection timed out"));
    }, 30_000);

    proc.stdout.on("data", (chunk) => (stdout += chunk.toString()));
    proc.stderr.on("data", (chunk) => (stderr += chunk.toString()));

    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        return reject(new Error(`Invalid or corrupted media file (ffprobe exit ${code}): ${stderr.slice(-200)}`));
      }
      try {
        const parsed = JSON.parse(stdout);
        const videoStream = parsed.streams?.find((s: { codec_type: string }) => s.codec_type === "video");
        const audioStream = parsed.streams?.find((s: { codec_type: string }) => s.codec_type === "audio");

        if (!videoStream) {
          return reject(new Error("File does not contain a valid video stream"));
        }

        const durationSec = parseFloat(parsed.format?.duration || videoStream.duration || "0") || 0;
        const width = Number(videoStream.width) || 0;
        const height = Number(videoStream.height) || 0;
        if (width <= 0 || height <= 0) {
          return reject(new Error("Invalid video dimensions"));
        }

        const videoCodec = String(videoStream.codec_name || "").toLowerCase();
        const audioCodec = audioStream ? String(audioStream.codec_name || "").toLowerCase() : null;
        const pixelFormat = String(videoStream.pix_fmt || "yuv420p").toLowerCase();
        const container = String(parsed.format?.format_name || "").toLowerCase();
        const bitrateBps = Number(parsed.format?.bit_rate || videoStream.bit_rate || 0) || 0;
        const fileSizeBytes = Number(parsed.format?.size || fs.statSync(filePath).size) || 0;
        const fps = parseFrameRate(videoStream.avg_frame_rate || videoStream.r_frame_rate);

        resolve({
          container,
          videoCodec,
          audioCodec,
          width,
          height,
          fps,
          pixelFormat,
          durationSec,
          bitrateBps,
          fileSizeBytes,
          hasAudio: Boolean(audioStream),
          isH264Compatible: videoCodec === "h264" && pixelFormat === "yuv420p",
          isAacCompatible: !audioStream || audioCodec === "aac",
        });
      } catch (err) {
        reject(new Error(`Failed to parse ffprobe output: ${err instanceof Error ? err.message : String(err)}`));
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

export interface CompressMp4Options {
  inputPath: string;
  outputPath: string;
  mode: "crf" | "twopass";
  crf?: number;
  videoBitrateKbps?: number;
  audioBitrateKbps?: number;
  maxHeight?: number;
  timeoutSec?: number;
  signal?: AbortSignal;
  onProgress?: (ratio: number) => void;
}

function runFfmpegWithProgress(
  args: string[],
  durationSec: number,
  timeoutSec: number,
  signal?: AbortSignal,
  onProgress?: (ratio: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", args);
    let stderr = "";
    let killed = false;

    const killProc = (reason: string) => {
      if (killed) return;
      killed = true;
      proc.kill("SIGTERM");
      setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, 3000).unref();
      reject(new Error(reason));
    };

    const timer = setTimeout(() => {
      killProc(`FFmpeg timed out after ${timeoutSec}s`);
    }, timeoutSec * 1000);

    const onAbort = () => killProc("FFmpeg job cancelled");
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        killProc("FFmpeg job cancelled");
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    proc.stdout.on("data", (chunk) => {
      const lines = chunk.toString().split("\n");
      for (const line of lines) {
        if (line.startsWith("out_time_us=") && durationSec > 0 && onProgress) {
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
      signal?.removeEventListener("abort", onAbort);
      if (killed) return;
      if (code === 0) {
        onProgress?.(1);
        resolve();
      } else {
        reject(new Error(`FFmpeg failed (exit ${code}): ${stderr.slice(-400)}`));
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (!killed) reject(err);
    });
  });
}

/**
 * Reusable FFmpeg MP4 compressor (H.264 + AAC + yuv420p + faststart).
 * Supports CRF quality encoding and two-pass exact target-size encoding,
 * with automatic NVENC hardware acceleration when supported.
 * Never overwrites inputPath.
 */
export async function compressVideoToMp4(options: CompressMp4Options): Promise<MediaInspection> {
  if (path.resolve(options.inputPath) === path.resolve(options.outputPath)) {
    throw new Error("Refusing to overwrite original uploaded video file");
  }

  const info = await inspectMedia(options.inputPath);
  assertSufficientDiskSpace(path.dirname(options.outputPath), info.fileSizeBytes);
  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });

  const useNvenc = await detectNvencSupport();
  const timeoutSec = options.timeoutSec || config.video.processingTimeoutSec;
  const audioKbps = options.audioBitrateKbps || 96;
  const targetHeight = options.maxHeight ? Math.min(info.height, options.maxHeight) : info.height;
  const needsScale = targetHeight < info.height;
  const vfArgs = needsScale ? ["-vf", `scale=-2:${targetHeight}:flags=lanczos`] : [];

  const passLogPrefix = path.join(
    storagePaths.temp,
    `ffpass-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`
  );
  fs.mkdirSync(storagePaths.temp, { recursive: true });

  const cleanupTemp = (removeOutput: boolean) => {
    try {
      for (const f of fs.readdirSync(storagePaths.temp)) {
        if (f.startsWith(path.basename(passLogPrefix))) {
          fs.unlinkSync(path.join(storagePaths.temp, f));
        }
      }
      if (removeOutput && fs.existsSync(options.outputPath)) {
        fs.unlinkSync(options.outputPath);
      }
    } catch {
      // ignore cleanup errors
    }
  };

  try {
    if (options.mode === "twopass" && options.videoBitrateKbps) {
      const vb = `${options.videoBitrateKbps}k`;
      const maxr = `${Math.round(options.videoBitrateKbps * 1.15)}k`;
      const bufs = `${Math.round(options.videoBitrateKbps * 2)}k`;

      if (useNvenc) {
        // NVENC 2-pass VBR in a single hardware-accelerated invocation
        const args = [
          "-y",
          "-i",
          options.inputPath,
          ...vfArgs,
          "-c:v",
          "h264_nvenc",
          "-preset",
          "p4",
          "-rc",
          "vbr",
          "-multipass",
          "fullres",
          "-b:v",
          vb,
          "-maxrate",
          maxr,
          "-bufsize",
          bufs,
          "-pix_fmt",
          "yuv420p",
          ...(info.hasAudio
            ? ["-c:a", "aac", "-b:a", `${audioKbps}k`, "-ac", "2", "-ar", "48000"]
            : ["-an"]),
          "-movflags",
          "+faststart",
          "-progress",
          "pipe:1",
          "-nostats",
          options.outputPath,
        ];
        await runFfmpegWithProgress(args, info.durationSec, timeoutSec, options.signal, options.onProgress);
      } else {
        // libx264 true two-pass encoding for exact target file size
        const pass1Args = [
          "-y",
          "-i",
          options.inputPath,
          ...vfArgs,
          "-c:v",
          "libx264",
          "-preset",
          "medium",
          "-b:v",
          vb,
          "-maxrate",
          maxr,
          "-bufsize",
          bufs,
          "-pix_fmt",
          "yuv420p",
          "-pass",
          "1",
          "-passlogfile",
          passLogPrefix,
          "-an",
          "-f",
          "null",
          "-progress",
          "pipe:1",
          "-nostats",
          "/dev/null",
        ];
        await runFfmpegWithProgress(pass1Args, info.durationSec, timeoutSec, options.signal, (r) =>
          options.onProgress?.(r * 0.45)
        );

        const pass2Args = [
          "-y",
          "-i",
          options.inputPath,
          ...vfArgs,
          "-c:v",
          "libx264",
          "-preset",
          "medium",
          "-b:v",
          vb,
          "-maxrate",
          maxr,
          "-bufsize",
          bufs,
          "-pix_fmt",
          "yuv420p",
          "-pass",
          "2",
          "-passlogfile",
          passLogPrefix,
          ...(info.hasAudio
            ? ["-c:a", "aac", "-b:a", `${audioKbps}k`, "-ac", "2", "-ar", "48000"]
            : ["-an"]),
          "-movflags",
          "+faststart",
          "-progress",
          "pipe:1",
          "-nostats",
          options.outputPath,
        ];
        await runFfmpegWithProgress(pass2Args, info.durationSec, timeoutSec, options.signal, (r) =>
          options.onProgress?.(0.45 + r * 0.55)
        );
      }
    } else {
      // Quality-oriented CRF mode
      const crf = options.crf ?? 23;
      const codecArgs = useNvenc
        ? ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", String(crf), "-rc", "vbr"]
        : ["-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf)];

      const args = [
        "-y",
        "-i",
        options.inputPath,
        ...vfArgs,
        ...codecArgs,
        "-pix_fmt",
        "yuv420p",
        ...(info.hasAudio
          ? ["-c:a", "aac", "-b:a", `${audioKbps}k`, "-ac", "2", "-ar", "48000"]
          : ["-an"]),
        "-movflags",
        "+faststart",
        "-progress",
        "pipe:1",
        "-nostats",
        options.outputPath,
      ];
      await runFfmpegWithProgress(args, info.durationSec, timeoutSec, options.signal, options.onProgress);
    }

    // Validate output integrity via ffprobe
    const outInfo = await inspectMedia(options.outputPath);
    cleanupTemp(false);
    return outInfo;
  } catch (err) {
    cleanupTemp(true);
    throw err;
  }
}
