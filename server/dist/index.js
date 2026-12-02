"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const http_1 = __importDefault(require("http"));
const cors_1 = __importDefault(require("cors"));
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const path_1 = __importDefault(require("path"));
const socket_io_1 = require("socket.io");
const config_1 = require("./config");
const prisma_1 = require("./prisma");
const redis_1 = require("./services/redis");
const auth_1 = __importDefault(require("./routes/auth"));
const videos_1 = __importDefault(require("./routes/videos"));
const library_1 = __importDefault(require("./routes/library"));
const parties_1 = __importDefault(require("./routes/parties"));
const admin_1 = __importDefault(require("./routes/admin"));
const stream_1 = __importDefault(require("./routes/stream"));
const comments_1 = __importDefault(require("./routes/comments"));
const watchParty_1 = require("./services/watchParty");
const transcoder_1 = require("./services/transcoder");
(0, config_1.ensureStorageDirs)();
(0, redis_1.initRedis)();
if (config_1.config.isProd && config_1.config.jwtSecret.includes("local_dev_key")) {
    console.warn("[WARNING] JWT_SECRET is using the default dev value! Set a strong random JWT_SECRET in server/.env before exposing publicly.");
}
const allowedOrigins = config_1.config.clientUrl
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const corsOrigin = config_1.config.isProd && allowedOrigins.length > 0 ? allowedOrigins : true;
const app = (0, express_1.default)();
app.set("trust proxy", 1);
const server = http_1.default.createServer(app);
const io = new socket_io_1.Server(server, {
    cors: {
        origin: corsOrigin,
        credentials: true,
    },
});
(0, transcoder_1.setTranscoderSocket)(io);
(0, watchParty_1.registerWatchPartySockets)(io);
// Security headers
app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});
app.use((0, cors_1.default)({
    origin: corsOrigin,
    credentials: true,
}));
app.use((0, cookie_parser_1.default)());
app.use(express_1.default.json({ limit: "10mb" }));
// Publicly serve ONLY thumbnails and user avatars — raw uploads, encryption keys, and HLS segments are NEVER publicly exposed!
app.use("/media/thumbnails", (_req, res, next) => {
    res.setHeader("Cache-Control", "public, max-age=86400");
    next();
}, express_1.default.static(path_1.default.resolve(config_1.storagePaths.thumbnails)));
app.use("/media/avatars", (_req, res, next) => {
    res.setHeader("Cache-Control", "public, max-age=86400");
    next();
}, express_1.default.static(path_1.default.resolve(config_1.storagePaths.avatars)));
app.get("/api/health", async (_req, res) => {
    try {
        await prisma_1.prisma.$queryRaw `SELECT 1`;
        res.json({
            status: "ok",
            service: "StreamV API",
            env: config_1.config.nodeEnv,
            redis: (0, redis_1.isRedisReady)() ? "connected" : "fallback",
        });
    }
    catch {
        res.status(503).json({ status: "degraded", service: "StreamV API" });
    }
});
const authLimiter = (0, redis_1.createRateLimiter)({ prefix: "auth", windowSec: 60, max: 30 });
const streamLimiter = (0, redis_1.createRateLimiter)({ prefix: "stream", windowSec: 60, max: 600 });
app.use("/api/auth", authLimiter, auth_1.default);
app.use("/api/stream", streamLimiter, stream_1.default);
app.use("/api/videos", videos_1.default);
app.use("/api/library", library_1.default);
app.use("/api/parties", parties_1.default);
app.use("/api/admin", admin_1.default);
app.use("/api/comments", comments_1.default);
server.listen(config_1.config.port, () => {
    console.log(`StreamV API & Watch Party server running on http://localhost:${config_1.config.port} (${config_1.config.nodeEnv})`);
    (0, transcoder_1.recoverPendingTranscodes)().catch((err) => {
        console.error("Failed to recover pending transcodes:", err);
    });
});
// Graceful shutdown for PM2 / systemd / Docker
function shutdown(signal) {
    console.log(`[StreamV] Received ${signal}, shutting down gracefully...`);
    io.close();
    server.close(async () => {
        await (0, redis_1.closeRedis)();
        await prisma_1.prisma.$disconnect();
        process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
