import { Router } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { Role, TranscodeStatus, VideoType } from "@prisma/client";
import { prisma } from "../prisma";
import { requireAdmin } from "../middleware/auth";
import { storagePaths } from "../config";
import { triggerTranscodeWorker } from "../services/transcoder";
import { getActiveRoomCount } from "../services/watchParty";
import { cacheDel } from "../services/redis";

const router = Router();

const storage = multer.diskStorage({
  destination: (_req, file, cb) => {
    if (file.fieldname === "thumbnail") {
      fs.mkdirSync(storagePaths.thumbnails, { recursive: true });
      cb(null, storagePaths.thumbnails);
    } else {
      fs.mkdirSync(storagePaths.uploads, { recursive: true });
      cb(null, storagePaths.uploads);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || (file.fieldname === "thumbnail" ? ".jpg" : ".mp4");
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 4 * 1024 * 1024 * 1024, // 4 GB max
  },
});

function parseCsvList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function getDirSizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirSizeBytes(full);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        // ignore transient file errors
      }
    }
  }
  return total;
}

router.use(requireAdmin);

// ===================== DASHBOARD OVERVIEW & ANALYTICS =====================

router.get("/stats", async (_req, res) => {
  try {
    const [
      totalVideos,
      readyVideos,
      processingVideos,
      failedVideos,
      moviesCount,
      shortClipsCount,
      episodesCount,
      totalSeries,
      totalUsers,
      adminUsers,
      totalParties,
      totalFavorites,
      viewsAgg,
      topVideos,
      recentUsers,
    ] = await Promise.all([
      prisma.video.count(),
      prisma.video.count({ where: { status: TranscodeStatus.READY } }),
      prisma.video.count({ where: { status: { in: [TranscodeStatus.QUEUED, TranscodeStatus.PROCESSING] } } }),
      prisma.video.count({ where: { status: TranscodeStatus.FAILED } }),
      prisma.video.count({ where: { type: VideoType.MOVIE } }),
      prisma.video.count({ where: { type: VideoType.SHORT_CLIP } }),
      prisma.video.count({ where: { type: VideoType.EPISODE } }),
      prisma.series.count(),
      prisma.user.count(),
      prisma.user.count({ where: { role: Role.ADMIN } }),
      prisma.watchParty.count(),
      prisma.favorite.count(),
      prisma.video.aggregate({ _sum: { views: true } }),
      prisma.video.findMany({
        orderBy: [{ views: "desc" }, { createdAt: "desc" }],
        take: 5,
        select: {
          id: true,
          title: true,
          type: true,
          views: true,
          status: true,
          thumbnailPath: true,
          availableQualities: true,
          _count: { select: { favorites: true } },
        },
      }),
      prisma.user.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          username: true,
          email: true,
          role: true,
          avatarColor: true,
          createdAt: true,
        },
      }),
    ]);

    const storageBytes = getDirSizeBytes(storagePaths.root);

    res.json({
      totalVideos,
      readyVideos,
      processingVideos,
      failedVideos,
      countsByType: {
        movies: moviesCount,
        shortClips: shortClipsCount,
        episodes: episodesCount,
      },
      totalSeries,
      totalUsers,
      adminUsers,
      totalParties,
      totalFavorites,
      totalViews: viewsAgg._sum.views || 0,
      storageBytes,
      topVideos,
      recentUsers,
    });
  } catch (err) {
    console.error("[Admin] stats error:", err);
    res.status(500).json({ error: "Failed to load admin stats" });
  }
});

// ===================== USER MANAGEMENT =====================

router.get("/users", async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const role = typeof req.query.role === "string" ? req.query.role.toUpperCase() : "";

    const where: Record<string, unknown> = {};
    if (role === "USER" || role === "ADMIN") {
      where.role = role;
    }
    if (q) {
      where.OR = [
        { username: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ];
    }

    const users = await prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        avatarColor: true,
        createdAt: true,
        _count: {
          select: {
            favorites: true,
            watchHistory: true,
            hostedParties: true,
          },
        },
      },
    });

    res.json({ users });
  } catch (err) {
    console.error("[Admin] list users error:", err);
    res.status(500).json({ error: "Failed to load users" });
  }
});

