"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LogIn, UserPlus } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { API_URL } from "@/lib/api";

function LoginFormContent() {
  const { login, register, refreshUser } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const rawNext = searchParams.get("next") || "";
  const safeNext = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "";

  // Handle Google OAuth callback redirect (?oauth=success&token=... or ?oauth_error=...)
  useEffect(() => {
    const oauthStatus = searchParams.get("oauth");
    const oauthToken = searchParams.get("token");
    const oauthError = searchParams.get("oauth_error");

    if (oauthStatus === "success" && oauthToken) {
      localStorage.setItem("streamv_token", oauthToken);
      const savedNext = sessionStorage.getItem("quorix_login_next") || "";
      sessionStorage.removeItem("quorix_login_next");
      const target = savedNext.startsWith("/") && !savedNext.startsWith("//") ? savedNext : "/";
      refreshUser().then(() => {
        router.replace(target);
      });
      return;
    }

    if (oauthError) {
      const messages: Record<string, string> = {
        google_not_configured:
          "Google Sign-In is not configured on the server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.",
        invalid_state: "Google sign-in session expired. Please try again.",
        token_exchange_failed: "Google authentication failed. Please try again.",
        profile_fetch_failed: "Could not read your Google profile. Please try again.",
      };
      setError(messages[oauthError] || "Google sign-in failed. Please try again.");
    }
  }, [searchParams, refreshUser, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user =
        mode === "login"
          ? await login(email, password)
          : await register(email, username, password);
      router.push(safeNext || (user.role === "ADMIN" ? "/admin" : "/"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = () => {
    if (safeNext) {
      sessionStorage.setItem("quorix_login_next", safeNext);
    }
    window.location.href = `${API_URL}/api/auth/google`;
  };

  return (
    <div className="mx-auto max-w-md py-10">
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-2xl sm:p-8">
        <div className="mb-6 text-center">
          <img
            src="/logo.webp"
            alt="QuorixStream"
            className="mx-auto mb-4 h-16 w-auto object-contain brightness-110 contrast-110 drop-shadow-[0_0_14px_rgba(217,70,239,0.45)] sm:h-20"
          />
          <h1 className="text-2xl font-bold text-white">
            {mode === "login" ? "Sign in to QuorixStream" : "Create your QuorixStream account"}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Save favorites, track watched episodes, and host Watch Parties with friends.
          </p>
        </div>

        {/* Google Sign-In Button */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          className="flex w-full items-center justify-center gap-3 rounded-xl border border-zinc-700 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 shadow-sm transition hover:bg-zinc-100"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
            />
            <path
              fill="#34A853"
              d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
            />
            <path
              fill="#EA4335"
              d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
            />
          </svg>
          Continue with Google
        </button>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-zinc-800" />
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            or with email
          </span>
          <div className="h-px flex-1 bg-zinc-800" />
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-xl bg-zinc-950 p-1">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition ${mode === "login" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
              }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError("");
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition ${mode === "register" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
              }`}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Username</label>
              <input
                type="text"
                required
                minLength={2}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="MovieFan99"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-fuchsia-600 py-2.5 text-sm font-bold text-white transition hover:bg-fuchsia-500 disabled:opacity-50"
          >
            {mode === "login" ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {submitting
              ? "Please wait..."
              : mode === "login"
                ? "Sign In"
                : "Create Free Account"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-zinc-400">Loading...</div>}>
      <LoginFormContent />
    </Suspense>
  );
}
