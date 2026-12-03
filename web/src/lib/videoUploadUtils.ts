export interface ClientVideoMetadata {
  durationSec: number;
  width: number;
  height: number;
  fileSizeBytes: number;
}

export interface ClientCompressionPlan {
  shouldCompress: boolean;
  reason: string;
  targetSizeMb: number;
  estimatedOutputBytes: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  recommendedMaxHeight: number;
  qualityWarning: string | null;
  unacceptableQuality: boolean;
  browserMemorySafe: boolean;
  browserMemoryNote: string | null;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 2 : 0)} ${units[i]}`;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "Calculating...";
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/**
 * Inspects a selected local video File in the browser using HTML5 <video> metadata
 * without loading the entire file into memory.
 */
export function inspectBrowserVideo(file: File): Promise<ClientVideoMetadata> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      video.load();
    };

    const timer = setTimeout(() => {
      cleanup();
      resolve({ durationSec: 0, width: 0, height: 0, fileSizeBytes: file.size });
    }, 8000);

    video.onloadedmetadata = () => {
      clearTimeout(timer);
      const result: ClientVideoMetadata = {
        durationSec: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
        fileSizeBytes: file.size,
      };
      cleanup();
      resolve(result);
    };

    video.onerror = () => {
      clearTimeout(timer);
      cleanup();
      resolve({ durationSec: 0, width: 0, height: 0, fileSizeBytes: file.size });
    };

    video.src = url;
  });
}

/**
 * Evaluates compression target (default 95 MB) and browser memory safety.
 */
export function evaluateClientCompression(
  meta: ClientVideoMetadata,
  targetSizeMb = 95,
  audioBitrateKbps = 96,
  forceCompress = false
): ClientCompressionPlan {
  const targetBytes = targetSizeMb * 1024 * 1024;
  const overhead = 0.05;
  const safeDuration = Math.max(1, meta.durationSec || 60);
  const sourceHeight = meta.height || 1080;

  // Check browser memory safety before attempting heavy in-browser processing
  const deviceMemGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 4;
  const maxSafeBrowserBytes = Math.min(300 * 1024 * 1024, deviceMemGb * 64 * 1024 * 1024);
  const browserMemorySafe = meta.fileSizeBytes <= maxSafeBrowserBytes;
  const browserMemoryNote = browserMemorySafe
    ? null
    : `File (${formatBytes(meta.fileSizeBytes)}) exceeds safe browser memory threshold (~${Math.round(maxSafeBrowserBytes / 1024 / 1024)} MB on this device). Direct 8 MB resumable chunked upload will be used automatically.`;

  if (meta.fileSizeBytes <= targetBytes && !forceCompress) {
    return {
      shouldCompress: false,
      reason: `File is already under the ${targetSizeMb} MB target — skipping lossy compression to preserve original quality.`,
      targetSizeMb,
      estimatedOutputBytes: meta.fileSizeBytes,
      videoBitrateKbps: Math.max(250, Math.round((meta.fileSizeBytes * 8) / safeDuration / 1000) - audioBitrateKbps),
      audioBitrateKbps,
      recommendedMaxHeight: Math.min(sourceHeight, 1080),
      qualityWarning: null,
      unacceptableQuality: false,
      browserMemorySafe,
      browserMemoryNote,
    };
  }

  const effectiveTargetBytes = targetBytes * (1 - overhead);
  const rawTotalKbps = Math.floor((effectiveTargetBytes * 8) / safeDuration / 1000);
  const rawVideoKbps = rawTotalKbps - audioBitrateKbps;

  let recommendedMaxHeight = Math.min(sourceHeight, 1080);
  if (rawVideoKbps < 1400 && recommendedMaxHeight > 720) recommendedMaxHeight = 720;
  if (rawVideoKbps < 650 && recommendedMaxHeight > 480) recommendedMaxHeight = 480;

  let qualityWarning: string | null = null;
  let unacceptableQuality = false;

  if (meta.durationSec > 0 && rawVideoKbps < 250) {
    unacceptableQuality = true;
    qualityWarning = `Target size of ${targetSizeMb} MB is too small for a ${Math.round(meta.durationSec / 60)}-minute video (${Math.max(0, rawVideoKbps)} kbps). Direct resumable chunked upload is recommended to keep video watchable.`;
  } else if (meta.durationSec > 0 && rawVideoKbps < 500) {
    qualityWarning = `Tight bitrate (${rawVideoKbps} kbps). Downscaling to ${recommendedMaxHeight}p recommended.`;
  }

  const videoBitrateKbps = Math.max(250, Math.min(8000, rawVideoKbps));
  const estimatedOutputBytes = Math.round(
    (((videoBitrateKbps + audioBitrateKbps) * 1000 * safeDuration) / 8) * (1 + overhead)
  );

  return {
    shouldCompress: !unacceptableQuality,
    reason: unacceptableQuality
      ? "Target size cannot maintain acceptable visual quality."
      : `Target ~${targetSizeMb} MB (${videoBitrateKbps} kbps video + ${audioBitrateKbps} kbps AAC at ${recommendedMaxHeight}p).`,
    targetSizeMb,
    estimatedOutputBytes,
    videoBitrateKbps,
    audioBitrateKbps,
    recommendedMaxHeight,
    qualityWarning,
    unacceptableQuality,
    browserMemorySafe,
    browserMemoryNote,
  };
}

export function getFileFingerprint(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}