router.patch("/users/:id", async (req, res) => {
  try {
    const targetId = String(req.params.id);
    const data: Record<string, unknown> = {};

    if (typeof req.body.role === "string" && ["USER", "ADMIN"].includes(req.body.role)) {
      if (targetId === req.user!.id && req.body.role !== "ADMIN") {
        res.status(400).json({ error: "You cannot demote your own admin account" });
        return;
      }
      data.role = req.body.role as Role;
    }

    if (typeof req.body.username === "string" && req.body.username.trim().length >= 2) {
      data.username = req.body.username.trim();
    }

    const user = await prisma.user.update({
      where: { id: targetId },
      data,
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        avatarColor: true,
        createdAt: true,
        _count: { select: { favorites: true, watchHistory: true, hostedParties: true } },
      },
    });

    res.json({ user });
  } catch (err) {
    console.error("[Admin] update user error:", err);
    res.status(400).json({ error: "Failed to update user (username may already exist)" });
  }
});

router.delete("/users/:id", async (req, res) => {
  try {
    const targetId = String(req.params.id);
    if (targetId === req.user!.id) {
      res.status(400).json({ error: "You cannot delete your own account" });
      return;
    }
    await prisma.user.delete({ where: { id: targetId } });
    res.json({ ok: true });
  } catch (err) {
    console.error("[Admin] delete user error:", err);
    res.status(404).json({ error: "User not found" });
  }
});

// ===================== VIDEO MANAGEMENT =====================

router.get("/videos", async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const type = typeof req.query.type === "string" ? req.query.type.toUpperCase() : "";
    const status = typeof req.query.status === "string" ? req.query.status.toUpperCase() : "";

    const where: Record<string, unknown> = {};
    if (["MOVIE", "SHORT_CLIP", "EPISODE"].includes(type)) where.type = type;
    if (["QUEUED", "PROCESSING", "READY", "FAILED"].includes(status)) where.status = status;
    if (q) {
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
      ];
    }

    const videos = await prisma.video.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        series: { select: { id: true, title: true } },
        _count: { select: { favorites: true, watchHistory: true } },
      },
    });
    res.json({ videos });
  } catch (err) {
    console.error("[Admin] list videos error:", err);
    res.status(500).json({ error: "Failed to list videos" });
  }
});

