"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Save,
  Lock,
  Heart,
  Clock,
  Users,
  CheckCircle2,
  Loader2,
  KeyRound,
  Check,
  Sparkles,
} from "lucide-react";
import { apiFetch, mediaUrl, User } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";

interface ProfileResponse {
  user: User & {
    createdAt: string;
    _count: { favorites: number; watchHistory: number; hostedParties: number };
  };
}

const PRESET_AVATARS = [
  { path: "/avatars/avatar-01.svg", name: "Cyber Fox" },
  { path: "/avatars/avatar-02.svg", name: "Mecha Pilot" },
  { path: "/avatars/avatar-03.svg", name: "Shadow Ninja" },
  { path: "/avatars/avatar-04.svg", name: "Star Mage" },
  { path: "/avatars/avatar-05.svg", name: "Neko Hacker" },
  { path: "/avatars/avatar-06.svg", name: "Dragon Spirit" },
  { path: "/avatars/avatar-07.svg", name: "Astro Bot" },
  { path: "/avatars/avatar-08.svg", name: "Sakura Spirit" },
  { path: "/avatars/avatar-09.svg", name: "Thunder Wolf" },
  { path: "/avatars/avatar-10.svg", name: "Phantom Knight" },
  { path: "/avatars/avatar-11.svg", name: "Cosmic Panda" },
  { path: "/avatars/avatar-12.svg", name: "Neon Slime" },
];

const ACCENT_COLORS = [
  "#ec4899",
  "#d946ef",
  "#8b5cf6",
  "#3b82f6",
  "#06b6d4",
  "#10b981",
  "#f59e0b",
  "#ef4444",
];

