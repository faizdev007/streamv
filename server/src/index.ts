import express from "express";
import http from "http";
import cors from "cors";
import cookieParser from "cookie-parser";
import path from "path";
import { Server as SocketIOServer } from "socket.io";
import { config, ensureStorageDirs, storagePaths } from "./config";
import authRoutes from "./routes/auth";
import videoRoutes from "./routes/videos";
import libraryRoutes from "./routes/library";
import partyRoutes from "./routes/parties";
import adminRoutes from "./routes/admin";
import { registerWatchPartySockets } from "./services/watchParty";
import { recoverPendingTranscodes, setTranscoderSocket } from "./services/transcoder";

ensureStorageDirs();

const app = express();
const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: true,
    credentials: true,
  },
});

setTranscoderSocket(io);
registerWatchPartySockets(io);

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));

// Serve HLS manifests, segments, and thumbnails with proper MIME types and caching
app.use(
  "/media",
  (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.path.endsWith(".m3u8")) {
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      res.setHeader("Cache-Control", "no-cache");
    } else if (req.path.endsWith(".ts")) {
      res.setHeader("Content-Type", "video/mp2t");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    }
    next();
  },
  express.static(path.resolve(storagePaths.root))
);

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "StreamV API" });
});

app.use("/api/auth", authRoutes);
app.use("/api/videos", videoRoutes);
app.use("/api/library", libraryRoutes);
app.use("/api/parties", partyRoutes);
app.use("/api/admin", adminRoutes);

server.listen(config.port, () => {
  console.log(`StreamV API & Watch Party server running on http://localhost:${config.port}`);
  recoverPendingTranscodes().catch((err) => {
    console.error("Failed to recover pending transcodes:", err);
  });
});
