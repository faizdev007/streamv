"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.storagePaths = exports.config = void 0;
exports.ensureStorageDirs = ensureStorageDirs;
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
exports.config = {
    port: Number(process.env.PORT) || 4000,
    jwtSecret: process.env.JWT_SECRET || "streamv_super_secret_local_dev_key",
    clientUrl: process.env.CLIENT_URL || "http://localhost:3000",
    storageDir: process.env.STORAGE_DIR || path_1.default.resolve(__dirname, "../../storage"),
};
exports.storagePaths = {
    root: exports.config.storageDir,
    uploads: path_1.default.join(exports.config.storageDir, "uploads"),
    hls: path_1.default.join(exports.config.storageDir, "hls"),
    thumbnails: path_1.default.join(exports.config.storageDir, "thumbnails"),
};
function ensureStorageDirs() {
    for (const dir of Object.values(exports.storagePaths)) {
        fs_1.default.mkdirSync(dir, { recursive: true });
    }
}
