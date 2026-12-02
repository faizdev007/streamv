"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Heart, Clock, CheckCircle2 } from "lucide-react";
import { apiFetch, Video, WatchHistoryItem } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { VideoCard } from "@/components/VideoCard";

export default function LibraryPage() {
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<"favorites" | "continue" | "watched">("favorites");
  const [favorites, setFavorites] = useState<{ id: string; video: Video }[]>([]);
  const [continueWatching, setContinueWatching] = useState<WatchHistoryItem[]>([]);
  const [watched, setWatched] = useState<WatchHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all([
      apiFetch<{ favorites: { id: string; video: Video }[] }>("/api/library/favorites"),
      apiFetch<{ continueWatching: WatchHistoryItem[]; watched: WatchHistoryItem[] }>(
        "/api/library/history"
      ),
    ])
      .then(([favRes, histRes]) => {
        setFavorites(favRes.favorites);
        setContinueWatching(histRes.continueWatching);
        setWatched(histRes.watched);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [user]);

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center">
        <h1 className="text-xl font-bold text-white">Your Personal Library</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Sign in to access your saved Favorites, Continue Watching list, and Watched history.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-block rounded-full bg-fuchsia-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-fuchsia-500"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-white">My Library</h1>

        <div className="flex gap-2 rounded-xl border border-zinc-800 bg-zinc-900 p-1">
          <button
            onClick={() => setTab("favorites")}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === "favorites" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            <Heart className="h-3.5 w-3.5" />
            Favorites ({favorites.length})
          </button>
          <button
            onClick={() => setTab("continue")}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === "continue" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Continue ({continueWatching.length})
          </button>
          <button
            onClick={() => setTab("watched")}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === "watched" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Watched ({watched.length})
          </button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="aspect-video animate-pulse rounded-xl bg-zinc-900" />
          ))}
        </div>
      ) : tab === "favorites" ? (
        favorites.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 py-16 text-center text-sm text-zinc-400">
            No favorites saved yet. Click the heart button on any movie or clip!
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {favorites.map((f) => (
              <VideoCard key={f.id} video={f.video} />
            ))}
          </div>
        )
      ) : tab === "continue" ? (
        continueWatching.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 py-16 text-center text-sm text-zinc-400">
            Nothing in progress right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {continueWatching.map((item) => (
              <VideoCard key={item.id} video={item.video} progressSec={item.progressSec} />
            ))}
          </div>
        )
      ) : watched.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 py-16 text-center text-sm text-zinc-400">
          No completed videos yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {watched.map((item) => (
            <VideoCard
              key={item.id}
              video={item.video}
              progressSec={item.progressSec}
              completed={true}
            />
          ))}
        </div>
      )}
    </div>
  );
}
