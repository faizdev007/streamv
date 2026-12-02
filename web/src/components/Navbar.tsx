"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  Search,
  Heart,
  Users,
  ShieldCheck,
  LogOut,
  LogIn,
  Menu,
  X,
  Home,
  Compass,
} from "lucide-react";
import { useAuth } from "./AuthContext";
import { mediaUrl } from "@/lib/api";

export function Navbar() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  // Close mobile drawers whenever the route changes
  useEffect(() => {
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
  }, [pathname]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    setMobileSearchOpen(false);
    setMobileMenuOpen(false);
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  const navLinkClass = (href: string) =>
    `flex items-center gap-1.5 text-sm font-medium transition-colors ${
      pathname === href ? "text-fuchsia-400" : "text-zinc-300 hover:text-white"
    }`;

  const mobileLinkClass = (href: string) =>
    `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
      pathname === href
        ? "bg-fuchsia-600/20 text-fuchsia-300"
        : "text-zinc-200 hover:bg-zinc-900"
    }`;

  return (
    <header className="sticky top-0 z-50 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:h-20 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex shrink-0 items-center">
            <img
              src="/logo.webp"
              alt="QuorixStream"
              className="h-11 w-auto object-contain brightness-110 contrast-110 drop-shadow-[0_0_12px_rgba(217,70,239,0.45)] transition hover:scale-[1.03] sm:h-14"
            />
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

        {/* Desktop Search */}
        <form onSubmit={handleSearch} className="hidden max-w-sm flex-1 sm:block">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search movies, series, episodes, clips..."
              className="w-full rounded-full border border-zinc-800 bg-zinc-900/90 py-1.5 pl-9 pr-4 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-fuchsia-500/60 focus:ring-2 focus:ring-fuchsia-500/20"
            />
          </div>
        </form>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          {/* Mobile Search Trigger */}
          <button
            type="button"
            onClick={() => {
              setMobileSearchOpen((s) => !s);
              setMobileMenuOpen(false);
            }}
            aria-label="Toggle search"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-300 transition hover:text-white sm:hidden"
          >
            <Search className="h-4 w-4" />
          </button>

          {user ? (
            <div className="hidden items-center gap-2 sm:flex">
              <Link
                href="/profile"
                title="View & Edit Profile"
                className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 py-1 pl-1.5 pr-3 transition hover:border-fuchsia-500/60"
              >
                {user.avatarPath ? (
                  <img
                    src={mediaUrl(user.avatarPath)}
                    alt={user.username}
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: user.avatarColor }}
                  >
                    {user.username.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="text-sm font-medium text-zinc-200">{user.username}</span>
              </Link>
              <button
                onClick={logout}
                title="Sign out"
                className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-zinc-700 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="hidden items-center gap-1.5 rounded-full bg-fuchsia-600 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-fuchsia-500 sm:flex"
            >
              <LogIn className="h-4 w-4" />
              Sign In
            </Link>
          )}

          {/* Mobile Hamburger Trigger */}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen((m) => !m);
              setMobileSearchOpen(false);
            }}
            aria-label="Toggle menu"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-200 transition hover:text-white md:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Expandable Mobile Search Bar */}
      {mobileSearchOpen && (
        <div className="border-t border-zinc-800 bg-zinc-950 px-4 py-3 sm:hidden">
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search movies, clips, series..."
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-white placeholder-zinc-500 outline-none focus:border-fuchsia-500"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-fuchsia-600 px-4 py-2 text-xs font-bold text-white"
            >
              Go
            </button>
          </form>
        </div>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="border-t border-zinc-800 bg-zinc-950 px-4 pb-4 pt-3 md:hidden">
          <nav className="flex flex-col gap-1">
            <Link href="/" className={mobileLinkClass("/")}>
              <Home className="h-4 w-4" />
              Home
            </Link>
            <Link href="/search" className={mobileLinkClass("/search")}>
              <Compass className="h-4 w-4" />
              Browse & Search
            </Link>
            <Link href="/library" className={mobileLinkClass("/library")}>
              <Heart className="h-4 w-4" />
              My Library
            </Link>
            <Link href="/parties" className={mobileLinkClass("/parties")}>
              <Users className="h-4 w-4" />
              Watch Party
            </Link>
            {user?.role === "ADMIN" && (
              <Link href="/admin" className={mobileLinkClass("/admin")}>
                <ShieldCheck className="h-4 w-4 text-fuchsia-400" />
                Admin Dashboard
              </Link>
            )}
          </nav>

          <div className="mt-3 border-t border-zinc-800 pt-3 sm:hidden">
            {user ? (
              <div className="flex items-center justify-between rounded-xl bg-zinc-900/70 px-3 py-2">
                <Link href="/profile" className="flex items-center gap-2.5">
                  {user.avatarPath ? (
                    <img
                      src={mediaUrl(user.avatarPath)}
                      alt={user.username}
                      className="h-8 w-8 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: user.avatarColor }}
                    >
                      {user.username.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div>
                    <p className="text-xs font-semibold text-white">{user.username}</p>
                    <p className="text-[11px] text-fuchsia-400">Edit Profile &rarr;</p>
                  </div>
                </Link>
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    logout();
                  }}
                  className="flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs font-semibold text-zinc-300 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-fuchsia-600 py-2.5 text-sm font-bold text-white"
              >
                <LogIn className="h-4 w-4" />
                Sign In / Create Account
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
