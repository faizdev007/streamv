"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { io } from "socket.io-client";
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Pause,
  Play,
  RotateCcw,
  Loader2,
  ExternalLink,
  Cpu,
  HardDrive,
} from "lucide-react";
import { API_URL, apiFetch, formatDuration } from "@/lib/api";
import {
  ClientCompressionPlan,
  ClientVideoMetadata,
  evaluateClientCompression,
  formatBytes,
  formatEta,
  getFileFingerprint,
  inspectBrowserVideo,
} from "@/lib/videoUploadUtils";

type UploadStage =
  | "idle"
  | "inspecting"
  | "ready"
  | "uploading"
  | "paused"
  | "verifying"
  | "processing"
  | "completed"
  | "error";

interface UploadConfig {
  maxUploadSizeMb: number;
  targetUploadSizeMb: number;
  chunkSizeMb: number;
  chunkSizeBytes: number;
  uploadConcurrency: number;
  uploadMaxRetries: number;
  audioBitrate: string;
  nvencAvailable: boolean;
}

interface SeriesOption {
  id: string;
  title: string;
}

interface ChunkedUploaderProps {
  seriesList: SeriesOption[];
  onUploadComplete: () => void;
}

const RESUME_STORAGE_KEY = "quorix_active_chunk_upload";

