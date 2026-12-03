export interface CompressionInput {
  fileSizeBytes: number;
  durationSec: number;
  width?: number;
  height?: number;
  targetSizeMb?: number;
  audioBitrateKbps?: number;
  forceCompress?: boolean;
}

export interface CompressionPlan {
  shouldCompress: boolean;
  reason: string;
  targetSizeMb: number;
  estimatedOutputBytes: number;
  totalBitrateKbps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  recommendedMaxHeight: number;
  mode: "skip" | "crf" | "twopass";
  qualityWarning: string | null;
  unacceptableQuality: boolean;
}

const MIN_VIDEO_BITRATE_KBPS = 250;
const MAX_VIDEO_BITRATE_KBPS = 8000;
const CONTAINER_OVERHEAD_RATIO = 0.05; // 5% reserved for MP4/container muxing overhead

export function parseBitrateKbps(bitrateStr: string, fallback = 96): number {
  const match = String(bitrateStr || "").trim().match(/^(\d+(?:\.\d+)?)\s*([kKmM])?$/);
  if (!match) return fallback;
  const val = parseFloat(match[1]);
  const unit = (match[2] || "k").toLowerCase();
  if (unit === "m") return Math.round(val * 1000);
  return Math.round(val);
}

/**
 * Computes optimal compression parameters for a target upload size (default 95 MB).
 * Never upscales; skips lossy compression if the file already meets the target size unless forced;
 * warns if the target size cannot preserve acceptable visual quality for the video's duration.
 */
export function calculateCompressionPlan(input: CompressionInput): CompressionPlan {
  const targetSizeMb = Math.max(5, input.targetSizeMb ?? 95);
  const audioBitrateKbps = Math.max(48, Math.min(320, input.audioBitrateKbps ?? 96));
  const targetBytes = targetSizeMb * 1024 * 1024;
  const sourceHeight = Math.max(1, input.height || 1080);
  const safeDuration = Math.max(1, input.durationSec || 1);

  // Skip compression if file is already within target size and user did not force compression
  if (input.fileSizeBytes <= targetBytes && !input.forceCompress) {
    return {
      shouldCompress: false,
      reason: "Original video is already within the target size limit.",
      targetSizeMb,
      estimatedOutputBytes: input.fileSizeBytes,
      totalBitrateKbps: Math.round((input.fileSizeBytes * 8) / safeDuration / 1000),
      videoBitrateKbps: Math.max(
        MIN_VIDEO_BITRATE_KBPS,
        Math.round((input.fileSizeBytes * 8) / safeDuration / 1000) - audioBitrateKbps
      ),
      audioBitrateKbps,
      recommendedMaxHeight: Math.min(sourceHeight, 1080),
      mode: "skip",
      qualityWarning: null,
      unacceptableQuality: false,
    };
  }

  // Reserve container overhead
  const effectiveTargetBytes = targetBytes * (1 - CONTAINER_OVERHEAD_RATIO);
  const rawTotalBitrateKbps = Math.floor((effectiveTargetBytes * 8) / safeDuration / 1000);
  const rawVideoBitrateKbps = rawTotalBitrateKbps - audioBitrateKbps;

  let qualityWarning: string | null = null;
  let unacceptableQuality = false;

  // Choose sensible max output resolution without upscaling
  let recommendedMaxHeight = Math.min(sourceHeight, 1080);
  if (rawVideoBitrateKbps < 1400 && recommendedMaxHeight > 720) {
    recommendedMaxHeight = 720;
  }
  if (rawVideoBitrateKbps < 650 && recommendedMaxHeight > 480) {
    recommendedMaxHeight = 480;
  }

  if (rawVideoBitrateKbps < MIN_VIDEO_BITRATE_KBPS) {
    unacceptableQuality = true;
    const mins = Math.round(safeDuration / 60);
    qualityWarning = `Target size of ${targetSizeMb} MB is too small for a ${mins}-minute video (${Math.max(0, rawVideoBitrateKbps)} kbps video bitrate). Use direct chunked upload instead to preserve watchable quality.`;
  } else if (rawVideoBitrateKbps < 500) {
    qualityWarning = `Tight bitrate (${rawVideoBitrateKbps} kbps). Downscaling to ${recommendedMaxHeight}p is recommended to keep quality watchable.`;
  }

  const clampedVideoBitrateKbps = Math.max(
    MIN_VIDEO_BITRATE_KBPS,
    Math.min(MAX_VIDEO_BITRATE_KBPS, rawVideoBitrateKbps)
  );
  const totalBitrateKbps = clampedVideoBitrateKbps + audioBitrateKbps;
  const estimatedOutputBytes = Math.round(
    ((totalBitrateKbps * 1000 * safeDuration) / 8) * (1 + CONTAINER_OVERHEAD_RATIO)
  );

  return {
    shouldCompress: !unacceptableQuality,
    reason: unacceptableQuality
      ? "Target size cannot maintain acceptable visual quality."
      : `Compressing to ~${targetSizeMb} MB at ${clampedVideoBitrateKbps} kbps video + ${audioBitrateKbps} kbps AAC (${recommendedMaxHeight}p).`,
    targetSizeMb,
    estimatedOutputBytes,
    totalBitrateKbps,
    videoBitrateKbps: clampedVideoBitrateKbps,
    audioBitrateKbps,
    recommendedMaxHeight,
    mode: unacceptableQuality ? "skip" : "twopass",
    qualityWarning,
    unacceptableQuality,
  };
}
