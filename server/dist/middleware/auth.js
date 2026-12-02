"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.signToken = signToken;
exports.extractToken = extractToken;
exports.optionalAuth = optionalAuth;
exports.requireAuth = requireAuth;
exports.requireAdmin = requireAdmin;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const config_1 = require("../config");
const prisma_1 = require("../prisma");
const client_1 = require("@prisma/client");
function signToken(userId) {
    return jsonwebtoken_1.default.sign({ userId }, config_1.config.jwtSecret, { expiresIn: "30d" });
}
function extractToken(req) {
    if (req.cookies?.streamv_token) {
        return req.cookies.streamv_token;
    }
    const auth = req.headers.authorization;
    if (auth && auth.startsWith("Bearer ")) {
        return auth.slice(7);
    }
    return null;
}
async function optionalAuth(req, _res, next) {
    try {
        const token = extractToken(req);
        if (!token)
            return next();
        const payload = jsonwebtoken_1.default.verify(token, config_1.config.jwtSecret);
        const user = await prisma_1.prisma.user.findUnique({
            where: { id: payload.userId },
            select: {
                id: true,
                email: true,
                username: true,
                role: true,
                avatarColor: true,
                avatarPath: true,
                bio: true,
            },
        });
        if (user) {
            req.user = user;
        }
    }
    catch {
        // Invalid or expired token; treat as anonymous
    }
    next();
}
async function requireAuth(req, res, next) {
    await optionalAuth(req, res, () => { });
    if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
    }
    next();
}
async function requireAdmin(req, res, next) {
    await optionalAuth(req, res, () => { });
    if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
    }
    if (req.user.role !== client_1.Role.ADMIN) {
        res.status(403).json({ error: "Admin access required" });
        return;
    }
    next();
}
