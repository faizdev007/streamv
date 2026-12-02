"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { LogIn, UserPlus } from "lucide-react";
import { useAuth } from "@/components/AuthContext";

export default function LoginPage() {
  const { login, register } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user =
        mode === "login"
          ? await login(email, password)
          : await register(email, username, password);
      router.push(user.role === "ADMIN" ? "/admin" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-10">
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-8 shadow-2xl">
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

        <div className="mb-6 grid grid-cols-2 rounded-xl bg-zinc-950 p-1">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              mode === "login" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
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
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              mode === "register" ? "bg-fuchsia-600 text-white" : "text-zinc-400 hover:text-white"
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

        <div className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 text-xs text-zinc-400">
          <p className="font-semibold text-zinc-300">Seeded Local Accounts:</p>
          <p className="mt-1">
            Admin: <code className="text-fuchsia-300">admin@streamv.local</code> /{" "}
            <code className="text-fuchsia-300">admin123</code>
          </p>
          <p>
            Viewer: <code className="text-cyan-300">viewer@streamv.local</code> /{" "}
            <code className="text-cyan-300">viewer123</code>
          </p>
        </div>
      </div>
    </div>
  );
}
