import React from "react";
import Link from "next/link";

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-zinc-800/80 bg-zinc-950/90">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {/* Brand */}
          <div className="space-y-3 sm:col-span-2">
            <Link href="/" className="inline-block">
              <img
                src="/logo.webp"
                alt="QuorixStream"
                className="h-14 w-auto object-contain brightness-110 contrast-110 drop-shadow-[0_0_12px_rgba(217,70,239,0.4)] sm:h-16"
              />
            </Link>
            <p className="max-w-md text-xs leading-relaxed text-zinc-400">
              QuorixStream is your dedicated destination for movies, TV shows, series episodes, and
              short clips — engineered with adaptive HD streaming, Watch Together group rooms, and
              protected watch-only playback on any device.
            </p>
          </div>

          {/* Explore */}
          <div>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-zinc-200">
              Explore
            </h3>
            <ul className="space-y-2 text-xs text-zinc-400">
              <li>
                <Link href="/" className="transition hover:text-fuchsia-400">
                  Home
                </Link>
              </li>
              <li>
                <Link href="/search" className="transition hover:text-fuchsia-400">
                  Browse Movies &amp; Clips
                </Link>
              </li>
              <li>
                <Link href="/library" className="transition hover:text-fuchsia-400">
                  My Library &amp; Favorites
                </Link>
              </li>
              <li>
                <Link href="/parties" className="transition hover:text-fuchsia-400">
                  Watch Party Rooms
                </Link>
              </li>
            </ul>
          </div>

          {/* Company & Legal */}
          <div>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-zinc-200">
              Company &amp; Legal
            </h3>
            <ul className="space-y-2 text-xs text-zinc-400">
              <li>
                <Link href="/about" className="transition hover:text-fuchsia-400">
                  About Us
                </Link>
              </li>
              <li>
                <Link href="/terms" className="transition hover:text-fuchsia-400">
                  Terms of Use
                </Link>
              </li>
              <li>
                <Link href="/cookies" className="transition hover:text-fuchsia-400">
                  Cookies Policy
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-3 border-t border-zinc-800/80 pt-6 text-xs text-zinc-500 sm:flex-row">
          <p>&copy; {year} QuorixStream. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <Link href="/about" className="hover:text-zinc-300">
              About
            </Link>
            <Link href="/terms" className="hover:text-zinc-300">
              Terms
            </Link>
            <Link href="/cookies" className="hover:text-zinc-300">
              Cookies
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
