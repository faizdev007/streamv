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
const auth_1 = __importDefault(require("./routes/auth"));
const videos_1 = __importDefault(require("./routes/videos"));
const library_1 = __importDefault(require("./routes/library"));
const parties_1 = __importDefault(require("./routes/parties"));
const admin_1 = __importDefault(require("./routes/admin"));
const watchParty_1 = require("./services/watchParty");
const transcoder_1 = require("./services/transcoder");
(0, config_1.ensureStorageDirs)();
const app = (0, express_1.default)();
const server = http_1.default.createServer(app);
const io = new socket_io_1.Server(server, {
    cors: {
        origin: true,
        credentials: true,
    },
});
(0, transcoder_1.setTranscoderSocket)(io);
(0, watchParty_1.registerWatchPartySockets)(io);
app.use((0, cors_1.default)({
    origin: true,
    credentials: true,
}));
app.use((0, cookie_parser_1.default)());
app.use(express_1.default.json({ limit: "10mb" }));
// Serve HLS manifests, segments, and thumbnails with proper MIME types and caching
app.use("/media", (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.path.endsWith(".m3u8")) {
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        res.setHeader("Cache-Control", "no-cache");
    }
    else if (req.path.endsWith(".ts")) {
        res.setHeader("Content-Type", "video/mp2t");
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    }
    next();
}, express_1.default.static(path_1.default.resolve(config_1.storagePaths.root)));
app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "StreamV API" });
});
app.use("/api/auth", auth_1.default);
app.use("/api/videos", videos_1.default);
app.use("/api/library", library_1.default);
app.use("/api/parties", parties_1.default);
app.use("/api/admin", admin_1.default);
server.listen(config_1.config.port, () => {
    console.log(`StreamV API & Watch Party server running on http://localhost:${config_1.config.port}`);
    (0, transcoder_1.recoverPendingTranscodes)().catch((err) => {
        console.error("Failed to recover pending transcodes:", err);
    });
});
