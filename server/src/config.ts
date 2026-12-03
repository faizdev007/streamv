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
};

export const storagePaths = {
  root: config.storageDir,
  uploads: path.join(config.storageDir, "uploads"),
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
