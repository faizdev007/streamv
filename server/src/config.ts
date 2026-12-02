import path from "path";
import fs from "fs";
import dotenv from "dotenv";

dotenv.config();

export const config = {
  port: Number(process.env.PORT) || 4000,
  jwtSecret: process.env.JWT_SECRET || "streamv_super_secret_local_dev_key",
  clientUrl: process.env.CLIENT_URL || "http://localhost:3000",
  storageDir: process.env.STORAGE_DIR || path.resolve(__dirname, "../../storage"),
};

export const storagePaths = {
  root: config.storageDir,
  uploads: path.join(config.storageDir, "uploads"),
  hls: path.join(config.storageDir, "hls"),
  thumbnails: path.join(config.storageDir, "thumbnails"),
};

export function ensureStorageDirs() {
  for (const dir of Object.values(storagePaths)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
