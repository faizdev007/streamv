"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const prisma_1 = require("../prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.get("/favorites", auth_1.requireAuth, async (req, res) => {
    try {
        const favorites = await prisma_1.prisma.favorite.findMany({
            where: { userId: req.user.id },
            orderBy: { createdAt: "desc" },
            include: {
                video: {
                    include: { series: { select: { id: true, title: true } } },
                },
            },
        });
        res.json({ favorites });
    }
    catch (err) {
        console.error("[Library] favorites error:", err);
        res.status(500).json({ error: "Failed to load favorites" });
    }
});
router.post("/favorites/:videoId", auth_1.requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;
        const videoId = String(req.params.videoId);
        const existing = await prisma_1.prisma.favorite.findUnique({
            where: { userId_videoId: { userId, videoId } },
        });
        if (existing) {
            await prisma_1.prisma.favorite.delete({ where: { id: existing.id } });
            res.json({ isFavorited: false });
        }
        else {
            await prisma_1.prisma.favorite.create({ data: { userId, videoId } });
            res.json({ isFavorited: true });
        }
    }
    catch (err) {
        console.error("[Library] toggle favorite error:", err);
        res.status(500).json({ error: "Failed to update favorite" });
    }
});
router.get("/history", auth_1.requireAuth, async (req, res) => {
    try {
        const history = await prisma_1.prisma.watchHistory.findMany({
            where: { userId: req.user.id },
            orderBy: { lastWatchedAt: "desc" },
            include: {
                video: {
                    include: { series: { select: { id: true, title: true } } },
                },
            },
        });
        const continueWatching = history.filter((h) => !h.completed && h.progressSec > 2);
        const watched = history.filter((h) => h.completed);
        res.json({ history, continueWatching, watched });
    }
    catch (err) {
        console.error("[Library] history error:", err);
        res.status(500).json({ error: "Failed to load watch history" });
    }
});
router.post("/history/:videoId", auth_1.requireAuth, async (req, res) => {
    try {
        const userId = req.user.id;
        const videoId = String(req.params.videoId);
        const progressSec = Math.max(0, Number(req.body.progressSec) || 0);
        const durationSec = Math.max(0, Number(req.body.durationSec) || 0);
        const explicitCompleted = typeof req.body.completed === "boolean" ? req.body.completed : null;
        const autoCompleted = durationSec > 0 && progressSec / durationSec >= 0.9;
        const completed = explicitCompleted !== null ? explicitCompleted : autoCompleted;
        const record = await prisma_1.prisma.watchHistory.upsert({
            where: { userId_videoId: { userId, videoId } },
            update: {
                progressSec: completed && explicitCompleted === true && durationSec > 0 ? durationSec : progressSec,
                durationSec: durationSec || undefined,
                completed,
                lastWatchedAt: new Date(),
            },
            create: {
                userId,
                videoId,
                progressSec,
                durationSec,
                completed,
                lastWatchedAt: new Date(),
            },
        });
        res.json({ watchHistory: record });
    }
    catch (err) {
        console.error("[Library] save progress error:", err);
        res.status(500).json({ error: "Failed to save progress" });
    }
});
router.delete("/history/:videoId", auth_1.requireAuth, async (req, res) => {
    try {
        await prisma_1.prisma.watchHistory.deleteMany({
            where: { userId: req.user.id, videoId: String(req.params.videoId) },
        });
        res.json({ ok: true });
    }
    catch {
        res.status(500).json({ error: "Failed to clear history item" });
    }
});
exports.default = router;
