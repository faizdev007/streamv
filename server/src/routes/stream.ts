import { Router } from "express";
import fs from "fs";
import path from "path";
import { storagePaths } from "../config";
import { verifySameSiteReferer, verifyStreamToken } from "../services/streamSecurity";

const router = Router();

const SAFE_ID = /^[a-zA-Z0-9_-]+$/;
const SAFE_QUALITY = /^(360p|480p|720p|1080p|1440p|2160p)$/;
const SAFE_SEGMENT = /^seg_\d{4}\.ts$/;

function rejectUnauthorized(res: import("express").Response) {
  res.status(403).json({ error: "Stream access denied or expired" });
}

function setNoDownloadHeaders(res: import("express").Response) {
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
}

// Signed master HLS manifest
router.get("/:videoId/master.m3u8", (req, res) => {
  const videoId = String(req.params.videoId);
  if (!SAFE_ID.test(videoId)) return rejectUnauthorized(res);
  if (!verifySameSiteReferer(req) || !verifyStreamToken(videoId, req)) {
    return rejectUnauthorized(res);
  }

  const masterPath = path.join(storagePaths.hls, videoId, "master.m3u8");
  if (!fs.existsSync(masterPath)) {
    res.status(404).json({ error: "Stream not found" });
    return;
  }

  const st = encodeURIComponent(String(req.query.st));
  const exp = encodeURIComponent(String(req.query.exp));

  const raw = fs.readFileSync(masterPath, "utf-8");
  const rewritten = raw
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith("#") && trimmed.endsWith(".m3u8")) {
        return `/api/stream/${videoId}/${trimmed}?st=${st}&exp=${exp}`;
      }
      return line;
    })
    .join("\n");

  setNoDownloadHeaders(res);
  res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.send(rewritten);
});

// Signed AES-128 decryption key (never cached, bound to short-lived stream token)
router.get("/:videoId/key", (req, res) => {
  const videoId = String(req.params.videoId);
  if (!SAFE_ID.test(videoId)) return rejectUnauthorized(res);
  if (!verifySameSiteReferer(req) || !verifyStreamToken(videoId, req)) {
    return rejectUnauthorized(res);
  }

  const keyPath = path.join(storagePaths.keys, `${videoId}.key`);
  if (!fs.existsSync(keyPath)) {
    res.status(404).json({ error: "Key not found" });
    return;
  }

  setNoDownloadHeaders(res);
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.sendFile(path.resolve(keyPath));
});

// Timeline preview metadata & sprite sheet (loaded alongside master.m3u8)
router.get("/:videoId/preview_meta.json", (req, res) => {
  const videoId = String(req.params.videoId);
  if (!SAFE_ID.test(videoId)) return rejectUnauthorized(res);

  const metaPath = path.join(storagePaths.hls, videoId, "preview_meta.json");
  if (!fs.existsSync(metaPath)) {
    res.status(404).json({ error: "Preview metadata not found" });
    return;
  }

  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
    meta.spriteUrl = `/api/stream/${videoId}/preview_sprite.jpg`;
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.json(meta);
  } catch {
    res.status(500).json({ error: "Invalid preview metadata" });
  }
});

router.get("/:videoId/preview_sprite.jpg", (req, res) => {
  const videoId = String(req.params.videoId);
  if (!SAFE_ID.test(videoId)) return rejectUnauthorized(res);

  const spritePath = path.join(storagePaths.hls, videoId, "preview_sprite.jpg");
  if (!fs.existsSync(spritePath)) {
    res.status(404).json({ error: "Preview sprite not found" });
    return;
  }

  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.sendFile(path.resolve(spritePath));
});

// Signed per-quality variant playlist
router.get("/:videoId/:quality/index.m3u8", (req, res) => {
  const videoId = String(req.params.videoId);
  const quality = String(req.params.quality);
  if (!SAFE_ID.test(videoId) || !SAFE_QUALITY.test(quality)) return rejectUnauthorized(res);
  if (!verifySameSiteReferer(req) || !verifyStreamToken(videoId, req)) {
    return rejectUnauthorized(res);
  }

  const playlistPath = path.join(storagePaths.hls, videoId, quality, "index.m3u8");
  if (!fs.existsSync(playlistPath)) {
    res.status(404).json({ error: "Quality playlist not found" });
    return;
  }

  const st = encodeURIComponent(String(req.query.st));
  const exp = encodeURIComponent(String(req.query.exp));

  const raw = fs.readFileSync(playlistPath, "utf-8");
  const rewritten = raw
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("#EXT-X-KEY:")) {
        return trimmed.replace(
          /URI="[^"]*"/,
          `URI="/api/stream/${videoId}/key?st=${st}&exp=${exp}"`
        );
      }
      if (trimmed && !trimmed.startsWith("#") && trimmed.endsWith(".ts")) {
        return `/api/stream/${videoId}/${quality}/${trimmed}?st=${st}&exp=${exp}`;
      }
      return line;
    })
    .join("\n");

  setNoDownloadHeaders(res);
  res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.send(rewritten);
});

// Signed encrypted HLS .ts segment
router.get("/:videoId/:quality/:segment", (req, res) => {
  const videoId = String(req.params.videoId);
  const quality = String(req.params.quality);
  const segment = String(req.params.segment);

  if (!SAFE_ID.test(videoId) || !SAFE_QUALITY.test(quality) || !SAFE_SEGMENT.test(segment)) {
    return rejectUnauthorized(res);
  }
  if (!verifySameSiteReferer(req) || !verifyStreamToken(videoId, req)) {
    return rejectUnauthorized(res);
  }

  const segPath = path.join(storagePaths.hls, videoId, quality, segment);
  if (!fs.existsSync(segPath)) {
    res.status(404).json({ error: "Segment not found" });
    return;
  }

  setNoDownloadHeaders(res);
  res.setHeader("Content-Type", "video/mp2t");
  res.setHeader("Cache-Control", "private, max-age=300");
  res.sendFile(path.resolve(segPath));
});

export default router;
