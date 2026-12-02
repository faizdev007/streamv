"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Play, Users, Sparkles, Film, Clapperboard, Tv, Upload } from "lucide-react";
import { apiFetch, mediaUrl, Video, WatchHistoryItem } from "@/lib/api";
import { VideoCard } from "@/components/VideoCard";
import { useAuth } from "@/components/AuthContext";

interface FeaturedResponse {
  hero: Video | null;
  trending: Video[];
  movies: Video[];
  shortClips: Video[];
  episodes: Video[];
  series: { id: string; title: string; description: string; episodes: Video[] }[];
  continueWatching: WatchHistoryItem[];
  genres: string[];
}

export default function HomePage() {
  const { user } = useAuth();
  const [data, setData] = useState<FeaturedResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<FeaturedResponse>("/api/videos/featured")
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [user]);

  if (loading) {
    return (
      <div className="space-y-8">
        <div className="h-[360px] animate-pulse rounded-3xl bg-zinc-900" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="aspect-video animate-pulse rounded-xl bg-zinc-900" />
          ))}
        </div>
      </div>
    );
  }

  const hero = data?.hero;

  return (
    <div className="space-y-10">
      {/* Hero Banner */}
      {hero ? (
        <section className="relative overflow-hidden rounded-3xl border border-zinc-800/80 bg-zinc-900">
          <div className="absolute inset-0">
            {hero.thumbnailPath && (
              <img
                src={mediaUrl(hero.thumbnailPath)}
                alt={hero.title}
                className="h-full w-full object-cover opacity-40 blur-[2px] scale-105"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/85 to-zinc-950/30" />
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-transparent to-transparent" />
          </div>

          <div className="relative z-10 flex flex-col justify-end px-6 py-12 sm:px-10 sm:py-16 md:max-w-2xl">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-600/20 px-3 py-1 text-xs font-semibold text-fuchsia-300 ring-1 ring-fuchsia-500/40">
                <Sparkles className="h-3 w-3" />
                Featured Animation
              </span>
              {hero.availableQualities.length > 0 && (
                <span className="rounded-full bg-zinc-800/90 px-2.5 py-1 text-xs font-medium text-zinc-200">
                  Adaptive HLS: {hero.availableQualities.join(" / ")}
                </span>
              )}
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
              {hero.title}
            </h1>
            {hero.description && (
              <p className="mt-3 line-clamp-3 text-sm text-zinc-300 sm:text-base">
                {hero.description}
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href={`/watch/${hero.id}`}
                className="inline-flex items-center gap-2 rounded-full bg-fuchsia-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-fuchsia-600/30 transition hover:bg-fuchsia-500"
              >
                <Play className="h-4 w-4 fill-current" />
                Watch Now
              </Link>
              <Link
                href={`/watch/${hero.id}?party=1`}
                className="inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900/80 px-5 py-3 text-sm font-semibold text-zinc-100 backdrop-blur-sm transition hover:border-fuchsia-500/60 hover:bg-zinc-800"
              >
                <Users className="h-4 w-4 text-fuchsia-400" />
                Watch With Friends
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-fuchsia-600/20 text-fuchsia-400">
            <Film className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold text-white">Welcome to StreamV</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">
            Your self-hosted adaptive-bitrate animation streaming platform is ready. Upload your first
            animation movie or short clip from the Admin Dashboard!
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href={user?.role === "ADMIN" ? "/admin" : "/login"}
              className="inline-flex items-center gap-2 rounded-full bg-fuchsia-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-fuchsia-500"
            >
              <Upload className="h-4 w-4" />
              {user?.role === "ADMIN" ? "Open Admin Dashboard" : "Sign In as Admin"}
            </Link>
          </div>
        </section>
      )}

      {/* Genre quick pills */}
      {data && data.genres.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/search"
            className="rounded-full border border-zinc-800 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-fuchsia-500/60 hover:text-white"
          >
            All Genres
          </Link>
          {data.genres.map((g) => (
            <Link
              key={g}
              href={`/search?genre=${encodeURIComponent(g)}`}
              className="rounded-full border border-zinc-800 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-fuchsia-500/60 hover:text-white"
            >
              {g}
            </Link>
          ))}
        </div>
      )}

      {/* Continue Watching */}
      {data && data.continueWatching.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-bold text-white">Continue Watching</h2>
            <Link href="/library" className="text-xs font-semibold text-fuchsia-400 hover:underline">
              View All
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {data.continueWatching.map((item) => (
              <VideoCard
                key={item.id}
                video={item.video}
                progressSec={item.progressSec}
                completed={item.completed}
              />
            ))}
          </div>
        </section>
      )}

      {/* Animation Movies */}
      {data && data.movies.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-xl font-bold text-white">
              <Film className="h-5 w-5 text-fuchsia-400" />
              Animation Movies
            </h2>
            <Link
              href="/search?type=MOVIE"
              className="text-xs font-semibold text-fuchsia-400 hover:underline"
            >
              See All Movies
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {data.movies.map((v) => (
              <VideoCard key={v.id} video={v} />
            ))}
          </div>
        </section>
      )}

      {/* Short Clips */}
      {data && data.shortClips.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-xl font-bold text-white">
              <Clapperboard className="h-5 w-5 text-cyan-400" />
              Short Animation Clips
            </h2>
            <Link
              href="/search?type=SHORT_CLIP"
              className="text-xs font-semibold text-fuchsia-400 hover:underline"
            >
              See All Clips
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {data.shortClips.map((v) => (
              <VideoCard key={v.id} video={v} />
            ))}
          </div>
        </section>
      )}

      {/* Series & Episodes */}
      {data && data.episodes.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-xl font-bold text-white">
              <Tv className="h-5 w-5 text-violet-400" />
              Latest Series Episodes
            </h2>
            <Link
              href="/search?type=EPISODE"
              className="text-xs font-semibold text-fuchsia-400 hover:underline"
            >
              Browse Episodes
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {data.episodes.map((v) => (
              <VideoCard key={v.id} video={v} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