export default function ProfilePage() {
  const { user: authUser, loading: authLoading, refreshUser } = useAuth();

  const [profile, setProfile] = useState<ProfileResponse["user"] | null>(null);
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [avatarColor, setAvatarColor] = useState("#d946ef");
  const [selectedAvatar, setSelectedAvatar] = useState<string | null>(null);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState("");

  // Password Change State
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");

  useEffect(() => {
    if (!authUser) return;
    apiFetch<ProfileResponse>("/api/auth/profile")
      .then((res) => {
        setProfile(res.user);
        setUsername(res.user.username);
        setBio(res.user.bio || "");
        setAvatarColor(res.user.avatarColor || "#d946ef");
        setSelectedAvatar(res.user.avatarPath || null);
      })
      .catch(console.error);
  }, [authUser]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg("");
    setProfileErr("");
    try {
      const res = await apiFetch<{ user: User }>("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({
          username,
          bio,
          avatarColor,
          avatarPath: selectedAvatar,
        }),
      });
      setProfile((prev) => (prev ? { ...prev, ...res.user } : null));
      await refreshUser();
      setProfileMsg("Profile updated successfully!");
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr("");
    setPwMsg("");
    if (newPassword !== confirmPassword) {
      setPwErr("New passwords do not match");
      return;
    }
    setSavingPw(true);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg("Password updated successfully!");
    } catch (err) {
      setPwErr(err instanceof Error ? err.message : "Failed to change password");
    } finally {
      setSavingPw(false);
    }
  };

  if (authLoading) return null;

  if (!authUser) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center">
        <h1 className="text-xl font-bold text-white">Your Profile</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Sign in to pick your avatar, update your bio, and manage your account.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-block rounded-full bg-fuchsia-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-fuchsia-500"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white">Profile Settings</h1>
        <p className="text-xs text-zinc-400">
          Choose your QuorixStream avatar, update your display name &amp; bio, or change your
          password.
        </p>
      </div>

      {/* Activity Stats */}
      {profile && (
        <div className="grid grid-cols-3 gap-3">
          <Link
            href="/library"
            className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 transition hover:border-fuchsia-500/40"
          >
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <Heart className="h-3.5 w-3.5 text-fuchsia-400" />
              Favorites
            </div>
            <p className="mt-1.5 text-xl font-extrabold text-white">{profile._count.favorites}</p>
          </Link>
          <Link
            href="/library"
            className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 transition hover:border-cyan-500/40"
          >
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <Clock className="h-3.5 w-3.5 text-cyan-400" />
              Watched
            </div>
            <p className="mt-1.5 text-xl font-extrabold text-white">
              {profile._count.watchHistory}
            </p>
          </Link>
          <Link
            href="/parties"
            className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 transition hover:border-amber-500/40"
          >
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <Users className="h-3.5 w-3.5 text-amber-400" />
              Parties Hosted
            </div>
            <p className="mt-1.5 text-xl font-extrabold text-white">
              {profile._count.hostedParties}
            </p>
          </Link>
        </div>
      )}

      {/* Profile Avatar Picker & Details Card */}
      <form
        onSubmit={handleSaveProfile}
        className="space-y-6 rounded-3xl border border-zinc-800 bg-zinc-900/60 p-6"
      >
        {/* Current Avatar Preview */}
        <div className="flex flex-col items-center gap-4 border-b border-zinc-800 pb-6 sm:flex-row">
          {selectedAvatar ? (
            <img
              src={mediaUrl(selectedAvatar)}
              alt={username}
              className="h-20 w-20 rounded-full object-cover ring-2 ring-fuchsia-500 shadow-lg shadow-fuchsia-500/20"
            />
          ) : (
            <div
              className="flex h-20 w-20 items-center justify-center rounded-full text-2xl font-extrabold text-white ring-2 ring-zinc-700"
              style={{ backgroundColor: avatarColor }}
            >
              {(username || authUser.username).slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="text-center sm:text-left">
            <h2 className="flex items-center justify-center gap-1.5 text-base font-bold text-white sm:justify-start">
              <Sparkles className="h-4 w-4 text-fuchsia-400" />
              Choose Your Avatar
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Pick one of our 12 character avatars below, or use your initials with a custom color.
            </p>
          </div>
        </div>

        {/* 12 Pre-Generated Avatars Grid */}
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {PRESET_AVATARS.map((av) => {
            const active = selectedAvatar === av.path;
            return (
              <button
                key={av.path}
                type="button"
                onClick={() => setSelectedAvatar(av.path)}
                className={`group relative flex flex-col items-center rounded-2xl border p-2.5 transition ${
                  active
                    ? "border-fuchsia-500 bg-fuchsia-600/15 ring-2 ring-fuchsia-500/40"
                    : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-600 hover:bg-zinc-900"
                }`}
              >
                <div className="relative h-14 w-14 overflow-hidden rounded-full">
                  <img
                    src={av.path}
                    alt={av.name}
                    className="h-full w-full object-cover transition-transform group-hover:scale-110"
                  />
                  {active && (
                    <span className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full bg-fuchsia-600 text-white shadow">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <span className="mt-1.5 line-clamp-1 text-[11px] font-medium text-zinc-300">
                  {av.name}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/50 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-zinc-400">Or use initials:</span>
            <button
              type="button"
              onClick={() => setSelectedAvatar(null)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                selectedAvatar === null
                  ? "bg-fuchsia-600 text-white"
                  : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              }`}
            >
              Use Initials
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {ACCENT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => {
                  setAvatarColor(hex);
                  setSelectedAvatar(null);
                }}
                style={{ backgroundColor: hex }}
                className={`h-6 w-6 rounded-full transition ${
                  selectedAvatar === null && avatarColor === hex
                    ? "scale-110 ring-2 ring-white ring-offset-2 ring-offset-zinc-950"
                    : "opacity-75 hover:opacity-100"
                }`}
              />
            ))}
          </div>
        </div>

        {profileErr && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
            {profileErr}
          </div>
        )}
        {profileMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            {profileMsg}
          </div>
        )}

        {/* Profile Fields */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Username</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={30}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
            />
          </div>

          {/* Read-only Email ID */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
              <Lock className="h-3 w-3" />
              Email Address (Cannot be changed)
            </label>
            <input
              type="email"
              value={profile?.email || authUser.email}
              disabled
              readOnly
              className="w-full cursor-not-allowed rounded-xl border border-zinc-800/70 bg-zinc-950/50 px-3.5 py-2.5 text-sm text-zinc-500"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-zinc-300">Bio</label>
            <textarea
              rows={3}
              maxLength={300}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell friends what movies, series, or genres you love..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-fuchsia-500"
            />
            <p className="mt-1 text-right text-[11px] text-zinc-500">{bio.length}/300</p>
          </div>
        </div>

        <button
          type="submit"
          disabled={savingProfile}
          className="inline-flex items-center gap-2 rounded-xl bg-fuchsia-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-fuchsia-600/20 transition hover:bg-fuchsia-500 disabled:opacity-50"
        >
          {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {savingProfile ? "Saving..." : "Save Profile"}
        </button>
      </form>

      {/* Change Password Card */}
      <form
        onSubmit={handleChangePassword}
        className="space-y-4 rounded-3xl border border-zinc-800 bg-zinc-900/60 p-6"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-fuchsia-400" />
          <h2 className="text-base font-bold text-white">Change Password</h2>
        </div>

        {pwErr && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
            {pwErr}
          </div>
        )}
        {pwMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            {pwMsg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">New Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Confirm Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={savingPw}
          className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 px-5 py-2 text-xs font-bold text-white transition hover:border-fuchsia-500 hover:bg-zinc-700 disabled:opacity-50"
        >
          {savingPw ? "Updating..." : "Update Password"}
        </button>
      </form>
    </div>
  );
}
