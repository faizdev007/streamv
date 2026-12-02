"use client";

import React, { useState } from "react";
import { X, Save, Image as ImageIcon, Loader2 } from "lucide-react";
import { apiFetch, mediaUrl, Video } from "@/lib/api";

interface SeriesOption {
  id: string;
  title: string;
}

interface EditVideoModalProps {
  video: Video;
  seriesList: SeriesOption[];
  onClose: () => void;
  onSaved: (updated: Video) => void;
}

export function EditVideoModal({ video, seriesList, onClose, onSaved }: EditVideoModalProps) {
  const [title, setTitle] = useState(video.title);
  const [description, setDescription] = useState(video.description || "");
  const [type, setType] = useState<"MOVIE" | "SHORT_CLIP" | "EPISODE">(video.type);
  const [genres, setGenres] = useState((video.genres || []).join(", "));
  const [tags, setTags] = useState((video.tags || []).join(", "));
  const [releaseYear, setReleaseYear] = useState(video.releaseYear ? String(video.releaseYear) : "");
  const [seriesId, setSeriesId] = useState(video.seriesId || "");
  const [seasonNumber, setSeasonNumber] = useState(
    video.seasonNumber ? String(video.seasonNumber) : "1"
  );
  const [episodeNumber, setEpisodeNumber] = useState(
    video.episodeNumber ? String(video.episodeNumber) : "1"
  );
  const [isPublished, setIsPublished] = useState(video.isPublished);
  const [newThumb, setNewThumb] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      let updated: Video;
      const metaRes = await apiFetch<{ video: Video }>(`/api/admin/videos/${video.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title,
          description,
          type,
          genres,
          tags,
          releaseYear: releaseYear ? Number(releaseYear) : null,
          seriesId: type === "EPISODE" && seriesId ? seriesId : null,
          seasonNumber: type === "EPISODE" ? Number(seasonNumber) || 1 : null,
          episodeNumber: type === "EPISODE" ? Number(episodeNumber) || 1 : null,
          isPublished,
        }),
      });
      updated = metaRes.video;

      if (newThumb) {
        const fd = new FormData();
        fd.append("thumbnail", newThumb);
        const thumbRes = await apiFetch<{ video: Video }>(
          `/api/admin/videos/${video.id}/thumbnail`,
          { method: "POST", body: fd }
        );
        updated = thumbRes.video;
      }

      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save changes");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between border-b border-zinc-800 pb-4">
          <div>
            <h2 className="text-lg font-bold text-white">Edit Video</h2>
            <p className="text-xs text-zinc-400">Update metadata, visibility, or thumbnail</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-300">Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Category</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as "MOVIE" | "SHORT_CLIP" | "EPISODE")}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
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
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-300">Description</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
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
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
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
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-fuchsia-500"
              />
            </div>

            {type === "EPISODE" && (
              <div className="grid grid-cols-3 gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 sm:col-span-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Series</label>
                  <select
                    value={seriesId}
                    onChange={(e) => setSeriesId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="">None</option>
                    {seriesList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Season</label>
                  <input
                    type="number"
                    min={1}
                    value={seasonNumber}
                    onChange={(e) => setSeasonNumber(e.target.value)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Episode</label>
                  <input
                    type="number"
                    min={1}
                    value={episodeNumber}
                    onChange={(e) => setEpisodeNumber(e.target.value)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-white"
                  />
                </div>
              </div>
            )}

            {/* Thumbnail Replacement */}
            <div className="flex items-center gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 sm:col-span-2">
              <div className="h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-zinc-950">
                {video.thumbnailPath ? (
                  <img
                    src={mediaUrl(video.thumbnailPath)}
                    alt={video.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-600">
                    <ImageIcon className="h-5 w-5" />
                  </div>
                )}
              </div>
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Replace Thumbnail (Optional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setNewThumb(e.target.files?.[0] || null)}
                  className="w-full text-xs text-zinc-400 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-zinc-200 hover:file:bg-zinc-700"
                />
              </div>
            </div>

            {/* Publish Toggle */}
            <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-zinc-800 bg-zinc-900/50 px-4 py-3 sm:col-span-2">
              <div>
                <p className="text-sm font-semibold text-white">Published (Visible to Viewers)</p>
                <p className="text-xs text-zinc-400">
                  Turn off to hide this video from the public catalog without deleting it.
                </p>
              </div>
              <input
                type="checkbox"
                checked={isPublished}
                onChange={(e) => setIsPublished(e.target.checked)}
                className="h-5 w-5 accent-fuchsia-600"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 px-5 py-2 text-xs font-bold text-white hover:bg-fuchsia-500 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
