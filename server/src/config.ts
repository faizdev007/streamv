import path from "path";
import fs from "fs";
import dotenv from "dotenv";

// Load single root .env first, falling back to server/.env if present
const rootEnv = path.resolve(__dirname, "../../.env");
if (fs.existsSync(rootEnv)) {
  dotenv.config({ path: rootEnv });
} else {
  dotenv.config();
}

function numEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProd: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT) || 4000,
  jwtSecret: process.env.JWT_SECRET || "streamv_super_secret_local_dev_key",
  clientUrl: process.env.CLIENT_URL || "http://localhost:3000",
  cookieSecure: process.env.COOKIE_SECURE === "true",
  storageDir: process.env.STORAGE_DIR || path.resolve(__dirname, "../../storage"),
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  googleRedirectUri:
    process.env.GOOGLE_REDIRECT_URI ||
    (process.env.NODE_ENV === "production"
      ? `${(process.env.CLIENT_URL || "https://stream.quorix.co.in").split(",")[0].trim()}/api/auth/google/callback`
      : "http://localhost:4000/api/auth/google/callback"),

  // Video Upload & Compression Settings
  video: {
    maxUploadSizeMb: numEnv("VIDEO_MAX_UPLOAD_SIZE_MB", 10240), // 10 GB
    targetUploadSizeMb: numEnv("VIDEO_TARGET_UPLOAD_SIZE_MB", 95), // 95 MB
    chunkSizeMb: numEnv("VIDEO_UPLOAD_CHUNK_SIZE_MB", 8), // 8 MB (safe under Cloudflare 100 MB limit)
    uploadConcurrency: numEnv("VIDEO_UPLOAD_CONCURRENCY", 3),
    uploadMaxRetries: numEnv("VIDEO_UPLOAD_MAX_RETRIES", 3),
    audioBitrate: process.env.VIDEO_AUDIO_BITRATE || "96k",
    outputFormat: process.env.VIDEO_OUTPUT_FORMAT || "mp4",
    outputCodec: process.env.VIDEO_OUTPUT_CODEC || "h264",
    processingTimeoutSec: numEnv("VIDEO_PROCESSING_TIMEOUT", 3600),
    enableNvenc: process.env.VIDEO_ENABLE_NVENC !== "false",
    uploadExpiryHours: numEnv("VIDEO_UPLOAD_EXPIRY_HOURS", 24),
    maxTranscodeConcurrency: numEnv("VIDEO_TRANSCODE_CONCURRENCY", 1),
  },
};

export const storagePaths = {
  root: config.storageDir,
  uploads: path.join(config.storageDir, "uploads"),
  chunks: path.join(config.storageDir, "chunks"),
  temp: path.join(config.storageDir, "temp"),
  hls: path.join(config.storageDir, "hls"),
  thumbnails: path.join(config.storageDir, "thumbnails"),
  avatars: path.join(config.storageDir, "avatars"),
  keys: path.join(config.storageDir, "keys"),
};

export function ensureStorageDirs() {
  for (const dir of Object.values(storagePaths)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
