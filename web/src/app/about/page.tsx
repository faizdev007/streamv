import React from "react";
import Link from "next/link";
import { Wifi, Users, ShieldCheck, Heart, Play, Sparkles } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About Us — QuorixStream",
  description:
    "Learn about QuorixStream — our mission to deliver high-quality movies, TV shows, series episodes, and short clips with adaptive streaming and Watch Together rooms.",
};

export default function AboutPage() {
  const features = [
    {
      icon: <Wifi className="h-5 w-5 text-fuchsia-400" />,
      title: "Adaptive Multi-Bitrate Streaming",
      desc: "Every movie, episode, and short clip is transcoded into multiple resolutions (360p, 480p, 720p, and 1080p) so playback automatically adapts to your device and internet speed without buffering.",
    },
    {
      icon: <Users className="h-5 w-5 text-orange-400" />,
      title: "Watch Together Group Parties",
      desc: "Create a synchronized Watch Party room in one click, share an invite link with friends, and enjoy real-time play/pause/seek sync, live group chat, and emoji reactions.",
    },
    {
      icon: <ShieldCheck className="h-5 w-5 text-emerald-400" />,
      title: "Protected Creator-First Playback",
      desc: "Streams are delivered through encrypted AES-128 HLS segments and short-lived signed tokens so creators' movies, series, and videos stay protected for authorized watching.",
    },
    {
      icon: <Heart className="h-5 w-5 text-violet-400" />,
      title: "Personal Library & Smart Resume",
      desc: "Save your favorite titles, pick up right where you left off across sessions, preview video frames directly on the timeline, and track everything you have watched.",
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-10 py-4">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-gradient-to-br from-fuchsia-950/40 via-zinc-900 to-zinc-950 p-8 text-center sm:p-12">
        <img
          src="/logo.webp"
          alt="QuorixStream"
          className="mx-auto mb-5 h-20 w-auto object-contain brightness-110 contrast-110 drop-shadow-[0_0_16px_rgba(217,70,239,0.45)] sm:h-24"
        />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-fuchsia-600/20 px-3 py-1 text-xs font-semibold text-fuchsia-300 ring-1 ring-fuchsia-500/30">
          <Sparkles className="h-3.5 w-3.5" />
          Movies &bull; TV Shows &bull; Series &bull; Short Clips
        </span>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
          Built for Movie, Series &amp; Video Lovers
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-zinc-300 sm:text-base">
          QuorixStream was created to give movies, episodic TV series, and short video clips a
          cinema-grade home on the web. Whether you&apos;re watching solo on mobile data or hosting
          a weekend Watch Party with friends, QuorixStream delivers smooth, crisp playback
          everywhere.
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/search"
            className="inline-flex items-center gap-2 rounded-full bg-fuchsia-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-fuchsia-600/25 transition hover:bg-fuchsia-500"
          >
            <Play className="h-4 w-4 fill-current" />
            Explore Library
          </Link>
          <Link
            href="/parties"
            className="inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-zinc-200 transition hover:border-fuchsia-500/60 hover:text-white"
          >
            <Users className="h-4 w-4 text-fuchsia-400" />
            Join a Watch Party
          </Link>
        </div>
      </section>

      {/* Feature Highlights */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {features.map((f) => (
          <div
            key={f.title}
            className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-6 transition hover:border-fuchsia-500/40"
          >
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-950 ring-1 ring-zinc-800">
              {f.icon}
            </div>
            <h2 className="text-base font-bold text-white">{f.title}</h2>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">{f.desc}</p>
          </div>
        ))}
      </section>

      {/* Mission & Legal Links */}
      <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6 sm:p-8">
        <h2 className="text-lg font-bold text-white">Our Commitment</h2>
        <p className="mt-2 text-sm leading-relaxed text-zinc-300">
          We believe streaming should be fast, respectful of your privacy, and protective of the
          artists behind every frame. QuorixStream uses zero intrusive third-party ad trackers and
          focuses purely on delivering an unforgettable viewing experience across phones, tablets,
          laptops, and large screens.
        </p>
        <div className="mt-5 flex flex-wrap gap-4 text-xs font-semibold text-fuchsia-400">
          <Link href="/terms" className="hover:underline">
            Read our Terms of Use &rarr;
          </Link>
          <Link href="/cookies" className="hover:underline">
            Read our Cookies Policy &rarr;
          </Link>
        </div>
      </section>
    </div>
  );
}
