import express from "express";
import http from "http";
import cors from "cors";
import cookieParser from "cookie-parser";
import path from "path";
import { Server as SocketIOServer } from "socket.io";
import { config, ensureStorageDirs, storagePaths } from "./config";
import { prisma } from "./prisma";
import { initRedis, isRedisReady, closeRedis, createRateLimiter } from "./services/redis";
import authRoutes from "./routes/auth";
import videoRoutes from "./routes/videos";
import libraryRoutes from "./routes/library";
import partyRoutes from "./routes/parties";
import adminRoutes from "./routes/admin";
import streamRoutes from "./routes/stream";
import commentRoutes from "./routes/comments";
import uploadRoutes, { cleanupExpiredUploads } from "./routes/uploads";
import { detectNvencSupport } from "./services/ffmpegService";
import { registerWatchPartySockets } from "./services/watchParty";
import { recoverPendingTranscodes, setTranscoderSocket } from "./services/transcoder";

// Serialize Prisma BigInt columns safely to JSON numbers
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function () {
  return Number(this);
};

ensureStorageDirs();
initRedis();

if (config.isProd && config.jwtSecret.includes("local_dev_key")) {
  console.warn(
    "[WARNING] JWT_SECRET is using the default dev value! Set a strong random JWT_SECRET in server/.env before exposing publicly."
  );
}

const allowedOrigins = config.clientUrl
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const corsOrigin = config.isProd && allowedOrigins.length > 0 ? allowedOrigins : true;

const app = express();
app.set("trust proxy", 1);

const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: corsOrigin,
    credentials: true,
  },
});

setTranscoderSocket(io);
registerWatchPartySockets(io);

// Security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));

// Publicly serve ONLY thumbnails and user avatars — raw uploads, encryption keys, and HLS segments are NEVER publicly exposed!
app.use(
  "/media/thumbnails",
  (_req, res, next) => {
    res.setHeader("Cache-Control", "public, max-age=86400");
    next();
  },
  express.static(path.resolve(storagePaths.thumbnails))
);

app.use(
  "/media/avatars",
  (_req, res, next) => {
    res.setHeader("Cache-Control", "public, max-age=86400");
    next();
  },
  express.static(path.resolve(storagePaths.avatars))
);

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: "ok",
      service: "StreamV API",
      env: config.nodeEnv,
      redis: isRedisReady() ? "connected" : "fallback",
    });
  } catch {
    res.status(503).json({ status: "degraded", service: "StreamV API" });
  }
});

const authLimiter = createRateLimiter({ prefix: "auth", windowSec: 60, max: 30 });
const streamLimiter = createRateLimiter({ prefix: "stream", windowSec: 60, max: 600 });
const uploadLimiter = createRateLimiter({ prefix: "upload", windowSec: 60, max: 300 });

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/stream", streamLimiter, streamRoutes);
app.use("/api/admin/uploads", uploadLimiter, uploadRoutes);
app.use("/api/videos", videoRoutes);
app.use("/api/library", libraryRoutes);
app.use("/api/parties", partyRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/comments", commentRoutes);

server.listen(config.port, () => {
  console.log(
    `StreamV API & Watch Party server running on http://localhost:${config.port} (${config.nodeEnv})`
  );
  detectNvencSupport().catch(() => {});
  cleanupExpiredUploads().catch((err) => console.warn("[Uploads] startup cleanup warning:", err));
  setInterval(() => {
    cleanupExpiredUploads().catch(() => {});
  }, 30 * 60 * 1000).unref();
  recoverPendingTranscodes().catch((err) => {
    console.error("Failed to recover pending transcodes:", err);
  });
});

// Graceful shutdown for PM2 / systemd / Docker
function shutdown(signal: string) {
  console.log(`[StreamV] Received ${signal}, shutting down gracefully...`);
  io.close();
  server.close(async () => {
    await closeRedis();
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
