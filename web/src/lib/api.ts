// When NEXT_PUBLIC_API_URL is "" (same-origin behind Nginx/Caddy), keep "" so requests use relative /api and /media URLs.
export const API_URL =
  process.env.NEXT_PUBLIC_API_URL !== undefined
    ? process.env.NEXT_PUBLIC_API_URL
    : "http://localhost:4000";

export function mediaUrl(relPath?: string | null): string {
  if (!relPath) return "";
  if (
    relPath.startsWith("http://") ||
    relPath.startsWith("https://") ||
    relPath.startsWith("/avatars/")
  ) {
    return relPath;
  }
  return `${API_URL}${relPath}`;
}

export function formatDuration(seconds: number): string {
  if (!seconds || Number.isNaN(seconds)) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export interface User {
  id: string;
  email: string;
  username: string;
  role: "USER" | "ADMIN";
  avatarColor: string;
  avatarPath?: string | null;
  bio?: string;
  createdAt?: string;
}

export interface Video {
  id: string;
  title: string;
  description: string;
  type: "MOVIE" | "SHORT_CLIP" | "EPISODE";
  genres: string[];
  tags: string[];
  releaseYear: number | null;
  seriesId: string | null;
  series?: { id: string; title: string; episodes?: Video[] } | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  hlsMasterPath: string | null;
  signedStreamUrl?: string | null;
  thumbnailPath: string | null;
  durationSec: number;
  sourceWidth: number | null;
  sourceHeight: number | null;
  availableQualities: string[];
  status: "QUEUED" | "PROCESSING" | "READY" | "FAILED";
  transcodeProgress: number;
  transcodeError: string | null;
  views: number;
  isPublished: boolean;
  createdAt: string;
  _count?: { favorites?: number; watchHistory?: number };
}

export interface WatchHistoryItem {
  id: string;
  videoId: string;
  progressSec: number;
  durationSec: number;
  completed: boolean;
  lastWatchedAt: string;
  video: Video;
}

export async function apiFetch<T = unknown>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const token = typeof window !== "undefined" ? localStorage.getItem("streamv_token") : null;
  if (token && !headers["Authorization"]) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
    credentials: "include",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}
