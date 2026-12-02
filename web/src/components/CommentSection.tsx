"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MessageSquare,
  ThumbsUp,
  Reply,
  Trash2,
  Send,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import { apiFetch, mediaUrl } from "@/lib/api";
import { useAuth } from "./AuthContext";

interface CommentAuthor {
  id: string;
  username: string;
  avatarColor: string;
  avatarPath?: string | null;
  role: "USER" | "ADMIN";
}

interface CommentReply {
  id: string;
  videoId: string;
  parentId: string | null;
  content: string;
  createdAt: string;
  user: CommentAuthor;
  likesCount: number;
  likedByMe: boolean;
}

interface CommentItem extends CommentReply {
  replies: CommentReply[];
}

function timeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

function AvatarBubble({ user, size = "md" }: { user: CommentAuthor; size?: "sm" | "md" }) {
  const cls = size === "sm" ? "h-7 w-7 text-[11px]" : "h-9 w-9 text-xs";
  if (user.avatarPath) {
    return (
      <img
        src={mediaUrl(user.avatarPath)}
        alt={user.username}
        className={`${cls} shrink-0 rounded-full object-cover ring-1 ring-zinc-700`}
      />
    );
  }
  return (
    <span
      className={`${cls} flex shrink-0 items-center justify-center rounded-full font-bold text-white`}
      style={{ backgroundColor: user.avatarColor || "#d946ef" }}
    >
      {user.username.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function CommentSection({ videoId }: { videoId: string }) {
  const { user } = useAuth();
  const router = useRouter();

  const [comments, setComments] = useState<CommentItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [sort, setSort] = useState<"newest" | "top">("newest");
  const [loading, setLoading] = useState(true);

  const [newContent, setNewContent] = useState("");
  const [posting, setPosting] = useState(false);

  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState("");
  const [postingReply, setPostingReply] = useState(false);

  const loadComments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ comments: CommentItem[]; totalCount: number }>(
        `/api/comments/video/${videoId}?sort=${sort}`
      );
      setComments(res.comments);
      setTotalCount(res.totalCount);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [videoId, sort]);

  useEffect(() => {
    loadComments();
  }, [loadComments, user?.id]);

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      router.push("/login");
      return;
    }
    const text = newContent.trim();
    if (!text) return;
    setPosting(true);
    try {
      const res = await apiFetch<{ comment: CommentItem }>(`/api/comments/video/${videoId}`, {
        method: "POST",
        body: JSON.stringify({ content: text }),
      });
      setComments((prev) => [res.comment, ...prev]);
      setTotalCount((n) => n + 1);
      setNewContent("");
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setPosting(false);
    }
  };

  const handlePostReply = async (parentId: string) => {
    if (!user) {
      router.push("/login");
      return;
    }
    const text = replyContent.trim();
    if (!text) return;
    setPostingReply(true);
    try {
      const res = await apiFetch<{ comment: CommentReply }>(`/api/comments/video/${videoId}`, {
        method: "POST",
        body: JSON.stringify({ content: text, parentId }),
      });
      setComments((prev) =>
        prev.map((c) =>
          c.id === parentId ? { ...c, replies: [...c.replies, res.comment] } : c
        )
      );
      setTotalCount((n) => n + 1);
      setReplyContent("");
      setReplyingTo(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to post reply");
    } finally {
      setPostingReply(false);
    }
  };

  const handleToggleLike = async (commentId: string, parentId: string | null) => {
    if (!user) {
      router.push("/login");
      return;
    }
    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(
        `/api/comments/${commentId}/like`,
        { method: "POST" }
      );
      if (!parentId) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === commentId ? { ...c, likedByMe: res.liked, likesCount: res.likesCount } : c
          )
        );
      } else {
        setComments((prev) =>
          prev.map((c) =>
            c.id === parentId
              ? {
                  ...c,
                  replies: c.replies.map((r) =>
                    r.id === commentId
                      ? { ...r, likedByMe: res.liked, likesCount: res.likesCount }
                      : r
                  ),
                }
              : c
          )
        );
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDelete = async (commentId: string, parentId: string | null) => {
    if (!confirm("Delete this comment?")) return;
    try {
      await apiFetch(`/api/comments/${commentId}`, { method: "DELETE" });
      if (!parentId) {
        const target = comments.find((c) => c.id === commentId);
        const removedCount = 1 + (target?.replies.length || 0);
        setComments((prev) => prev.filter((c) => c.id !== commentId));
        setTotalCount((n) => Math.max(0, n - removedCount));
      } else {
        setComments((prev) =>
          prev.map((c) =>
            c.id === parentId
              ? { ...c, replies: c.replies.filter((r) => r.id !== commentId) }
              : c
          )
        );
        setTotalCount((n) => Math.max(0, n - 1));
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete comment");
    }
  };

  return (
    <section className="space-y-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-4 sm:p-6">
      {/* Header & Sort */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-white">
          <MessageSquare className="h-4 w-4 text-fuchsia-400" />
          Comments ({totalCount})
        </h2>

        <div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-xs">
          <button
            type="button"
            onClick={() => setSort("newest")}
            className={`rounded-lg px-3 py-1 font-semibold transition ${
              sort === "newest" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            Newest
          </button>
          <button
            type="button"
            onClick={() => setSort("top")}
            className={`rounded-lg px-3 py-1 font-semibold transition ${
              sort === "top" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            Top
          </button>
        </div>
      </div>

      {/* Add Comment Box */}
      {user ? (
        <form onSubmit={handlePostComment} className="flex items-start gap-3">
          <AvatarBubble user={user} />
          <div className="flex-1 space-y-2">
            <textarea
              rows={2}
              maxLength={1000}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Add a comment..."
              className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-fuchsia-500"
            />
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-500">{newContent.length}/1000</span>
              <button
                type="submit"
                disabled={posting || !newContent.trim()}
                className="inline-flex items-center gap-1.5 rounded-full bg-fuchsia-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-fuchsia-500 disabled:opacity-50"
              >
                {posting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Comment
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 px-4 py-3 text-xs text-zinc-400">
          <span>Sign in to join the conversation and post a comment.</span>
          <Link
            href="/login"
            className="rounded-full bg-fuchsia-600 px-4 py-1.5 font-bold text-white hover:bg-fuchsia-500"
          >
            Sign In
          </Link>
        </div>
      )}

      {/* Comments Feed */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-zinc-900" />
          ))}
        </div>
      ) : comments.length === 0 ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          No comments yet. Be the first to share your thoughts!
        </p>
      ) : (
        <div className="space-y-5">
          {comments.map((c) => {
            const canDelete = user && (user.id === c.user.id || user.role === "ADMIN");
            return (
              <div key={c.id} className="space-y-3">
                <div className="flex items-start gap-3">
                  <AvatarBubble user={c.user} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-white">{c.user.username}</span>
                      {c.user.role === "ADMIN" && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-fuchsia-600/20 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-300">
                          <ShieldCheck className="h-3 w-3" />
                          Admin
                        </span>
                      )}
                      <span className="text-[11px] text-zinc-500">{timeAgo(c.createdAt)}</span>
                    </div>

                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-200">
                      {c.content}
                    </p>

                    <div className="mt-2 flex items-center gap-4 text-xs text-zinc-400">
                      <button
                        type="button"
                        onClick={() => handleToggleLike(c.id, null)}
                        className={`inline-flex items-center gap-1 transition ${
                          c.likedByMe
                            ? "font-semibold text-fuchsia-400"
                            : "hover:text-white"
                        }`}
                      >
                        <ThumbsUp className={`h-3.5 w-3.5 ${c.likedByMe ? "fill-current" : ""}`} />
                        {c.likesCount > 0 && <span>{c.likesCount}</span>}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (!user) {
                            router.push("/login");
                            return;
                          }
                          setReplyingTo(replyingTo === c.id ? null : c.id);
                          setReplyContent("");
                        }}
                        className="inline-flex items-center gap-1 transition hover:text-white"
                      >
                        <Reply className="h-3.5 w-3.5" />
                        Reply
                      </button>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(c.id, null)}
                          className="inline-flex items-center gap-1 transition hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      )}
                    </div>

                    {/* Inline Reply Composer */}
                    {replyingTo === c.id && (
                      <div className="mt-3 flex gap-2">
                        <input
                          type="text"
                          autoFocus
                          maxLength={1000}
                          value={replyContent}
                          onChange={(e) => setReplyContent(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              handlePostReply(c.id);
                            }
                          }}
                          placeholder={`Reply to ${c.user.username}...`}
                          className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-fuchsia-500"
                        />
                        <button
                          type="button"
                          disabled={postingReply || !replyContent.trim()}
                          onClick={() => handlePostReply(c.id)}
                          className="rounded-xl bg-fuchsia-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-fuchsia-500 disabled:opacity-50"
                        >
                          Reply
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Nested Replies */}
                {c.replies.length > 0 && (
                  <div className="ml-8 space-y-3 border-l border-zinc-800 pl-4 sm:ml-12">
                    {c.replies.map((r) => {
                      const canDeleteReply =
                        user && (user.id === r.user.id || user.role === "ADMIN");
                      return (
                        <div key={r.id} className="flex items-start gap-2.5">
                          <AvatarBubble user={r.user} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-white">
                                {r.user.username}
                              </span>
                              {r.user.role === "ADMIN" && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-fuchsia-600/20 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-300">
                                  <ShieldCheck className="h-3 w-3" />
                                  Admin
                                </span>
                              )}
                              <span className="text-[11px] text-zinc-500">
                                {timeAgo(r.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1 whitespace-pre-wrap break-words text-xs text-zinc-300 sm:text-sm">
                              {r.content}
                            </p>
                            <div className="mt-1.5 flex items-center gap-4 text-xs text-zinc-400">
                              <button
                                type="button"
                                onClick={() => handleToggleLike(r.id, c.id)}
                                className={`inline-flex items-center gap-1 transition ${
                                  r.likedByMe
                                    ? "font-semibold text-fuchsia-400"
                                    : "hover:text-white"
                                }`}
                              >
                                <ThumbsUp
                                  className={`h-3 w-3 ${r.likedByMe ? "fill-current" : ""}`}
                                />
                                {r.likesCount > 0 && <span>{r.likesCount}</span>}
                              </button>
                              {canDeleteReply && (
                                <button
                                  type="button"
                                  onClick={() => handleDelete(r.id, c.id)}
                                  className="inline-flex items-center gap-1 transition hover:text-red-400"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