export function ChunkedUploader({ seriesList, onUploadComplete }: ChunkedUploaderProps) {
  const [cfg, setCfg] = useState<UploadConfig>({
    maxUploadSizeMb: 10240,
    targetUploadSizeMb: 95,
    chunkSizeMb: 8,
    chunkSizeBytes: 8 * 1024 * 1024,
    uploadConcurrency: 3,
    uploadMaxRetries: 3,
    audioBitrate: "96k",
    nvencAvailable: false,
  });

  // Metadata fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<"MOVIE" | "SHORT_CLIP" | "EPISODE">("MOVIE");
  const [genres, setGenres] = useState("Action, Sci-Fi");
  const [tags, setTags] = useState("");
  const [releaseYear, setReleaseYear] = useState(String(new Date().getFullYear()));
  const [seriesId, setSeriesId] = useState("");
  const [seasonNumber, setSeasonNumber] = useState("1");
  const [episodeNumber, setEpisodeNumber] = useState("1");
  const [thumbFile, setThumbFile] = useState<File | null>(null);

  // Selected video & inspection
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoMeta, setVideoMeta] = useState<ClientVideoMetadata | null>(null);
  const [compressionPlan, setCompressionPlan] = useState<ClientCompressionPlan | null>(null);
  const [stage, setStage] = useState<UploadStage>("idle");
  const [errorMsg, setErrorMsg] = useState("");

  // Active chunk upload state
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [totalChunks, setTotalChunks] = useState(0);
  const [completedChunks, setCompletedChunks] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [speedBps, setSpeedBps] = useState(0);
  const [etaSec, setEtaSec] = useState(0);

  // Server processing stage
  const [createdVideoId, setCreatedVideoId] = useState<string | null>(null);
  const [processingPct, setProcessingPct] = useState(0);
  const [processingLabel, setProcessingLabel] = useState("Queued for HLS generation");

  const pausedRef = useRef(false);
  const cancelledRef = useRef(false);
  const activeControllersRef = useRef<Set<AbortController>>(new Set());

  useEffect(() => {
    apiFetch<UploadConfig>("/api/admin/uploads/config")
      .then(setCfg)
      .catch(() => {});
  }, []);

  // Listen to live FFmpeg HLS transcode updates for the newly uploaded video
  useEffect(() => {
    if (!createdVideoId) return;
    const socket = io(API_URL || undefined, { withCredentials: true });
    socket.on("transcode:update", (ev) => {
      if (ev.videoId !== createdVideoId) return;
      if (typeof ev.transcodeProgress === "number") {
        setProcessingPct(ev.transcodeProgress);
      }
      if (ev.processingStage) {
        const labels: Record<string, string> = {
          QUEUED: "Queued for server processing...",
          INSPECTING: "Inspecting video streams with FFprobe...",
          GENERATING_HLS: "Generating adaptive HLS streams...",
          GENERATING_SPRITE: "Generating timeline preview frames...",
          READY: "Completed & ready to stream!",
          FAILED: "Processing failed",
        };
        setProcessingLabel(labels[ev.processingStage] || ev.processingStage);
      }
      if (ev.status === "READY") {
        setStage("completed");
        setProcessingPct(100);
        onUploadComplete();
      } else if (ev.status === "FAILED") {
        setStage("error");
        setErrorMsg(ev.transcodeError || "Server FFmpeg processing failed");
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [createdVideoId, onUploadComplete]);

  const handleFileSelect = async (file: File | null) => {
    setErrorMsg("");
    setVideoFile(file);
    setVideoMeta(null);
    setCompressionPlan(null);
    setUploadId(null);
    setCreatedVideoId(null);
    setCompletedChunks(0);
    setUploadedBytes(0);

    if (!file) {
      setStage("idle");
      return;
    }

    const maxBytes = cfg.maxUploadSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      setStage("error");
      setErrorMsg(`File exceeds maximum upload limit of ${cfg.maxUploadSizeMb} MB.`);
      return;
    }

    if (!title) {
      setTitle(file.name.replace(/\.[^.]+$/, ""));
    }

    setStage("inspecting");
    const meta = await inspectBrowserVideo(file);
    setVideoMeta(meta);
    const plan = evaluateClientCompression(meta, cfg.targetUploadSizeMb, 96, false);
    setCompressionPlan(plan);
    setStage("ready");
  };

  const uploadSingleChunk = async (
    activeUploadId: string,
    file: File,
    chunkSize: number,
    chunkIndex: number
  ): Promise<number> => {
    const start = chunkIndex * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const blob = file.slice(start, end);
    const token = typeof window !== "undefined" ? localStorage.getItem("streamv_token") : null;

    let attempt = 0;
    while (attempt < cfg.uploadMaxRetries) {
      if (cancelledRef.current || pausedRef.current) {
        throw new Error(cancelledRef.current ? "CANCELLED" : "PAUSED");
      }
      attempt++;
      const controller = new AbortController();
      activeControllersRef.current.add(controller);

      try {
        const res = await fetch(
          `${API_URL}/api/admin/uploads/${activeUploadId}/chunk/${chunkIndex}`,
          {
            method: "PUT",
            credentials: "include",
            headers: {
              "Content-Type": "application/octet-stream",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: blob,
            signal: controller.signal,
          }
        );

        activeControllersRef.current.delete(controller);
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || `Chunk ${chunkIndex} failed (${res.status})`);
        }
        return blob.size;
      } catch (err) {
        activeControllersRef.current.delete(controller);
        if (cancelledRef.current) throw new Error("CANCELLED");
        if (pausedRef.current) throw new Error("PAUSED");
        if (attempt >= cfg.uploadMaxRetries) throw err;
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
    return 0;
  };

  const runChunkedUpload = async (resumeExisting = false) => {
    if (!videoFile) return;
    setErrorMsg("");
    pausedRef.current = false;
    cancelledRef.current = false;
    setStage("uploading");

    try {
      let activeUploadId = uploadId;
      let chunkSize = cfg.chunkSizeBytes;
      let chunksCount = Math.ceil(videoFile.size / chunkSize);
      let missingChunks: number[] = Array.from({ length: chunksCount }, (_, i) => i);
      let alreadyUploadedBytes = 0;

      // Check localStorage for resumable session matching this exact file
      if (!activeUploadId && resumeExisting) {
        try {
          const saved = JSON.parse(localStorage.getItem(RESUME_STORAGE_KEY) || "null");
          if (saved && saved.fingerprint === getFileFingerprint(videoFile)) {
            activeUploadId = saved.uploadId;
          }
        } catch {
          // ignore
        }
      }

      if (activeUploadId) {
        const status = await apiFetch<{
          uploadId: string;
          chunkSize: number;
          totalChunks: number;
          missingChunks: number[];
          receivedChunks: number[];
          uploadedBytes: number;
        }>(`/api/admin/uploads/${activeUploadId}/status`);
        chunkSize = status.chunkSize;
        chunksCount = status.totalChunks;
        missingChunks = status.missingChunks;
        alreadyUploadedBytes = status.uploadedBytes;
        setCompletedChunks(status.receivedChunks.length);
        setUploadedBytes(status.uploadedBytes);
      } else {
        // Initialize new resumable upload session
        const fd = new FormData();
        fd.append("filename", videoFile.name);
        fd.append("mimeType", videoFile.type || "video/mp4");
        fd.append("fileSize", String(videoFile.size));
        fd.append("originalFileSize", String(videoFile.size));
        fd.append("chunkSize", String(chunkSize));
        fd.append("title", title || videoFile.name);
        fd.append("description", description);
        fd.append("type", type);
        fd.append("genres", genres);
        fd.append("tags", tags);
        if (releaseYear) fd.append("releaseYear", releaseYear);
        if (type === "EPISODE" && seriesId) {
          fd.append("seriesId", seriesId);
          fd.append("seasonNumber", seasonNumber);
          fd.append("episodeNumber", episodeNumber);
        }
        if (thumbFile) fd.append("thumbnail", thumbFile);

        const initRes = await apiFetch<{
          uploadId: string;
          chunkSize: number;
          totalChunks: number;
        }>("/api/admin/uploads/init", { method: "POST", body: fd });

        activeUploadId = initRes.uploadId;
        chunkSize = initRes.chunkSize;
        chunksCount = initRes.totalChunks;
        missingChunks = Array.from({ length: chunksCount }, (_, i) => i);
        setUploadId(activeUploadId);
        localStorage.setItem(
          RESUME_STORAGE_KEY,
          JSON.stringify({ uploadId: activeUploadId, fingerprint: getFileFingerprint(videoFile) })
        );
      }

      setTotalChunks(chunksCount);

      // Concurrent chunk upload pool (default 3 parallel chunks)
      let cursor = 0;
      let sessionBytesSent = 0;
      const startedAt = Date.now();
      let doneCount = chunksCount - missingChunks.length;
      let totalUploadedNow = alreadyUploadedBytes;

      const worker = async () => {
        while (cursor < missingChunks.length) {
          if (pausedRef.current || cancelledRef.current) return;
          const idx = missingChunks[cursor++];
          const bytes = await uploadSingleChunk(activeUploadId!, videoFile, chunkSize, idx);
          doneCount++;
          sessionBytesSent += bytes;
          totalUploadedNow += bytes;

          const elapsedSec = Math.max(0.25, (Date.now() - startedAt) / 1000);
          const bps = sessionBytesSent / elapsedSec;
          const remainingBytes = Math.max(0, videoFile.size - totalUploadedNow);

          setCompletedChunks(doneCount);
          setUploadedBytes(totalUploadedNow);
          setSpeedBps(bps);
          setEtaSec(bps > 0 ? remainingBytes / bps : 0);
        }
      };

      const concurrency = Math.min(cfg.uploadConcurrency, Math.max(1, missingChunks.length));
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (cancelledRef.current) return;
      if (pausedRef.current) {
        setStage("paused");
        return;
      }

      // Stage 5: Verify & assemble chunks on server + ffprobe validation
      setStage("verifying");
      const completeRes = await apiFetch<{ video: { id: string } }>(
        `/api/admin/uploads/${activeUploadId}/complete`,
        { method: "POST" }
      );

      localStorage.removeItem(RESUME_STORAGE_KEY);
      setCreatedVideoId(completeRes.video.id);
      setProcessingPct(2);
      setProcessingLabel("Queued for adaptive HLS processing...");
      setStage("processing");
      onUploadComplete();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      if (msg === "PAUSED") {
        setStage("paused");
        return;
      }
      if (msg === "CANCELLED") {
        setStage("ready");
        return;
      }
      setStage("error");
      setErrorMsg(msg);
    }
  };

  const handlePause = () => {
    pausedRef.current = true;
    activeControllersRef.current.forEach((c) => c.abort());
    activeControllersRef.current.clear();
    setStage("paused");
  };

  const handleCancel = async () => {
    cancelledRef.current = true;
    activeControllersRef.current.forEach((c) => c.abort());
    activeControllersRef.current.clear();
    if (uploadId) {
      await apiFetch(`/api/admin/uploads/${uploadId}`, { method: "DELETE" }).catch(() => {});
    }
    localStorage.removeItem(RESUME_STORAGE_KEY);
    setUploadId(null);
    setCompletedChunks(0);
    setUploadedBytes(0);
    setStage(videoFile ? "ready" : "idle");
  };

  const uploadPct =
    videoFile && videoFile.size > 0
      ? Math.min(100, Math.round((uploadedBytes / videoFile.size) * 100))
      : 0;

  return (
    <div className="space-y-5 rounded-3xl border border-zinc-800 bg-zinc-900/60 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-white">Upload Video (Resumable Chunked)</h1>
          <p className="text-xs text-zinc-400">
            Cloudflare-safe {cfg.chunkSizeMb} MB chunks • {cfg.uploadConcurrency}x parallel upload •
            Auto-retry &amp; resume • Up to {Math.round(cfg.maxUploadSizeMb / 1024)} GB
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-800 px-2.5 py-1 font-medium text-zinc-300">
            <Cpu className="h-3.5 w-3.5 text-fuchsia-400" />
            {cfg.nvencAvailable ? "GPU NVENC Active" : "CPU libx264 + Stream Copy"}
          </span>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{errorMsg}</div>
        </div>
      )}

      {/* Video Metadata Form */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-300">Title *</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Neon Horizon"
            disabled={stage === "uploading" || stage === "verifying"}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500 disabled:opacity-60"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Category</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as "MOVIE" | "SHORT_CLIP" | "EPISODE")}
              disabled={stage === "uploading" || stage === "verifying"}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
            >
              <option value="MOVIE">Movie</option>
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
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Synopsis or notes about this video..."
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
            placeholder="action, hd, thriller"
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
            Video File * (MP4, MKV, MOV, WebM — up to {Math.round(cfg.maxUploadSizeMb / 1024)} GB)
          </label>
          <input
            type="file"
            accept="video/*,.mkv,.mp4,.mov,.webm,.avi"
            disabled={stage === "uploading" || stage === "verifying"}
            onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-2 text-xs text-zinc-300 file:mr-3 file:rounded-lg file:border-0 file:bg-fuchsia-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-300">
            Custom Thumbnail (Optional — auto-generated if empty)
          </label>
          <input
            type="file"
            accept="image/*"
            disabled={stage === "uploading" || stage === "verifying"}
            onChange={(e) => setThumbFile(e.target.files?.[0] || null)}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-2 text-xs text-zinc-300 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-zinc-200"
          />
        </div>
      </div>

      {/* Inspection Summary & Compression Analysis */}
      {videoFile && videoMeta && compressionPlan && (
        <div className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold text-white">
              <HardDrive className="h-4 w-4 text-cyan-400" />
              {videoFile.name}
            </span>
            <div className="flex flex-wrap gap-3 text-zinc-400">
              <span>Size: <strong className="text-zinc-200">{formatBytes(videoFile.size)}</strong></span>
              {videoMeta.width > 0 && (
                <span>Resolution: <strong className="text-zinc-200">{videoMeta.width}×{videoMeta.height}</strong></span>
              )}
              {videoMeta.durationSec > 0 && (
                <span>Duration: <strong className="text-zinc-200">{formatDuration(videoMeta.durationSec)}</strong></span>
              )}
              <span>Chunks: <strong className="text-zinc-200">{Math.ceil(videoFile.size / cfg.chunkSizeBytes)} × {cfg.chunkSizeMb} MB</strong></span>
            </div>
          </div>

          <p className="text-zinc-400">{compressionPlan.reason}</p>

          {(compressionPlan.qualityWarning || compressionPlan.browserMemoryNote) && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{compressionPlan.qualityWarning || compressionPlan.browserMemoryNote}</span>
            </div>
          )}
        </div>
      )}

      {/* Stage 4: Live Chunked Upload Progress */}
      {(stage === "uploading" || stage === "paused" || stage === "verifying") && videoFile && (
        <div className="space-y-2 rounded-2xl border border-fuchsia-500/30 bg-zinc-950/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-fuchsia-300">
              {stage === "verifying"
                ? "Verifying assembled file & running FFprobe validation..."
                : stage === "paused"
                  ? `Upload paused (${completedChunks}/${totalChunks} chunks saved)`
                  : `Uploading chunk ${completedChunks}/${totalChunks} (${uploadPct}%)`}
            </span>
            <span className="tabular-nums text-zinc-400">
              {formatBytes(uploadedBytes)} / {formatBytes(videoFile.size)}
              {stage === "uploading" && speedBps > 0 && (
                <> • {formatBytes(speedBps)}/s • ETA {formatEta(etaSec)}</>
              )}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-all duration-200"
              style={{ width: `${stage === "verifying" ? 100 : uploadPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Stage 6-8: Honest Server Processing & HLS Progress */}
      {(stage === "processing" || stage === "completed") && (
        <div className="space-y-2 rounded-2xl border border-emerald-500/30 bg-zinc-950/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-emerald-300">
              {stage === "completed" ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              {processingLabel}
            </span>
            <span className="font-bold tabular-nums text-white">{processingPct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${processingPct}%` }}
            />
          </div>
          {stage === "completed" && createdVideoId && (
            <div className="pt-1">
              <Link
                href={`/watch/${createdVideoId}`}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-fuchsia-400 hover:underline"
              >
                Watch Video Now <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5">
        {(stage === "idle" || stage === "ready" || stage === "completed") && (
          <button
            type="button"
            disabled={!videoFile || !title.trim()}
            onClick={() => runChunkedUpload(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-fuchsia-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-fuchsia-600/20 transition hover:bg-fuchsia-500 disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            Start Resumable Upload
          </button>
        )}

        {stage === "uploading" && (
          <button
            type="button"
            onClick={handlePause}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-bold text-white hover:bg-zinc-700"
          >
            <Pause className="h-4 w-4" />
            Pause
          </button>
        )}

        {(stage === "paused" || stage === "error") && videoFile && (
          <button
            type="button"
            onClick={() => runChunkedUpload(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 px-5 py-2 text-xs font-bold text-white hover:bg-fuchsia-500"
          >
            {stage === "error" ? <RotateCcw className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {stage === "error" ? "Retry Failed Chunks" : "Resume Upload"}
          </button>
        )}

        {(stage === "uploading" || stage === "paused" || stage === "error") && (
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20"
          >
            <XCircle className="h-4 w-4" />
            Cancel Upload
          </button>
        )}
      </div>
    </div>
  );
}
