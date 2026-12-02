"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { io } from "socket.io-client";
import {
  LayoutDashboard,
  Upload,
  Film,
  Tv,
  Users,
  Radio,
  Eye,
  HardDrive,
  Heart,
  Trash2,
  RefreshCw,
  Pencil,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Plus,
  ExternalLink,
  Search,
  Shield,
  ShieldOff,
  EyeOff,
} from "lucide-react";
import { API_URL, apiFetch, formatDuration, mediaUrl, Video } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { EditVideoModal } from "@/components/admin/EditVideoModal";

type AdminTab = "overview" | "upload" | "videos" | "series" | "users" | "parties";

interface AdminStats {
  totalVideos: number;
  readyVideos: number;
  processingVideos: number;
  failedVideos: number;
  countsByType: { movies: number; shortClips: number; episodes: number };
  totalSeries: number;
  totalUsers: number;
  adminUsers: number;
  totalParties: number;
  totalFavorites: number;
  totalViews: number;
  storageBytes: number;
  topVideos: {
    id: string;
    title: string;
    type: string;
    views: number;
    status: string;
    thumbnailPath: string | null;
    availableQualities: string[];
    _count: { favorites: number };
  }[];
  recentUsers: {
    id: string;
    username: string;
    email: string;
    role: "USER" | "ADMIN";
    avatarColor: string;
    createdAt: string;
  }[];
}

interface AdminUser {
  id: string;
  email: string;
  username: string;
  role: "USER" | "ADMIN";
  avatarColor: string;
  createdAt: string;
  _count: { favorites: number; watchHistory: number; hostedParties: number };
}

interface SeriesItem {
  id: string;
  title: string;
  description: string;
  genres: string[];
  releaseYear: number | null;
  _count?: { episodes: number };
}

