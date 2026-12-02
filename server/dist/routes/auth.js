"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const zod_1 = require("zod");
const prisma_1 = require("../prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
const AVATAR_COLORS = ["#ec4899", "#8b5cf6", "#06b6d4", "#10b981", "#f59e0b", "#ef4444", "#3b82f6"];
const registerSchema = zod_1.z.object({
    email: zod_1.z.string().email(),
    username: zod_1.z.string().min(2).max(30),
    password: zod_1.z.string().min(6).max(100),
});
const loginSchema = zod_1.z.object({
    email: zod_1.z.string().email(),
    password: zod_1.z.string().min(1),
});
function setAuthCookie(res, token) {
    res.cookie("streamv_token", token, {
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        maxAge: 30 * 24 * 60 * 60 * 1000,
    });
}
router.post("/register", async (req, res) => {
    try {
        const parsed = registerSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid input" });
            return;
        }
        const email = parsed.data.email.toLowerCase().trim();
        const username = parsed.data.username.trim();
        const existing = await prisma_1.prisma.user.findFirst({
            where: { OR: [{ email }, { username }] },
        });
        if (existing) {
            res.status(409).json({
                error: existing.email === email ? "Email is already registered" : "Username is already taken",
            });
            return;
        }
        const passwordHash = await bcryptjs_1.default.hash(parsed.data.password, 10);
        const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
        const user = await prisma_1.prisma.user.create({
            data: { email, username, passwordHash, avatarColor },
            select: { id: true, email: true, username: true, role: true, avatarColor: true, createdAt: true },
        });
        const token = (0, auth_1.signToken)(user.id);
        setAuthCookie(res, token);
        res.status(201).json({ user, token });
    }
    catch (err) {
        console.error("[Auth] register error:", err);
        res.status(500).json({ error: "Registration failed" });
    }
});
router.post("/login", async (req, res) => {
    try {
        const parsed = loginSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: "Valid email and password are required" });
            return;
        }
        const email = parsed.data.email.toLowerCase().trim();
        const user = await prisma_1.prisma.user.findUnique({ where: { email } });
        if (!user) {
            res.status(401).json({ error: "Invalid email or password" });
            return;
        }
        const valid = await bcryptjs_1.default.compare(parsed.data.password, user.passwordHash);
        if (!valid) {
            res.status(401).json({ error: "Invalid email or password" });
            return;
        }
        const token = (0, auth_1.signToken)(user.id);
        setAuthCookie(res, token);
        res.json({
            user: {
                id: user.id,
                email: user.email,
                username: user.username,
                role: user.role,
                avatarColor: user.avatarColor,
                createdAt: user.createdAt,
            },
            token,
        });
    }
    catch (err) {
        console.error("[Auth] login error:", err);
        res.status(500).json({ error: "Login failed" });
    }
});
router.post("/logout", (_req, res) => {
    res.clearCookie("streamv_token");
    res.json({ ok: true });
});
router.get("/me", auth_1.requireAuth, (req, res) => {
    res.json({ user: req.user });
});
exports.default = router;
