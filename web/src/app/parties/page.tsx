"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Users, ArrowRight, Play } from "lucide-react";
import { apiFetch, mediaUrl } from "@/lib/api";

interface PartyItem {
  id: string;
  code: string;
  name: string;
  activeCount: number;
  host: { username: string; avatarColor: string };
  video: { id: string; title: string; thumbnailPath: string | null; type: string };
}

export default function PartiesLobbyPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [parties, setParties] = useState<PartyItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ parties: PartyItem[] }>("/api/parties")
      .then((res) => setParties(res.parties))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.trim().toUpperCase();
    if (clean) router.push(`/party/${clean}`);
  };

  return (
    <div className="space-y-8">
      <div className="rounded-3xl border border-zinc-800 bg-gradient-to-br from-fuchsia-950/40 via-zinc-900 to-zinc-950 p-8">
        <div className="max-w-xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-fuchsia-600/20 px-3 py-1 text-xs font-semibold text-fuchsia-300">
            <Users className="h-3.5 w-3.5" />
            Group Watch Party
          </div>
          <h1 className="text-3xl font-extrabold text-white">Watch Movies &amp; Series Together</h1>
          <p className="mt-2 text-sm text-zinc-300">
            Open any movie, short clip, or series episode and click{" "}
            <strong className="text-white">Watch Together</strong> to start a synced room with live
            chat — or enter a friend&apos;s room code below.
          </p>

          <form onSubmit={handleJoin} className="mt-5 flex max-w-md gap-2">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Enter 6-char room code (e.g. A7K9M2)"
              maxLength={8}
              className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-mono uppercase tracking-widest text-white placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-zinc-500 outline-none focus:border-fuchsia-500"
            />
            <button
              type="submit"
              className="flex items-center gap-1.5 rounded-xl bg-fuchsia-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-fuchsia-500"
            >
              Join
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>

      <section>
        <h2 className="mb-4 text-lg font-bold text-white">Recent Watch Parties</h2>
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-36 animate-pulse rounded-2xl bg-zinc-900" />
            ))}
          </div>
        ) : parties.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 py-14 text-center text-sm text-zinc-400">
            No watch parties yet. Open any video and click &quot;Watch Together&quot; to create one!
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {parties.map((p) => (
              <Link
                key={p.id}
                href={`/party/${p.code}`}
                className="group flex gap-3 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 transition hover:border-fuchsia-500/50"
              >
                <div className="relative h-24 w-36 shrink-0 overflow-hidden rounded-xl bg-zinc-950">
                  {p.video.thumbnailPath ? (
                    <img
                      src={mediaUrl(p.video.thumbnailPath)}
                      alt={p.video.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <Play className="h-6 w-6" />
                    </div>
                  )}
                  <span className="absolute left-1.5 top-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-fuchsia-300">
                    {p.code}
                  </span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div>
                    <h3 className="truncate text-sm font-bold text-white group-hover:text-fuchsia-300">
                      {p.name}
                    </h3>
                    <p className="truncate text-xs text-zinc-400">{p.video.title}</p>
                  </div>
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Host: {p.host.username}</span>
                    <span className="flex items-center gap-1 text-emerald-400">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      {p.activeCount} online
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
