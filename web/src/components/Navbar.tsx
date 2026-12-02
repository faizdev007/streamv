"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { Search, Film, Heart, Users, ShieldCheck, LogOut, LogIn } from "lucide-react";
import { useAuth } from "./AuthContext";

export function Navbar() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState("");

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  const navLinkClass = (href: string) =>
    `flex items-center gap-1.5 text-sm font-medium transition-colors ${
      pathname === href ? "text-fuchsia-400" : "text-zinc-300 hover:text-white"
    }`;

  return (
    <header className="sticky top-0 z-50 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-500 to-violet-600 text-white shadow-lg shadow-fuchsia-500/20">
              <Film className="h-4 w-4" />
            </span>
            <span className="bg-gradient-to-r from-white via-fuchsia-200 to-violet-300 bg-clip-text text-transparent">
              StreamV
            </span>
          </Link>

          <nav className="hidden items-center gap-5 md:flex">
            <Link href="/" className={navLinkClass("/")}>
              Home
            </Link>
            <Link href="/search" className={navLinkClass("/search")}>
              Browse
            </Link>
            <Link href="/library" className={navLinkClass("/library")}>
              <Heart className="h-4 w-4" />
              My Library
            </Link>
            <Link href="/parties" className={navLinkClass("/parties")}>
              <Users className="h-4 w-4" />
              Watch Party
            </Link>
            {user?.role === "ADMIN" && (
              <Link href="/admin" className={navLinkClass("/admin")}>
                <ShieldCheck className="h-4 w-4 text-fuchsia-400" />
                Admin
              </Link>
            )}
          </nav>
        </div>

        <form onSubmit={handleSearch} className="hidden max-w-sm flex-1 sm:block">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search animation movies, clips, series..."
              className="w-full rounded-full border border-zinc-800 bg-zinc-900/90 py-1.5 pl-9 pr-4 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-fuchsia-500/60 focus:ring-2 focus:ring-fuchsia-500/20"
            />
          </div>
        </form>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <div className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 py-1 pl-1.5 pr-3">
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white"
                  style={{ backgroundColor: user.avatarColor }}
                >
                  {user.username.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden text-sm font-medium text-zinc-200 sm:inline">
                  {user.username}
                </span>
              </div>
              <button
                onClick={logout}
                title="Sign out"
                className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-zinc-700 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          ) : (
            <Link
              href="/login"
              className="flex items-center gap-1.5 rounded-full bg-fuchsia-600 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-fuchsia-500"
            >
              <LogIn className="h-4 w-4" />
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
