"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const crypto_1 = __importDefault(require("crypto"));
const client_1 = require("@prisma/client");
const prisma_1 = require("../prisma");
const auth_1 = require("../middleware/auth");
const watchParty_1 = require("../services/watchParty");
const streamSecurity_1 = require("../services/streamSecurity");
const router = (0, express_1.Router)();
function generateCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto_1.default.randomBytes(6);
    let code = "";
    for (let i = 0; i < 6; i++) {
        code += chars[bytes[i] % chars.length];
    }
    return code;
}
router.post("/", auth_1.requireAuth, async (req, res) => {
    try {
        const videoId = String(req.body.videoId || "");
        const allowGuestsControl = Boolean(req.body.allowGuestsControl);
        const video = await prisma_1.prisma.video.findUnique({ where: { id: videoId } });
        if (!video || video.status !== client_1.TranscodeStatus.READY) {
            res.status(404).json({ error: "Ready video not found" });
            return;
        }
        const name = String(req.body.name || `${req.user.username}'s Watch Party`).trim().slice(0, 80);
        let code = generateCode();
        for (let i = 0; i < 5; i++) {
            const exists = await prisma_1.prisma.watchParty.findUnique({ where: { code } });
            if (!exists)
                break;
            code = generateCode();
        }
        const party = await prisma_1.prisma.watchParty.create({
            data: {
                code,
                name,
                hostId: req.user.id,
                videoId: video.id,
                allowGuestsControl,
            },
            include: {
                video: true,
                host: { select: { id: true, username: true, avatarColor: true } },
            },
        });
        res.status(201).json({ party });
    }
    catch (err) {
        console.error("[Parties] create error:", err);
        res.status(500).json({ error: "Failed to create watch party" });
    }
});
router.get("/", async (_req, res) => {
    try {
        const parties = await prisma_1.prisma.watchParty.findMany({
            where: { isActive: true },
            orderBy: { createdAt: "desc" },
            take: 20,
            include: {
                host: { select: { id: true, username: true, avatarColor: true } },
                video: {
                    select: {
                        id: true,
                        title: true,
                        thumbnailPath: true,
                        type: true,
                        durationSec: true,
                    },
                },
            },
        });
        const enriched = parties.map((p) => ({
            ...p,
            activeCount: (0, watchParty_1.getActiveRoomCount)(p.code),
        }));
        res.json({ parties: enriched });
    }
    catch (err) {
        console.error("[Parties] list error:", err);
        res.status(500).json({ error: "Failed to list watch parties" });
    }
});
router.get("/:code", async (req, res) => {
    try {
        const code = req.params.code.toUpperCase().trim();
        const party = await prisma_1.prisma.watchParty.findUnique({
            where: { code },
            include: {
                host: { select: { id: true, username: true, avatarColor: true } },
                video: {
                    include: {
                        series: {
                            include: {
                                episodes: {
                                    where: { status: client_1.TranscodeStatus.READY, isPublished: true },
                                    orderBy: [{ seasonNumber: "asc" }, { episodeNumber: "asc" }],
                                    select: {
                                        id: true,
                                        title: true,
                                        thumbnailPath: true,
                                        durationSec: true,
                                        seasonNumber: true,
                                        episodeNumber: true,
                                    },
                                },
                            },
                        },
                    },
                },
            },
        });
        if (!party) {
            res.status(404).json({ error: "Watch party not found" });
            return;
        }
        const availableVideos = await prisma_1.prisma.video.findMany({
            where: { status: client_1.TranscodeStatus.READY, isPublished: true },
            orderBy: { createdAt: "desc" },
            take: 30,
            select: {
                id: true,
                title: true,
                type: true,
                thumbnailPath: true,
                durationSec: true,
                series: { select: { title: true } },
                seasonNumber: true,
                episodeNumber: true,
            },
        });
        const { originalPath: _hidden, ...safeVideo } = party.video;
        const signedStreamUrl = party.video.status === client_1.TranscodeStatus.READY
            ? (0, streamSecurity_1.buildSignedMasterUrl)(party.video.id, req)
            : null;
        res.json({
            party: { ...party, video: { ...safeVideo, signedStreamUrl } },
            availableVideos,
        });
    }
    catch (err) {
        console.error("[Parties] detail error:", err);
        res.status(500).json({ error: "Failed to load watch party" });
    }
});
exports.default = router;
