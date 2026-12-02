"use client";

import React from "react";
import Link from "next/link";
import { Play, Eye, CheckCircle2 } from "lucide-react";
import { formatDuration, mediaUrl, Video } from "@/lib/api";

interface VideoCardProps {
  video: Video;
  progressSec?: number;
  completed?: boolean;
}

export function VideoCard({ video, progressSec, completed }: VideoCardProps) {
  const pct =
    progressSec && video.durationSec > 0
      ? Math.min(100, Math.round((progressSec / video.durationSec) * 100))
      : 0;

  const topQuality =
    video.availableQualities && video.availableQualities.length > 0
      ? video.availableQualities[video.availableQualities.length - 1]
      : null;

  const badgeLabel =
    video.type === "SHORT_CLIP"
      ? "SHORT CLIP"
      : video.type === "EPISODE"
        ? `S${video.seasonNumber || 1} E${video.episodeNumber || 1}`
        : "MOVIE";

  return (
    <Link
      href={`/watch/${video.id}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/60 transition-all duration-200 hover:-translate-y-1 hover:border-fuchsia-500/50 hover:shadow-xl hover:shadow-fuchsia-500/10"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
        {video.thumbnailPath ? (
          <img
            src={mediaUrl(video.thumbnailPath)}
            alt={video.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-900 to-zinc-800 text-zinc-500">
            <Play className="h-10 w-10 opacity-40" />
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20 opacity-80 transition-opacity group-hover:opacity-100" />

        <div className="absolute left-2 top-2 flex items-center gap-1.5">
          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-fuchsia-300 backdrop-blur-sm">
            {badgeLabel}
          </span>
          {topQuality && (
            <span className="rounded bg-fuchsia-600/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {topQuality}
            </span>
          )}
        </div>

        {completed && (
          <span
            title="Watched"
            className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-emerald-500/90 px-2 py-0.5 text-[10px] font-bold text-white"
          >
            <CheckCircle2 className="h-3 w-3" />
            Watched
          </span>
        )}

        <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-fuchsia-600/90 text-white shadow-lg shadow-fuchsia-600/40">
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </div>
        </div>

        <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-xs font-medium text-zinc-100">
          {formatDuration(video.durationSec)}
        </span>

        {pct > 0 && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-zinc-700/80">
            <div className="h-full bg-fuchsia-500" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-3">
        {video.series?.title && (
          <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-fuchsia-400">
            {video.series.title}
          </p>
        )}
        <h3 className="line-clamp-1 text-sm font-semibold text-zinc-100 group-hover:text-fuchsia-300">
          {video.title}
        </h3>
        <div className="mt-1.5 flex items-center justify-between text-xs text-zinc-400">
          <span className="truncate">
            {video.genres?.slice(0, 2).join(" • ") || "Animation"}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <Eye className="h-3 w-3" />
            {video.views}
          </span>
        </div>
      </div>
    </Link>
  );
}