router.post(
  "/videos/upload",
  upload.fields([
    { name: "video", maxCount: 1 },
    { name: "thumbnail", maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const videoFile = files?.video?.[0];
      const thumbFile = files?.thumbnail?.[0];

      if (!videoFile) {
        res.status(400).json({ error: "Video file is required" });
        return;
      }

      const title = String(req.body.title || path.parse(videoFile.originalname).name).trim();
      const description = String(req.body.description || "").trim();
      const rawType = String(req.body.type || "MOVIE").toUpperCase();
      const type: VideoType = ["MOVIE", "SHORT_CLIP", "EPISODE"].includes(rawType)
        ? (rawType as VideoType)
        : VideoType.MOVIE;

      const genres = parseCsvList(req.body.genres);
      const tags = parseCsvList(req.body.tags);
      const releaseYear = req.body.releaseYear ? Number(req.body.releaseYear) || null : null;
      const seriesId = req.body.seriesId ? String(req.body.seriesId).trim() || null : null;
      const seasonNumber = req.body.seasonNumber ? Number(req.body.seasonNumber) || null : null;
      const episodeNumber = req.body.episodeNumber ? Number(req.body.episodeNumber) || null : null;

      const thumbnailPath = thumbFile ? `/media/thumbnails/${thumbFile.filename}` : null;

      const video = await prisma.video.create({
        data: {
          title,
          description,
          type,
          genres,
          tags,
          releaseYear,
          seriesId,
          seasonNumber,
          episodeNumber,
          originalPath: videoFile.path,
          thumbnailPath,
          status: TranscodeStatus.QUEUED,
          transcodeProgress: 0,
          uploadedById: req.user!.id,
        },
        include: {
          series: { select: { id: true, title: true } },
        },
      });

      triggerTranscodeWorker();

      res.status(201).json({ video });
    } catch (err) {
      console.error("[Admin] upload error:", err);
      res.status(500).json({ error: "Upload failed" });
    }
  }
);

router.patch("/videos/:id", async (req, res) => {
  try {
    const data: Record<string, unknown> = {};
    if (typeof req.body.title === "string") data.title = req.body.title.trim();
    if (typeof req.body.description === "string") data.description = req.body.description.trim();
    if (typeof req.body.type === "string" && ["MOVIE", "SHORT_CLIP", "EPISODE"].includes(req.body.type)) {
      data.type = req.body.type;
    }
    if (req.body.genres !== undefined) data.genres = parseCsvList(req.body.genres);
    if (req.body.tags !== undefined) data.tags = parseCsvList(req.body.tags);
    if (req.body.releaseYear !== undefined) data.releaseYear = Number(req.body.releaseYear) || null;
    if (req.body.seriesId !== undefined) data.seriesId = req.body.seriesId || null;
    if (req.body.seasonNumber !== undefined) data.seasonNumber = Number(req.body.seasonNumber) || null;
    if (req.body.episodeNumber !== undefined) data.episodeNumber = Number(req.body.episodeNumber) || null;
    if (typeof req.body.isPublished === "boolean") data.isPublished = req.body.isPublished;

    const video = await prisma.video.update({
      where: { id: String(req.params.id) },
      data,
      include: {
        series: { select: { id: true, title: true } },
        _count: { select: { favorites: true, watchHistory: true } },
      },
    });
    res.json({ video });
  } catch (err) {
    console.error("[Admin] update video error:", err);
    res.status(404).json({ error: "Video not found" });
  }
});

router.post(
  "/videos/:id/thumbnail",
  upload.single("thumbnail"),
  async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "Thumbnail image is required" });
        return;
      }
      const existing = await prisma.video.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) {
        res.status(404).json({ error: "Video not found" });
        return;
      }

      // Remove old thumbnail if it exists
      if (existing.thumbnailPath) {
        const oldPath = path.join(storagePaths.thumbnails, path.basename(existing.thumbnailPath));
        if (fs.existsSync(oldPath)) {
          try { fs.unlinkSync(oldPath); } catch { /* ignore */ }
        }
      }

      const thumbnailPath = `/media/thumbnails/${file.filename}`;
      const video = await prisma.video.update({
        where: { id: existing.id },
        data: { thumbnailPath },
        include: {
          series: { select: { id: true, title: true } },
          _count: { select: { favorites: true, watchHistory: true } },
        },
      });

      res.json({ video });
    } catch (err) {
      console.error("[Admin] update thumbnail error:", err);
      res.status(500).json({ error: "Failed to update thumbnail" });
    }
  }
);

router.post("/videos/:id/retranscode", async (req, res) => {
  try {
    const video = await prisma.video.update({
      where: { id: String(req.params.id) },
      data: {
        status: TranscodeStatus.QUEUED,
        transcodeProgress: 0,
        transcodeError: null,
      },
    });
    triggerTranscodeWorker();
    res.json({ video });
  } catch {
    res.status(404).json({ error: "Video not found" });
  }
});