interface AdminParty {
  id: string;
  code: string;
  name: string;
  activeCount: number;
  createdAt: string;
  host: { id: string; username: string; email: string; avatarColor: string };
  video: { id: string; title: string; thumbnailPath: string | null };
  _count: { messages: number };
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 2 : 0)} ${units[i]}`;
}

export default function AdminDashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [videos, setVideos] = useState<Video[]>([]);
  const [seriesList, setSeriesList] = useState<SeriesItem[]>([]);
  const [usersList, setUsersList] = useState<AdminUser[]>([]);
  const [partiesList, setPartiesList] = useState<AdminParty[]>([]);

  // Filters
  const [videoSearch, setVideoSearch] = useState("");
  const [videoTypeFilter, setVideoTypeFilter] = useState("");
  const [videoStatusFilter, setVideoStatusFilter] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("");

  // Edit Video Modal
  const [editingVideo, setEditingVideo] = useState<Video | null>(null);

  // Upload Form State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<"MOVIE" | "SHORT_CLIP" | "EPISODE">("MOVIE");
  const [genres, setGenres] = useState("Animation, Fantasy");
  const [tags, setTags] = useState("");
  const [releaseYear, setReleaseYear] = useState(String(new Date().getFullYear()));
  const [seriesId, setSeriesId] = useState("");
  const [seasonNumber, setSeasonNumber] = useState("1");
  const [episodeNumber, setEpisodeNumber] = useState("1");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState("");

  // Series Form State
  const [newSeriesTitle, setNewSeriesTitle] = useState("");
  const [newSeriesDesc, setNewSeriesDesc] = useState("");
  const [newSeriesGenres, setNewSeriesGenres] = useState("Animation");
  const [newSeriesYear, setNewSeriesYear] = useState(String(new Date().getFullYear()));
  const [creatingSeries, setCreatingSeries] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [sRes, vRes, serRes, uRes, pRes] = await Promise.all([
        apiFetch<AdminStats>("/api/admin/stats"),
        apiFetch<{ videos: Video[] }>("/api/admin/videos"),
        apiFetch<{ series: SeriesItem[] }>("/api/admin/series"),
        apiFetch<{ users: AdminUser[] }>("/api/admin/users"),
        apiFetch<{ parties: AdminParty[] }>("/api/admin/parties"),
      ]);
      setStats(sRes);
      setVideos(vRes.videos);
      setSeriesList(serRes.series);
      setUsersList(uRes.users);
      setPartiesList(pRes.parties);
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    if (user?.role !== "ADMIN") return;
    loadAll();

    const socket = io(API_URL, { withCredentials: true });
    socket.on("transcode:update", (ev) => {
      setVideos((prev) =>
        prev.map((v) =>
          v.id === ev.videoId
            ? {
                ...v,
                status: ev.status ?? v.status,
                transcodeProgress: ev.transcodeProgress ?? v.transcodeProgress,
                availableQualities: ev.availableQualities ?? v.availableQualities,
                thumbnailPath: ev.thumbnailPath ?? v.thumbnailPath,
                durationSec: ev.durationSec ?? v.durationSec,
                transcodeError: ev.transcodeError ?? null,
              }
            : v
        )
      );
      if (ev.status === "READY" || ev.status === "FAILED") {
        apiFetch<AdminStats>("/api/admin/stats").then(setStats).catch(() => {});
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [user, loadAll]);

  const handleUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoFile) {
      setUploadError("Please select a video file (.mp4, .mkv, .mov, .webm)");
      return;
    }
    setUploadError("");
    setUploadSuccess("");
    setUploadPct(0);

    const formData = new FormData();
    formData.append("video", videoFile);
    if (thumbFile) formData.append("thumbnail", thumbFile);
    formData.append("title", title || videoFile.name);
    formData.append("description", description);
    formData.append("type", type);
    formData.append("genres", genres);
    formData.append("tags", tags);
    if (releaseYear) formData.append("releaseYear", releaseYear);
    if (type === "EPISODE" && seriesId) {
      formData.append("seriesId", seriesId);
      formData.append("seasonNumber", seasonNumber);
      formData.append("episodeNumber", episodeNumber);
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/api/admin/videos/upload`);
    xhr.withCredentials = true;
    const token = localStorage.getItem("streamv_token");
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        setUploadPct(Math.round((ev.loaded / ev.total) * 100));
      }
    };

    xhr.onload = () => {
      setUploadPct(null);
      if (xhr.status >= 200 && xhr.status < 300) {
        setTitle("");
        setDescription("");
        setVideoFile(null);
        setThumbFile(null);
        setUploadSuccess("Video uploaded! FFmpeg adaptive bitrate transcoding has started.");
        loadAll();
      } else {
        try {
          const parsed = JSON.parse(xhr.responseText);
          setUploadError(parsed.error || "Upload failed");
        } catch {
          setUploadError("Upload failed");
        }
      }
    };

    xhr.onerror = () => {
      setUploadPct(null);
      setUploadError("Network error while uploading");
    };

    xhr.send(formData);
  };

  const handleTogglePublish = async (v: Video) => {
    const res = await apiFetch<{ video: Video }>(`/api/admin/videos/${v.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isPublished: !v.isPublished }),
    });
    setVideos((prev) => prev.map((item) => (item.id === v.id ? res.video : item)));
  };

  const handleDeleteVideo = async (id: string, name: string) => {
    if (!confirm(`Delete "${name}" and all its transcoded HLS files?`)) return;
    await apiFetch(`/api/admin/videos/${id}`, { method: "DELETE" });
    loadAll();
  };

  const handleRetranscode = async (id: string) => {
    await apiFetch(`/api/admin/videos/${id}/retranscode`, { method: "POST" });
    loadAll();
  };

  const handleCreateSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSeriesTitle.trim()) return;
    setCreatingSeries(true);
    try {
      const res = await apiFetch<{ series: SeriesItem }>("/api/admin/series", {
        method: "POST",
        body: JSON.stringify({
          title: newSeriesTitle.trim(),
          description: newSeriesDesc.trim(),
          genres: newSeriesGenres,
          releaseYear: newSeriesYear ? Number(newSeriesYear) : null,
        }),
      });
      setSeriesList((prev) => [res.series, ...prev]);
      setSeriesId(res.series.id);
      setNewSeriesTitle("");
      setNewSeriesDesc("");
      loadAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to create series");
    } finally {
      setCreatingSeries(false);
    }
  };

  const handleDeleteSeries = async (id: string, name: string) => {
    if (!confirm(`Delete series "${name}"? Episodes will remain as standalone videos.`)) return;
    await apiFetch(`/api/admin/series/${id}`, { method: "DELETE" });
    loadAll();
  };

  const handleToggleUserRole = async (u: AdminUser) => {
    const nextRole = u.role === "ADMIN" ? "USER" : "ADMIN";
    if (
      !confirm(
        nextRole === "ADMIN"
          ? `Promote "${u.username}" to Admin?`
          : `Demote "${u.username}" to regular Viewer?`
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch<{ user: AdminUser }>(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ role: nextRole }),
      });
      setUsersList((prev) => prev.map((item) => (item.id === u.id ? res.user : item)));
      apiFetch<AdminStats>("/api/admin/stats").then(setStats).catch(() => {});
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to update role");
    }
  };

  const handleDeleteUser = async (u: AdminUser) => {
    if (!confirm(`Permanently delete user "${u.username}" (${u.email})?`)) return;
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
      loadAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete user");
    }
  };

  const handleDeleteParty = async (p: AdminParty) => {
    if (!confirm(`Delete Watch Party "${p.name}" (${p.code})?`)) return;
    await apiFetch(`/api/admin/parties/${p.id}`, { method: "DELETE" });
    loadAll();
  };

  if (authLoading) return null;

  if (!user || user.role !== "ADMIN") {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/60 p-10 text-center">
        <h1 className="text-xl font-bold text-white">Admin Access Required</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Sign in with your Admin account (<code>admin@streamv.local</code> / <code>admin123</code>)
          to manage videos, users, series, and analytics.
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

  const filteredVideos = videos.filter((v) => {
    if (videoTypeFilter && v.type !== videoTypeFilter) return false;
    if (videoStatusFilter && v.status !== videoStatusFilter) return false;
    if (
      videoSearch.trim() &&
      !v.title.toLowerCase().includes(videoSearch.trim().toLowerCase()) &&
      !(v.series?.title || "").toLowerCase().includes(videoSearch.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const filteredUsers = usersList.filter((u) => {
    if (userRoleFilter && u.role !== userRoleFilter) return false;
    if (
      userSearch.trim() &&
      !u.username.toLowerCase().includes(userSearch.trim().toLowerCase()) &&
      !u.email.toLowerCase().includes(userSearch.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const navItems: { id: AdminTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: "overview", label: "Overview", icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: "upload", label: "Upload Video", icon: <Upload className="h-4 w-4" /> },
    { id: "videos", label: "Videos", icon: <Film className="h-4 w-4" />, badge: videos.length },
    { id: "series", label: "Series", icon: <Tv className="h-4 w-4" />, badge: seriesList.length },
    { id: "users", label: "Users", icon: <Users className="h-4 w-4" />, badge: usersList.length },
    {
      id: "parties",
      label: "Watch Parties",
      icon: <Radio className="h-4 w-4" />,
      badge: partiesList.length,
    },
  ];

  const encodingVideos = videos.filter((v) => v.status === "QUEUED" || v.status === "PROCESSING");

  return (
    <div className="flex flex-col gap-6 lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full shrink-0 lg:w-60">
        <div className="sticky top-20 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
          <div className="mb-3 px-2.5 pt-1">
            <p className="text-xs font-bold uppercase tracking-wider text-fuchsia-400">
              Admin Studio
            </p>
            <p className="text-[11px] text-zinc-400">Signed in as {user.username}</p>
          </div>
          <nav className="flex flex-row gap-1 overflow-x-auto lg:flex-col">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  activeTab === item.id
                    ? "bg-fuchsia-600 text-white shadow-lg shadow-fuchsia-600/20"
                    : "text-zinc-300 hover:bg-zinc-800/80 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      activeTab === item.id
                        ? "bg-white/20 text-white"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {encodingVideos.length > 0 && (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {encodingVideos.length} Transcoding
              </div>
              {encodingVideos.slice(0, 2).map((ev) => (
                <div key={ev.id} className="mt-2">
                  <div className="flex justify-between text-[11px] text-zinc-300">
                    <span className="truncate pr-2">{ev.title}</span>
                    <span>{ev.transcodeProgress}%</span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full bg-fuchsia-500 transition-all"
                      style={{ width: `${ev.transcodeProgress}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="min-w-0 flex-1 space-y-6">
        {/* ================= OVERVIEW TAB ================= */}
        {activeTab === "overview" && stats && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-extrabold text-white">Platform Overview</h1>
                <p className="text-xs text-zinc-400">
                  Real-time stats for your StreamV catalog, users, storage, and adaptive streams.
                </p>
              </div>
              <button
                onClick={() => setActiveTab("upload")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 px-4 py-2 text-xs font-bold text-white hover:bg-fuchsia-500"
              >
                <Upload className="h-4 w-4" />
                Upload Video
              </button>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Total Videos</span>
                  <Film className="h-4 w-4 text-fuchsia-400" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-white">{stats.totalVideos}</p>
                <p className="mt-0.5 text-[11px] text-emerald-400">
                  {stats.readyVideos} ready • {stats.processingVideos} encoding
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Total Views</span>
                  <Eye className="h-4 w-4 text-cyan-400" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-white">{stats.totalViews}</p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {stats.totalFavorites} total favorites
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Users</span>
                  <Users className="h-4 w-4 text-violet-400" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-white">{stats.totalUsers}</p>
                <p className="mt-0.5 text-[11px] text-zinc-400">{stats.adminUsers} admins</p>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Watch Parties</span>
                  <Radio className="h-4 w-4 text-amber-400" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-white">{stats.totalParties}</p>
                <p className="mt-0.5 text-[11px] text-zinc-400">{stats.totalSeries} series</p>
              </div>

              <div className="col-span-2 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 xl:col-span-1">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Disk Storage</span>
                  <HardDrive className="h-4 w-4 text-emerald-400" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-white">
                  {formatBytes(stats.storageBytes)}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">HLS + raw + thumbs</p>
              </div>
            </div>

            {/* Content Breakdown */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
              <h2 className="mb-3 text-sm font-bold text-white">Catalog Breakdown</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {[
                  {
                    label: "Animation Movies",
                    count: stats.countsByType.movies,
                    color: "bg-fuchsia-500",
                  },
                  {
                    label: "Short Clips",
                    count: stats.countsByType.shortClips,
                    color: "bg-cyan-500",
                  },
                  {
                    label: "Series Episodes",
                    count: stats.countsByType.episodes,
                    color: "bg-violet-500",
                  },
                ].map((row) => {
                  const pct =
                    stats.totalVideos > 0 ? Math.round((row.count / stats.totalVideos) * 100) : 0;
                  return (
                    <div key={row.label} className="rounded-xl bg-zinc-950/70 p-3.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-300">{row.label}</span>
                        <span className="font-bold text-white">
                          {row.count} ({pct}%)
                        </span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
                        <div className={`h-full ${row.color}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Two-column: Top Videos & Recent Users */}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Top Viewed Videos</h2>
                  <button
                    onClick={() => setActiveTab("videos")}
                    className="text-xs font-semibold text-fuchsia-400 hover:underline"
                  >
                    Manage All
                  </button>
                </div>
                <div className="space-y-2.5">
                  {stats.topVideos.length === 0 ? (
                    <p className="py-6 text-center text-xs text-zinc-500">No videos yet.</p>
                  ) : (
                    stats.topVideos.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-zinc-950/70 p-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="h-10 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                            {v.thumbnailPath && (
                              <img
                                src={mediaUrl(v.thumbnailPath)}
                                alt={v.title}
                                className="h-full w-full object-cover"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-white">{v.title}</p>
                            <p className="text-[11px] text-zinc-500">
                              {v.type.replace("_", " ")} • {v.availableQualities.join("/")}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3 text-xs text-zinc-300">
                          <span className="flex items-center gap-1">
                            <Eye className="h-3.5 w-3.5 text-cyan-400" />
                            {v.views}
                          </span>
                          <span className="flex items-center gap-1">
                            <Heart className="h-3.5 w-3.5 text-fuchsia-400" />
                            {v._count.favorites}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Recent Users</h2>
                  <button
                    onClick={() => setActiveTab("users")}
                    className="text-xs font-semibold text-fuchsia-400 hover:underline"
                  >
                    Manage Users
                  </button>
                </div>
                <div className="space-y-2.5">
                  {stats.recentUsers.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between rounded-xl bg-zinc-950/70 p-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: u.avatarColor }}
                        >
                          {u.username.slice(0, 1).toUpperCase()}
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-white">{u.username}</p>
                          <p className="text-[11px] text-zinc-500">{u.email}</p>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          u.role === "ADMIN"
                            ? "bg-fuchsia-500/20 text-fuchsia-300"
                            : "bg-zinc-800 text-zinc-300"
                        }`}
                      >
                        {u.role}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= UPLOAD TAB ================= */}
        {activeTab === "upload" && (
          <form
            onSubmit={handleUpload}
            className="space-y-5 rounded-3xl border border-zinc-800 bg-zinc-900/60 p-6"
          >
            <div>
              <h1 className="text-xl font-extrabold text-white">Upload Animation Video</h1>
              <p className="text-xs text-zinc-400">
                FFmpeg automatically generates adaptive HLS bitrates (360p, 480p, 720p, 1080p) and a
                thumbnail in the background.
              </p>
            </div>

            {uploadError && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
                {uploadError}
              </div>
            )}
            {uploadSuccess && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
                {uploadSuccess}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Cyber Samurai: Neon Dawn"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Category</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as "MOVIE" | "SHORT_CLIP" | "EPISODE")}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
                  >
                    <option value="MOVIE">Animation Movie</option>
                    <option value="SHORT_CLIP">Short Clip</option>
                    <option value="EPISODE">Series Episode</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Release Year</label>
                  <input
                    type="number"
                    value={releaseYear}
                    onChange={(e) => setReleaseYear(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
                  />
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-zinc-300">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Synopsis or notes about this animation..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Genres (comma separated)
                </label>
                <input
                  type="text"
                  value={genres}
                  onChange={(e) => setGenres(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Tags (comma separated)
                </label>
                <input
                  type="text"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="3d, blender, anime"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
                />
              </div>

              {type === "EPISODE" && (
                <div className="grid grid-cols-1 gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 md:col-span-2 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">Series</label>
                    <select
                      value={seriesId}
                      onChange={(e) => setSeriesId(e.target.value)}
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
                    >
                      <option value="">Select series...</option>
                      {seriesList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">Season #</label>
                    <input
                      type="number"
                      min={1}
                      value={seasonNumber}
                      onChange={(e) => setSeasonNumber(e.target.value)}
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">Episode #</label>
                    <input
                      type="number"
                      min={1}
                      value={episodeNumber}
                      onChange={(e) => setEpisodeNumber(e.target.value)}
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Video File * (MP4, MKV, MOV, WebM — up to 4GB)
                </label>
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-2 text-xs text-zinc-300 file:mr-3 file:rounded-lg file:border-0 file:bg-fuchsia-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Custom Thumbnail (Optional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setThumbFile(e.target.files?.[0] || null)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-2 text-xs text-zinc-300 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-zinc-200"
                />
              </div>
            </div>

            {uploadPct !== null && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-fuchsia-300">
                  <span>Uploading source video...</span>
                  <span>{uploadPct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full bg-fuchsia-500 transition-all"
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={uploadPct !== null}
              className="inline-flex items-center gap-2 rounded-xl bg-fuchsia-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-fuchsia-600/20 transition hover:bg-fuchsia-500 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {uploadPct !== null ? "Uploading..." : "Upload & Transcode Multi-Bitrate HLS"}
            </button>
          </form>
        )}

        {/* ================= MANAGE VIDEOS TAB ================= */}
        {activeTab === "videos" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-xl font-extrabold text-white">Manage Videos ({filteredVideos.length})</h1>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={videoSearch}
                    onChange={(e) => setVideoSearch(e.target.value)}
                    placeholder="Search videos..."
                    className="rounded-xl border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-fuchsia-500"
                  />
                </div>
                <select
                  value={videoTypeFilter}
                  onChange={(e) => setVideoTypeFilter(e.target.value)}
                  className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200"
                >
                  <option value="">All Types</option>
                  <option value="MOVIE">Movies</option>
                  <option value="SHORT_CLIP">Short Clips</option>
                  <option value="EPISODE">Episodes</option>
                </select>
                <select
                  value={videoStatusFilter}
                  onChange={(e) => setVideoStatusFilter(e.target.value)}
                  className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200"
                >
                  <option value="">All Status</option>
                  <option value="READY">Ready</option>
                  <option value="PROCESSING">Processing</option>
                  <option value="QUEUED">Queued</option>
                  <option value="FAILED">Failed</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 bg-zinc-950/60 text-zinc-400">
                  <tr>
                    <th className="px-4 py-3">Video</th>
                    <th className="px-4 py-3">Visibility</th>
                    <th className="px-4 py-3">Transcode</th>
                    <th className="px-4 py-3">Bitrates</th>
                    <th className="px-4 py-3">Views</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {filteredVideos.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                        No matching videos found.
                      </td>
                    </tr>
                  ) : (
                    filteredVideos.map((v) => (
                      <tr key={v.id} className="hover:bg-zinc-800/30">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-950">
                              {v.thumbnailPath && (
                                <img
                                  src={mediaUrl(v.thumbnailPath)}
                                  alt={v.title}
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="max-w-[200px] truncate font-semibold text-zinc-100">
                                {v.title}
                              </p>
                              <p className="text-[11px] text-zinc-500">
                                {v.type.replace("_", " ")} • {formatDuration(v.durationSec)}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            onClick={() => handleTogglePublish(v)}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                              v.isPublished
                                ? "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
                                : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"
                            }`}
                          >
                            {v.isPublished ? (
                              <>
                                <Eye className="h-3 w-3" /> Public
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3 w-3" /> Hidden
                              </>
                            )}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          {v.status === "READY" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Ready
                            </span>
                          ) : v.status === "FAILED" ? (
                            <span
                              title={v.transcodeError || "Failed"}
                              className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 font-semibold text-red-400"
                            >
                              <AlertCircle className="h-3.5 w-3.5" />
                              Failed
                            </span>
                          ) : (
                            <div className="w-28 space-y-1">
                              <span className="inline-flex items-center gap-1 text-amber-300">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                {v.transcodeProgress}%
                              </span>
                              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                                <div
                                  className="h-full bg-fuchsia-500"
                                  style={{ width: `${v.transcodeProgress}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {v.availableQualities.length > 0 ? (
                              v.availableQualities.map((q) => (
                                <span
                                  key={q}
                                  className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-200"
                                >
                                  {q}
                                </span>
                              ))
                            ) : (
                              <span className="text-zinc-500">—</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-zinc-300">{v.views}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => setEditingVideo(v)}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-fuchsia-500 hover:text-fuchsia-300"
                              title="Edit video metadata & thumbnail"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {v.status === "READY" && (
                              <Link
                                href={`/watch/${v.id}`}
                                className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-cyan-500 hover:text-cyan-300"
                                title="Watch video"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </Link>
                            )}
                            <button
                              onClick={() => handleRetranscode(v.id)}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-amber-500 hover:text-amber-300"
                              title="Re-transcode HLS"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteVideo(v.id, v.title)}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-red-500 hover:text-red-400"
                              title="Delete video"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================= SERIES TAB ================= */}
        {activeTab === "series" && (
          <div className="space-y-6">
            <h1 className="text-xl font-extrabold text-white">Series Manager</h1>

            <form
              onSubmit={handleCreateSeries}
              className="grid grid-cols-1 gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 md:grid-cols-2"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  New Series Title *
                </label>
                <input
                  type="text"
                  required
                  value={newSeriesTitle}
                  onChange={(e) => setNewSeriesTitle(e.target.value)}
                  placeholder="e.g. Starlight Chronicles"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Genres</label>
                  <input
                    type="text"
                    value={newSeriesGenres}
                    onChange={(e) => setNewSeriesGenres(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Year</label>
                  <input
                    type="number"
                    value={newSeriesYear}
                    onChange={(e) => setNewSeriesYear(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-zinc-300">Description</label>
                <input
                  type="text"
                  value={newSeriesDesc}
                  onChange={(e) => setNewSeriesDesc(e.target.value)}
                  placeholder="Brief series synopsis..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={creatingSeries}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 px-4 py-2 text-xs font-bold text-white hover:bg-fuchsia-500"
                >
                  <Plus className="h-4 w-4" />
                  Create Series
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {seriesList.length === 0 ? (
                <div className="col-span-2 rounded-2xl border border-zinc-800 bg-zinc-900/30 py-12 text-center text-xs text-zinc-500">
                  No series created yet.
                </div>
              ) : (
                seriesList.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-start justify-between rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4"
                  >
                    <div>
                      <h3 className="text-sm font-bold text-white">{s.title}</h3>
                      <p className="mt-1 text-xs text-zinc-400">
                        {s.description || "No description"}
                      </p>
                      <div className="mt-2 flex items-center gap-2 text-[11px] text-zinc-500">
                        <span className="rounded bg-fuchsia-600/20 px-2 py-0.5 font-semibold text-fuchsia-300">
                          {s._count?.episodes || 0} episodes
                        </span>
                        {s.releaseYear && <span>{s.releaseYear}</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteSeries(s.id, s.title)}
                      className="rounded-lg border border-zinc-700 p-1.5 text-zinc-400 hover:border-red-500 hover:text-red-400"
                      title="Delete series"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ================= USERS TAB ================= */}
        {activeTab === "users" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-extrabold text-white">
                  User Management ({filteredUsers.length})
                </h1>
                <p className="text-xs text-zinc-400">
                  Inspect registered viewers, manage Admin roles, and track engagement.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search username or email..."
                    className="rounded-xl border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-fuchsia-500"
                  />
                </div>
                <select
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value)}
                  className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200"
                >
                  <option value="">All Roles</option>
                  <option value="ADMIN">Admins</option>
                  <option value="USER">Viewers</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 bg-zinc-950/60 text-zinc-400">
                  <tr>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Activity</th>
                    <th className="px-4 py-3">Joined</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === user.id;
                    return (
                      <tr key={u.id} className="hover:bg-zinc-800/30">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                              style={{ backgroundColor: u.avatarColor }}
                            >
                              {u.username.slice(0, 1).toUpperCase()}
                            </span>
                            <div>
                              <p className="font-semibold text-white">
                                {u.username}{" "}
                                {isSelf && (
                                  <span className="ml-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                    You
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-zinc-500">{u.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              u.role === "ADMIN"
                                ? "bg-fuchsia-500/20 text-fuchsia-300"
                                : "bg-zinc-800 text-zinc-300"
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-zinc-300">
                          {u._count.favorites} favs • {u._count.watchHistory} watched •{" "}
                          {u._count.hostedParties} parties
                        </td>
                        <td className="px-4 py-3 text-zinc-400">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {!isSelf && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => handleToggleUserRole(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:border-fuchsia-500 hover:text-fuchsia-300"
                                title={u.role === "ADMIN" ? "Demote to Viewer" : "Promote to Admin"}
                              >
                                {u.role === "ADMIN" ? (
                                  <>
                                    <ShieldOff className="h-3.5 w-3.5" /> Demote
                                  </>
                                ) : (
                                  <>
                                    <Shield className="h-3.5 w-3.5" /> Make Admin
                                  </>
                                )}
                              </button>
                              <button
                                onClick={() => handleDeleteUser(u)}
                                className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-red-500 hover:text-red-400"
                                title="Delete user"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================= WATCH PARTIES TAB ================= */}
        {activeTab === "parties" && (
          <div className="space-y-4">
            <h1 className="text-xl font-extrabold text-white">
              Watch Parties ({partiesList.length})
            </h1>
            <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 bg-zinc-950/60 text-zinc-400">
                  <tr>
                    <th className="px-4 py-3">Room</th>
                    <th className="px-4 py-3">Video</th>
                    <th className="px-4 py-3">Host</th>
                    <th className="px-4 py-3">Live / Chat</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {partiesList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-zinc-500">
                        No watch parties created yet.
                      </td>
                    </tr>
                  ) : (
                    partiesList.map((p) => (
                      <tr key={p.id} className="hover:bg-zinc-800/30">
                        <td className="px-4 py-3">
                          <span className="rounded bg-fuchsia-600/20 px-2 py-0.5 font-mono text-[11px] font-bold text-fuchsia-300">
                            {p.code}
                          </span>
                          <p className="mt-1 font-semibold text-white">{p.name}</p>
                        </td>
                        <td className="px-4 py-3 text-zinc-300">{p.video.title}</td>
                        <td className="px-4 py-3 text-zinc-300">{p.host.username}</td>
                        <td className="px-4 py-3">
                          <span className="text-emerald-400">{p.activeCount} online</span> •{" "}
                          <span className="text-zinc-400">{p._count.messages} msgs</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              href={`/party/${p.code}`}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-fuchsia-500 hover:text-white"
                              title="Open room"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Link>
                            <button
                              onClick={() => handleDeleteParty(p)}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-red-500 hover:text-red-400"
                              title="Delete room"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Edit Video Modal */}
      {editingVideo && (
        <EditVideoModal
          video={editingVideo}
          seriesList={seriesList}
          onClose={() => setEditingVideo(null)}
          onSaved={(updated) => {
            setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
            apiFetch<AdminStats>("/api/admin/stats").then(setStats).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
