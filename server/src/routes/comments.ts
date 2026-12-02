import { Router } from "express";
import { Role } from "@prisma/client";
import { prisma } from "../prisma";
import { optionalAuth, requireAuth } from "../middleware/auth";

const router = Router();

const authorSelect = {
  id: true,
  username: true,
  avatarColor: true,
  avatarPath: true,
  role: true,
};

// List comments (with nested replies and like counts) for a video
router.get("/video/:videoId", optionalAuth, async (req, res) => {
  try {
    const videoId = String(req.params.videoId);
    const sort = req.query.sort === "top" ? "top" : "newest";
    const userId = req.user?.id || null;

    const [comments, totalCount] = await Promise.all([
      prisma.comment.findMany({
        where: { videoId, parentId: null },
        orderBy:
          sort === "top"
            ? [{ likes: { _count: "desc" } }, { createdAt: "desc" }]
            : { createdAt: "desc" },
        include: {
          user: { select: authorSelect },
          _count: { select: { likes: true } },
          likes: userId ? { where: { userId }, select: { id: true } } : false,
          replies: {
            orderBy: { createdAt: "asc" },
            include: {
              user: { select: authorSelect },
              _count: { select: { likes: true } },
              likes: userId ? { where: { userId }, select: { id: true } } : false,
            },
          },
        },
      }),
      prisma.comment.count({ where: { videoId } }),
    ]);

    const formatted = comments.map((c) => ({
      id: c.id,
      videoId: c.videoId,
      parentId: c.parentId,
      content: c.content,
      createdAt: c.createdAt,
      user: c.user,
      likesCount: c._count.likes,
      likedByMe: Array.isArray(c.likes) && c.likes.length > 0,
      replies: c.replies.map((r) => ({
        id: r.id,
        videoId: r.videoId,
        parentId: r.parentId,
        content: r.content,
        createdAt: r.createdAt,
        user: r.user,
        likesCount: r._count.likes,
        likedByMe: Array.isArray(r.likes) && r.likes.length > 0,
      })),
    }));

    res.json({ comments: formatted, totalCount });
  } catch (err) {
    console.error("[Comments] list error:", err);
    res.status(500).json({ error: "Failed to load comments" });
  }
});

// Post a comment or reply
router.post("/video/:videoId", requireAuth, async (req, res) => {
  try {
    const videoId = String(req.params.videoId);
    const content = String(req.body.content || "").trim();
    const parentId = req.body.parentId ? String(req.body.parentId).trim() : null;

    if (!content) {
      res.status(400).json({ error: "Comment cannot be empty" });
      return;
    }
    if (content.length > 1000) {
      res.status(400).json({ error: "Comment must be under 1000 characters" });
      return;
    }

    const videoExists = await prisma.video.findUnique({
      where: { id: videoId },
      select: { id: true },
    });
    if (!videoExists) {
      res.status(404).json({ error: "Video not found" });
      return;
    }

    if (parentId) {
      const parent = await prisma.comment.findUnique({
        where: { id: parentId },
        select: { id: true, videoId: true, parentId: true },
      });
      if (!parent || parent.videoId !== videoId) {
        res.status(404).json({ error: "Parent comment not found" });
        return;
      }
      // Keep threads 1 level deep (replying to a reply attaches to top-level parent)
      const rootParentId = parent.parentId || parent.id;
      const reply = await prisma.comment.create({
        data: {
          videoId,
          userId: req.user!.id,
          parentId: rootParentId,
          content,
        },
        include: { user: { select: authorSelect } },
      });

      res.status(201).json({
        comment: {
          id: reply.id,
          videoId: reply.videoId,
          parentId: reply.parentId,
          content: reply.content,
          createdAt: reply.createdAt,
          user: reply.user,
          likesCount: 0,
          likedByMe: false,
        },
      });
      return;
    }

    const created = await prisma.comment.create({
      data: {
        videoId,
        userId: req.user!.id,
        content,
      },
      include: { user: { select: authorSelect } },
    });

    res.status(201).json({
      comment: {
        id: created.id,
        videoId: created.videoId,
        parentId: null,
        content: created.content,
        createdAt: created.createdAt,
        user: created.user,
        likesCount: 0,
        likedByMe: false,
        replies: [],
      },
    });
  } catch (err) {
    console.error("[Comments] create error:", err);
    res.status(500).json({ error: "Failed to post comment" });
  }
});

// Toggle like on a comment or reply
router.post("/:commentId/like", requireAuth, async (req, res) => {
  try {
    const commentId = String(req.params.commentId);
    const userId = req.user!.id;

    const existing = await prisma.commentLike.findUnique({
      where: { commentId_userId: { commentId, userId } },
    });

    if (existing) {
      await prisma.commentLike.delete({ where: { id: existing.id } });
    } else {
      await prisma.commentLike.create({ data: { commentId, userId } });
    }

    const likesCount = await prisma.commentLike.count({ where: { commentId } });
    res.json({ liked: !existing, likesCount });
  } catch (err) {
    console.error("[Comments] like error:", err);
    res.status(404).json({ error: "Comment not found" });
  }
});

// Delete a comment (author or Admin)
router.delete("/:commentId", requireAuth, async (req, res) => {
  try {
    const commentId = String(req.params.commentId);
    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: { id: true, userId: true },
    });
    if (!comment) {
      res.status(404).json({ error: "Comment not found" });
      return;
    }

    if (comment.userId !== req.user!.id && req.user!.role !== Role.ADMIN) {
      res.status(403).json({ error: "You can only delete your own comments" });
      return;
    }

    await prisma.comment.delete({ where: { id: comment.id } });
    res.json({ ok: true });
  } catch (err) {
    console.error("[Comments] delete error:", err);
    res.status(500).json({ error: "Failed to delete comment" });
  }
});

export default router;