router.delete("/videos/:id", async (req, res) => {
  try {
    const video = await prisma.video.findUnique({ where: { id: String(req.params.id) } });
    if (!video) {
      res.status(404).json({ error: "Video not found" });
      return;
    }

    await prisma.video.delete({ where: { id: video.id } });

    try {
      if (video.originalPath && fs.existsSync(video.originalPath)) {
        fs.unlinkSync(video.originalPath);
      }
      const hlsDir = path.join(storagePaths.hls, video.id);
      if (fs.existsSync(hlsDir)) {
        fs.rmSync(hlsDir, { recursive: true, force: true });
      }
      const keyFile = path.join(storagePaths.keys, `${video.id}.key`);
      if (fs.existsSync(keyFile)) {
        fs.unlinkSync(keyFile);
      }
      if (video.thumbnailPath) {
        const thumbFile = path.join(storagePaths.thumbnails, path.basename(video.thumbnailPath));
        if (fs.existsSync(thumbFile)) {
          fs.unlinkSync(thumbFile);
        }
      }
    } catch (cleanupErr) {
      console.warn("[Admin] File cleanup warning:", cleanupErr);
    }

    await cacheDel("featured_catalog");
    res.json({ ok: true });
  } catch (err) {
    console.error("[Admin] delete video error:", err);
    res.status(500).json({ error: "Failed to delete video" });
  }
});

// ===================== SERIES MANAGEMENT =====================

router.get("/series", async (_req, res) => {
  try {
    const series = await prisma.series.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { episodes: true } } },
    });
    res.json({ series });
  } catch {
    res.status(500).json({ error: "Failed to list series" });
  }
});

router.post("/series", async (req, res) => {
  try {
    const title = String(req.body.title || "").trim();
    if (!title) {
      res.status(400).json({ error: "Series title is required" });
      return;
    }
    const series = await prisma.series.create({
      data: {
        title,
        description: String(req.body.description || "").trim(),
        genres: parseCsvList(req.body.genres),
        releaseYear: req.body.releaseYear ? Number(req.body.releaseYear) || null : null,
      },
      include: { _count: { select: { episodes: true } } },
    });
    res.status(201).json({ series });
  } catch (err) {
    console.error("[Admin] create series error:", err);
    res.status(500).json({ error: "Failed to create series" });
  }
});

router.patch("/series/:id", async (req, res) => {
  try {
    const data: Record<string, unknown> = {};
    if (typeof req.body.title === "string" && req.body.title.trim()) data.title = req.body.title.trim();
    if (typeof req.body.description === "string") data.description = req.body.description.trim();
    if (req.body.genres !== undefined) data.genres = parseCsvList(req.body.genres);
    if (req.body.releaseYear !== undefined) data.releaseYear = Number(req.body.releaseYear) || null;

    const series = await prisma.series.update({
      where: { id: String(req.params.id) },
      data,
      include: { _count: { select: { episodes: true } } },
    });
    res.json({ series });
  } catch {
    res.status(404).json({ error: "Series not found" });
  }
});

router.delete("/series/:id", async (req, res) => {
  try {
    await prisma.series.delete({ where: { id: String(req.params.id) } });
    res.json({ ok: true });
  } catch {
    res.status(404).json({ error: "Series not found" });
  }
});

// ===================== WATCH PARTIES MONITOR =====================

router.get("/parties", async (_req, res) => {
  try {
    const parties = await prisma.watchParty.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        host: { select: { id: true, username: true, email: true, avatarColor: true } },
        video: { select: { id: true, title: true, thumbnailPath: true } },
        _count: { select: { messages: true } },
      },
    });
    res.json({
      parties: parties.map((p) => ({
        ...p,
        activeCount: getActiveRoomCount(p.code),
      })),
    });
  } catch (err) {
    console.error("[Admin] list parties error:", err);
    res.status(500).json({ error: "Failed to load watch parties" });
  }
});

router.delete("/parties/:id", async (req, res) => {
  try {
    await prisma.watchParty.delete({ where: { id: String(req.params.id) } });
    res.json({ ok: true });
  } catch {
    res.status(404).json({ error: "Watch party not found" });
  }
});

export default router;
