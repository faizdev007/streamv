"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const client_1 = require("@prisma/client");
const prisma_1 = require("../prisma");
const auth_1 = require("../middleware/auth");
const streamSecurity_1 = require("../services/streamSecurity");
const redis_1 = require("../services/redis");
const router = (0, express_1.Router)();
router.get("/featured", auth_1.optionalAuth, async (req, res) => {
    try {
        const baseWhere = {
            status: client_1.TranscodeStatus.READY,
            isPublished: true,
        };
        let catalog = await (0, redis_1.cacheGet)("featured_catalog");
        if (!catalog) {
            const [latest, movies, shortClips, episodes, series] = await Promise.all([
                prisma_1.prisma.video.findMany({
                    where: baseWhere,
                    orderBy: [{ views: "desc" }, { createdAt: "desc" }],
                    take: 12,
                    include: { series: { select: { id: true, title: true } } },
                }),
                prisma_1.prisma.video.findMany({
                    where: { ...baseWhere, type: client_1.VideoType.MOVIE },
                    orderBy: { createdAt: "desc" },
                    take: 12,
                }),
                prisma_1.prisma.video.findMany({
                    where: { ...baseWhere, type: client_1.VideoType.SHORT_CLIP },
                    orderBy: { createdAt: "desc" },
                    take: 12,
                }),
                prisma_1.prisma.video.findMany({
                    where: { ...baseWhere, type: client_1.VideoType.EPISODE },
                    orderBy: { createdAt: "desc" },
                    take: 12,
                    include: { series: { select: { id: true, title: true } } },
                }),
                prisma_1.prisma.series.findMany({
                    orderBy: { createdAt: "desc" },
                    include: {
                        episodes: {
                            where: baseWhere,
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
                }),
            ]);
            const genreSet = new Set();
            for (const v of [...latest, ...movies, ...shortClips, ...episodes]) {
                for (const g of v.genres)
                    genreSet.add(g);
            }
            catalog = {
                hero: latest[0] || null,
                trending: latest,
                movies,
                shortClips,
                episodes,
                series: series.filter((s) => s.episodes.length > 0),
                genres: Array.from(genreSet).sort(),
            };
            await (0, redis_1.cacheSet)("featured_catalog", catalog, 30);
        }
        let continueWatching = [];
        if (req.user) {
            const history = await prisma_1.prisma.watchHistory.findMany({
                where: {
                    userId: req.user.id,
                    completed: false,
                    progressSec: { gt: 2 },
                    video: baseWhere,
                },
                orderBy: { lastWatchedAt: "desc" },
                take: 10,
                include: {
                    video: { include: { series: { select: { id: true, title: true } } } },
                },
            });
            continueWatching = history;
        }
        res.json({
            ...catalog,
            continueWatching,
        });
    }
    catch (err) {
        console.error("[Videos] featured error:", err);
        res.status(500).json({ error: "Failed to load catalog" });
    }
});
router.get("/series", async (_req, res) => {
    try {
        const series = await prisma_1.prisma.series.findMany({
            orderBy: { createdAt: "desc" },
            include: {
                episodes: {
                    where: { status: client_1.TranscodeStatus.READY, isPublished: true },
                    orderBy: [{ seasonNumber: "asc" }, { episodeNumber: "asc" }],
                },
            },
        });
        res.json({ series });
    }
    catch (err) {
        console.error("[Videos] series error:", err);
        res.status(500).json({ error: "Failed to load series" });
    }
});
router.get("/series/:id", async (req, res) => {
    try {
        const series = await prisma_1.prisma.series.findUnique({
            where: { id: String(req.params.id) },
            include: {
                episodes: {
                    where: { status: client_1.TranscodeStatus.READY, isPublished: true },
                    orderBy: [{ seasonNumber: "asc" }, { episodeNumber: "asc" }],
                },
            },
        });
        if (!series) {
            res.status(404).json({ error: "Series not found" });
            return;
        }
        res.json({ series });
    }
    catch (err) {
        console.error("[Videos] series detail error:", err);
        res.status(500).json({ error: "Failed to load series" });
    }
});
router.get("/", auth_1.optionalAuth, async (req, res) => {
    try {
        const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
        const type = typeof req.query.type === "string" ? req.query.type.toUpperCase() : "";
        const genre = typeof req.query.genre === "string" ? req.query.genre.trim() : "";
        const sort = typeof req.query.sort === "string" ? req.query.sort : "latest";
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 24));
        const offset = Math.max(0, Number(req.query.offset) || 0);
        const where = {
            status: client_1.TranscodeStatus.READY,
            isPublished: true,
        };
        if (type && ["MOVIE", "SHORT_CLIP", "EPISODE"].includes(type)) {
            where.type = type;
        }
        if (genre) {
            where.genres = { has: genre };
        }
        if (q) {
            where.OR = [
                { title: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
                { genres: { has: q } },
                { tags: { has: q } },
                { series: { title: { contains: q, mode: "insensitive" } } },
            ];
        }
        const orderBy = sort === "views"
            ? { views: "desc" }
            : sort === "oldest"
                ? { createdAt: "asc" }
                : { createdAt: "desc" };
        const [videos, total] = await Promise.all([
            prisma_1.prisma.video.findMany({
                where,
                orderBy,
                take: limit,
                skip: offset,
                include: { series: { select: { id: true, title: true } } },
            }),
            prisma_1.prisma.video.count({ where }),
        ]);
        res.json({ videos, total, limit, offset });
    }
    catch (err) {
        console.error("[Videos] search error:", err);
        res.status(500).json({ error: "Search failed" });
    }
});
router.get("/:id", auth_1.optionalAuth, async (req, res) => {
    try {
        const video = await prisma_1.prisma.video.findUnique({
            where: { id: String(req.params.id) },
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
                                availableQualities: true,
                            },
                        },
                    },
                },
                _count: { select: { favorites: true } },
            },
        });
        if (!video) {
            res.status(404).json({ error: "Video not found" });
            return;
        }
        let isFavorited = false;
        let watchHistory = null;
        if (req.user) {
            const [fav, hist] = await Promise.all([
                prisma_1.prisma.favorite.findUnique({
                    where: { userId_videoId: { userId: req.user.id, videoId: video.id } },
                }),
                prisma_1.prisma.watchHistory.findUnique({
                    where: { userId_videoId: { userId: req.user.id, videoId: video.id } },
                }),
            ]);
            isFavorited = Boolean(fav);
            watchHistory = hist;
        }
        const related = await prisma_1.prisma.video.findMany({
            where: {
                id: { not: video.id },
                status: client_1.TranscodeStatus.READY,
                isPublished: true,
            },
            orderBy: [{ views: "desc" }, { createdAt: "desc" }],
            take: 8,
            include: { series: { select: { id: true, title: true } } },
        });
        const { originalPath: _hidden, ...safeVideo } = video;
        const signedStreamUrl = video.status === client_1.TranscodeStatus.READY ? (0, streamSecurity_1.buildSignedMasterUrl)(video.id, req) : null;
        res.json({
            video: { ...safeVideo, signedStreamUrl },
            isFavorited,
            watchHistory,
            related,
        });
    }
    catch (err) {
        console.error("[Videos] detail error:", err);
        res.status(500).json({ error: "Failed to load video" });
    }
});
router.post("/:id/view", async (req, res) => {
    try {
        const video = await prisma_1.prisma.video.update({
            where: { id: String(req.params.id) },
            data: { views: { increment: 1 } },
            select: { id: true, views: true },
        });
        res.json(video);
    }
    catch {
        res.status(404).json({ error: "Video not found" });
    }
});
exports.default = router;
