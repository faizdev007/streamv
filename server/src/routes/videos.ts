import { Router } from "express";
import { Prisma, TranscodeStatus, VideoType } from "@prisma/client";
import { prisma } from "../prisma";
import { optionalAuth } from "../middleware/auth";
import { buildSignedMasterUrl } from "../services/streamSecurity";
import { cacheGet, cacheSet } from "../services/redis";

const router = Router();

router.get("/featured", optionalAuth, async (req, res) => {
  try {
    const baseWhere: Prisma.VideoWhereInput = {
      status: TranscodeStatus.READY,
      isPublished: true,
    };

    type CatalogCache = {
      hero: unknown;
      trending: unknown[];
      movies: unknown[];
      shortClips: unknown[];
      episodes: unknown[];
      series: unknown[];
      genres: string[];
    };

    let catalog = await cacheGet<CatalogCache>("featured_catalog");

    if (!catalog) {
      const [latest, movies, shortClips, episodes, series] = await Promise.all([
        prisma.video.findMany({
          where: baseWhere,
          orderBy: [{ views: "desc" }, { createdAt: "desc" }],
          take: 12,
          include: { series: { select: { id: true, title: true } } },
        }),
        prisma.video.findMany({
          where: { ...baseWhere, type: VideoType.MOVIE },
          orderBy: { createdAt: "desc" },
          take: 12,
        }),
        prisma.video.findMany({
          where: { ...baseWhere, type: VideoType.SHORT_CLIP },
          orderBy: { createdAt: "desc" },
          take: 12,
        }),
        prisma.video.findMany({
          where: { ...baseWhere, type: VideoType.EPISODE },
          orderBy: { createdAt: "desc" },
          take: 12,
          include: { series: { select: { id: true, title: true } } },
        }),
        prisma.series.findMany({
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

      const genreSet = new Set<string>();
      for (const v of [...latest, ...movies, ...shortClips, ...episodes]) {
        for (const g of v.genres) genreSet.add(g);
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
      await cacheSet("featured_catalog", catalog, 30);
    }

    let continueWatching: unknown[] = [];
    if (req.user) {
      const history = await prisma.watchHistory.findMany({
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
  } catch (err) {
    console.error("[Videos] featured error:", err);
    res.status(500).json({ error: "Failed to load catalog" });
  }
});

router.get("/series", async (_req, res) => {
  try {
    const series = await prisma.series.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        episodes: {
          where: { status: TranscodeStatus.READY, isPublished: true },
          orderBy: [{ seasonNumber: "asc" }, { episodeNumber: "asc" }],
        },
      },
    });
    res.json({ series });
  } catch (err) {
    console.error("[Videos] series error:", err);
    res.status(500).json({ error: "Failed to load series" });
  }
});

router.get("/series/:id", async (req, res) => {
  try {
    const series = await prisma.series.findUnique({
      where: { id: String(req.params.id) },
      include: {
        episodes: {
          where: { status: TranscodeStatus.READY, isPublished: true },
          orderBy: [{ seasonNumber: "asc" }, { episodeNumber: "asc" }],
        },
      },
    });
    if (!series) {
      res.status(404).json({ error: "Series not found" });
      return;
    }
    res.json({ series });
  } catch (err) {
    console.error("[Videos] series detail error:", err);
    res.status(500).json({ error: "Failed to load series" });
  }
});

router.get("/", optionalAuth, async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const type = typeof req.query.type === "string" ? req.query.type.toUpperCase() : "";
    const genre = typeof req.query.genre === "string" ? req.query.genre.trim() : "";
    const sort = typeof req.query.sort === "string" ? req.query.sort : "latest";
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 24));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const where: Prisma.VideoWhereInput = {
      status: TranscodeStatus.READY,
      isPublished: true,
    };

    if (type && ["MOVIE", "SHORT_CLIP", "EPISODE"].includes(type)) {
      where.type = type as VideoType;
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

    const orderBy: Prisma.VideoOrderByWithRelationInput =
      sort === "views"
        ? { views: "desc" }
        : sort === "oldest"
          ? { createdAt: "asc" }
          : { createdAt: "desc" };

    const [videos, total] = await Promise.all([
      prisma.video.findMany({
        where,
        orderBy,
        take: limit,
        skip: offset,
        include: { series: { select: { id: true, title: true } } },
      }),
      prisma.video.count({ where }),
    ]);

    res.json({ videos, total, limit, offset });
  } catch (err) {
    console.error("[Videos] search error:", err);
    res.status(500).json({ error: "Search failed" });
  }
});

router.get("/:id", optionalAuth, async (req, res) => {
  try {
    const video = await prisma.video.findUnique({
      where: { id: String(req.params.id) },
      include: {
        series: {
          include: {
            episodes: {
              where: { status: TranscodeStatus.READY, isPublished: true },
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
        prisma.favorite.findUnique({
          where: { userId_videoId: { userId: req.user.id, videoId: video.id } },
        }),
        prisma.watchHistory.findUnique({
          where: { userId_videoId: { userId: req.user.id, videoId: video.id } },
        }),
      ]);
      isFavorited = Boolean(fav);
      watchHistory = hist;
    }

    const related = await prisma.video.findMany({
      where: {
        id: { not: video.id },
        status: TranscodeStatus.READY,
        isPublished: true,
      },
      orderBy: [{ views: "desc" }, { createdAt: "desc" }],
      take: 8,
      include: { series: { select: { id: true, title: true } } },
    });

    const { originalPath: _hidden, ...safeVideo } = video;
    const signedStreamUrl =
      req.user && video.status === TranscodeStatus.READY
        ? buildSignedMasterUrl(video.id, req)
        : null;

    res.json({
      video: { ...safeVideo, signedStreamUrl },
      isFavorited,
      watchHistory,
      related,
    });
  } catch (err) {
    console.error("[Videos] detail error:", err);
    res.status(500).json({ error: "Failed to load video" });
  }
});

router.post("/:id/view", async (req, res) => {
  try {
    const video = await prisma.video.update({
      where: { id: String(req.params.id) },
      data: { views: { increment: 1 } },
      select: { id: true, views: true },
    });
    res.json(video);
  } catch {
    res.status(404).json({ error: "Video not found" });
  }
});

export default router;
