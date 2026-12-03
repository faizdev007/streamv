"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Heart,
  Share2,
  Users,
  CheckCircle2,
  Eye,
  Copy,
  Check,
  Tv,
  Play,
} from "lucide-react";
import { apiFetch, formatDuration, mediaUrl, Video } from "@/lib/api";
import { HlsPlayer, HlsPlayerHandle } from "@/components/HlsPlayer";
import { VideoCard } from "@/components/VideoCard";
import { CommentSection } from "@/components/CommentSection";
import { useAuth } from "@/components/AuthContext";

interface VideoDetailResponse {
  video: Video;
  isFavorited: boolean;
  watchHistory: { progressSec: number; durationSec: number; completed: boolean } | null;
  related: Video[];
}

export default function WatchPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const playerRef = useRef<HlsPlayerHandle>(null);
  const lastSavedRef = useRef<number>(0);

  const [data, setData] = useState<VideoDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isFavorited, setIsFavorited] = useState(false);
  const [isWatched, setIsWatched] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [creatingParty, setCreatingParty] = useState(false);

  const videoId = params.id;
  const startParam = Number(searchParams.get("t")) || 0;

  // Require signed-in account to watch videos — redirect guests to /login
  useEffect(() => {
    if (!authLoading && !user && videoId) {
      const nextUrl = `/watch/${videoId}${startParam > 0 ? `?t=${startParam}` : ""}`;
      router.replace(`/login?next=${encodeURIComponent(nextUrl)}`);
    }
  }, [authLoading, user, videoId, startParam, router]);

  useEffect(() => {
    if (!videoId || authLoading || !user) return;
    setLoading(true);
    apiFetch<VideoDetailResponse>(`/api/videos/${videoId}`)
      .then((res) => {
        setData(res);
        setIsFavorited(res.isFavorited);
        setIsWatched(Boolean(res.watchHistory?.completed));
        apiFetch(`/api/videos/${videoId}/view`, { method: "POST" }).catch(() => {});
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load video"))
      .finally(() => setLoading(false));
  }, [videoId, user, authLoading]);

  const saveProgress = useCallback(
    (currentTime: number, duration: number, force = false, explicitCompleted?: boolean) => {
      if (!user || !videoId || duration <= 0) return;
      const now = Date.now();
      if (!force && now - lastSavedRef.current < 8000) return;
      lastSavedRef.current = now;

      apiFetch<{ watchHistory: { completed: boolean } }>(`/api/library/history/${videoId}`, {
        method: "POST",
        body: JSON.stringify({
          progressSec: currentTime,
          durationSec: duration,
          ...(explicitCompleted !== undefined ? { completed: explicitCompleted } : {}),
        }),
      })
        .then((res) => {
          if (res.watchHistory?.completed) setIsWatched(true);
        })
        .catch(() => {});
    },
    [user, videoId]
  );

  const toggleFavorite = async () => {
    if (!user) {
      router.push("/login");
      return;
    }
    try {
      const res = await apiFetch<{ isFavorited: boolean }>(`/api/library/favorites/${videoId}`, {
        method: "POST",
      });
      setIsFavorited(res.isFavorited);
    } catch (err) {
      console.error(err);
    }
  };

  const toggleWatched = async () => {
    if (!user) {
      router.push("/login");
      return;
    }
    const next = !isWatched;
    setIsWatched(next);
    const dur = data?.video.durationSec || 0;
    await apiFetch(`/api/library/history/${videoId}`, {
      method: "POST",
      body: JSON.stringify({
        progressSec: next ? dur : 0,
        durationSec: dur,
        completed: next,
      }),
    }).catch(() => {});
  };

  const startWatchParty = async () => {
    if (!user) {
      router.push("/login");
      return;
    }
    setCreatingParty(true);
    try {
      const res = await apiFetch<{ party: { code: string } }>("/api/parties", {
        method: "POST",
        body: JSON.stringify({
          videoId,
          name: `${user.username} watching ${data?.video.title || "Video"}`,
          allowGuestsControl: false,
        }),
      });
      router.push(`/party/${res.party.code}`);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not create watch party");
    } finally {
      setCreatingParty(false);
    }
  };

  const copyShareLink = (withTimestamp: boolean) => {
    const base = `${window.location.origin}/watch/${videoId}`;
    const t = Math.floor(playerRef.current?.getCurrentTime() || 0);
    const url = withTimestamp && t > 0 ? `${base}?t=${t}` : base;
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return <div className="aspect-video w-full animate-pulse rounded-2xl bg-zinc-900" />;
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-10 text-center text-sm text-zinc-400">
        {error || "Video not found"}
      </div>
    );
  }

  const { video, related } = data;
  const initialTime =
    startParam > 0
      ? startParam
      : data.watchHistory && !data.watchHistory.completed
        ? data.watchHistory.progressSec
        : 0;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
      {/* Main Player + Info */}
      <div className="space-y-5 lg:col-span-2">
        {video.status === "READY" && (video.signedStreamUrl || video.hlsMasterPath) ? (
          <HlsPlayer
            ref={playerRef}
            src={mediaUrl(video.signedStreamUrl || video.hlsMasterPath)}
            poster={mediaUrl(video.thumbnailPath)}
            initialTime={initialTime}
            watermarkText={user?.username}
            onProgress={(ct, dur) => saveProgress(ct, dur, false)}
            onEnded={() => saveProgress(video.durationSec, video.durationSec, true, true)}
          />
        ) : (
          <div className="flex aspect-video items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-center">
            <div>
              <p className="text-lg font-bold text-white">Video is {video.status}</p>
              <p className="mt-1 text-xs text-zinc-400">
                Adaptive bitrate transcoding progress: {video.transcodeProgress}%
              </p>
            </div>
          </div>
        )}

        {/* Title & Actions */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              {video.series && (
                <p className="text-xs font-bold uppercase tracking-wider text-fuchsia-400">
                  {video.series.title}
                  {video.seasonNumber ? ` • Season ${video.seasonNumber}` : ""}
                  {video.episodeNumber ? ` Episode ${video.episodeNumber}` : ""}
                </p>
              )}
              <h1 className="mt-0.5 text-2xl font-extrabold text-white">{video.title}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                <span className="flex items-center gap-1">
                  <Eye className="h-3.5 w-3.5" />
                  {video.views} views
                </span>
                <span>{formatDuration(video.durationSec)}</span>
                {video.releaseYear && <span>{video.releaseYear}</span>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={toggleFavorite}
                className={`flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition ${
                  isFavorited
                    ? "border-fuchsia-500 bg-fuchsia-600/20 text-fuchsia-300"
                    : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500"
                }`}
              >
                <Heart className={`h-4 w-4 ${isFavorited ? "fill-current text-fuchsia-400" : ""}`} />
                {isFavorited ? "Favorited" : "Favorite"}
              </button>

              <button
                onClick={toggleWatched}
                className={`flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition ${
                  isWatched
                    ? "border-emerald-500 bg-emerald-600/20 text-emerald-300"
                    : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500"
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {isWatched ? "Watched" : "Mark Watched"}
              </button>

              <button
                onClick={() => setShowShare((s) => !s)}
                className="flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:border-zinc-500"
              >
                <Share2 className="h-4 w-4" />
                Share
              </button>

              <button
                onClick={startWatchParty}
                disabled={creatingParty || video.status !== "READY"}
                className="flex items-center gap-1.5 rounded-full bg-fuchsia-600 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-fuchsia-600/20 transition hover:bg-fuchsia-500 disabled:opacity-50"
              >
                <Users className="h-4 w-4" />
                {creatingParty ? "Creating..." : "Watch Together"}
              </button>
            </div>
          </div>

          {showShare && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/80 p-3.5 text-xs">
              <span className="text-zinc-300">Share this video with friends:</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => copyShareLink(false)}
                  className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 font-semibold text-white hover:bg-zinc-700"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy Link
                </button>
                <button
                  onClick={() => copyShareLink(true)}
                  className="flex items-center gap-1.5 rounded-lg bg-fuchsia-600/20 px-3 py-1.5 font-semibold text-fuchsia-300 hover:bg-fuchsia-600/30"
                >
                  Copy at Current Time
                </button>
              </div>
            </div>
          )}

          {/* Description & Genres */}
          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
            <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-300">
              {video.description || "No description provided."}
            </p>
            {video.genres.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {video.genres.map((g) => (
                  <Link
                    key={g}
                    href={`/search?genre=${encodeURIComponent(g)}`}
                    className="rounded-full bg-zinc-800 px-3 py-1 text-xs font-medium text-zinc-300 hover:bg-fuchsia-600/20 hover:text-fuchsia-300"
                  >
                    {g}
                  </Link>
                ))}
              </div>
            )}
          </div>
          {/* Comments Section */}
          <CommentSection videoId={video.id} />
        </div>
      </div>

      {/* Right Sidebar: Series Episodes + Up Next */}
      <aside className="space-y-6">
        {video.series?.episodes && video.series.episodes.length > 0 && (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
              <Tv className="h-4 w-4 text-fuchsia-400" />
              {video.series.title} Episodes
            </h2>
            <div className="space-y-2">
              {video.series.episodes.map((ep) => {
                const active = ep.id === video.id;
                return (
                  <Link
                    key={ep.id}
                    href={`/watch/${ep.id}`}
                    className={`flex items-center gap-3 rounded-xl p-2 transition ${
                      active
                        ? "bg-fuchsia-600/20 ring-1 ring-fuchsia-500/50"
                        : "hover:bg-zinc-800/70"
                    }`}
                  >
                    <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-950">
                      {ep.thumbnailPath ? (
                        <img
                          src={mediaUrl(ep.thumbnailPath)}
                          alt={ep.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <Play className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-fuchsia-400">
                        S{ep.seasonNumber || 1} E{ep.episodeNumber || 1}
                      </p>
                      <p className="truncate text-xs font-semibold text-zinc-100">{ep.title}</p>
                      <p className="text-[11px] text-zinc-500">{formatDuration(ep.durationSec)}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <h2 className="mb-3 text-sm font-bold text-white">Up Next</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
            {related.map((v) => (
              <VideoCard key={v.id} video={v} />
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
