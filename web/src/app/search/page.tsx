"use client";

import React, { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Search, SlidersHorizontal } from "lucide-react";
import { apiFetch, Video } from "@/lib/api";
import { VideoCard } from "@/components/VideoCard";

function SearchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const [q, setQ] = useState(searchParams.get("q") || "");
  const [type, setType] = useState(searchParams.get("type") || "");
  const [genre, setGenre] = useState(searchParams.get("genre") || "");
  const [sort, setSort] = useState(searchParams.get("sort") || "latest");
  const [videos, setVideos] = useState<Video[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setQ(searchParams.get("q") || "");
    setType(searchParams.get("type") || "");
    setGenre(searchParams.get("genre") || "");
    setSort(searchParams.get("sort") || "latest");
  }, [searchParams]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (type) params.set("type", type);
    if (genre) params.set("genre", genre);
    if (sort) params.set("sort", sort);

    setLoading(true);
    apiFetch<{ videos: Video[]; total: number }>(`/api/videos?${params.toString()}`)
      .then((res) => {
        setVideos(res.videos);
        setTotal(res.total);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [q, type, genre, sort]);

  const applyFilter = (next: { q?: string; type?: string; genre?: string; sort?: string }) => {
    const params = new URLSearchParams();
    const nq = next.q !== undefined ? next.q : q;
    const nt = next.type !== undefined ? next.type : type;
    const ng = next.genre !== undefined ? next.genre : genre;
    const ns = next.sort !== undefined ? next.sort : sort;
    if (nq.trim()) params.set("q", nq.trim());
    if (nt) params.set("type", nt);
    if (ng) params.set("genre", ng);
    if (ns && ns !== "latest") params.set("sort", ns);
    router.replace(`/search?${params.toString()}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              applyFilter({ q: e.target.value });
            }}
            placeholder="Search by title, series, description, tag..."
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 pl-10 pr-4 text-sm text-white placeholder-zinc-500 outline-none focus:border-fuchsia-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-zinc-400" />
          <select
            value={type}
            onChange={(e) => applyFilter({ type: e.target.value })}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 outline-none focus:border-fuchsia-500"
          >
            <option value="">All Types</option>
            <option value="MOVIE">Movies</option>
            <option value="SHORT_CLIP">Short Clips</option>
            <option value="EPISODE">Series Episodes</option>
          </select>

          <select
            value={sort}
            onChange={(e) => applyFilter({ sort: e.target.value })}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 outline-none focus:border-fuchsia-500"
          >
            <option value="latest">Newest First</option>
            <option value="views">Most Viewed</option>
            <option value="oldest">Oldest First</option>
          </select>

          {(q || type || genre) && (
            <button
              onClick={() => router.replace("/search")}
              className="rounded-xl border border-zinc-800 px-3 py-2 text-xs text-zinc-400 hover:text-white"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-white">
          {genre ? `Genre: ${genre}` : q ? `Results for "${q}"` : "Browse Library"}
        </h1>
        <span className="text-xs text-zinc-400">{total} videos</span>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="aspect-video animate-pulse rounded-xl bg-zinc-900" />
          ))}
        </div>
      ) : videos.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 py-16 text-center text-sm text-zinc-400">
          No matching animation videos found.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {videos.map((v) => (
            <VideoCard key={v.id} video={v} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-zinc-400">Loading...</div>}>
      <SearchContent />
    </Suspense>
  );
}
