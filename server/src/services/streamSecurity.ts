import crypto from "crypto";
import { Request } from "express";
import { config } from "../config";

const STREAM_TOKEN_TTL_SEC = 15 * 60; // 15 minutes

function getClientFingerprint(req: Request): string {
  const ua = req.headers["user-agent"] || "";
  return crypto.createHash("sha256").update(ua).digest("hex").slice(0, 16);
}

/**
 * Generates a short-lived HMAC-SHA256 signed token bound to videoId + browser UA + expiry.
 * Prevents sharing raw stream URLs or downloading segments externally.
 */
export function signStreamToken(videoId: string, req: Request, ttlSec = STREAM_TOKEN_TTL_SEC) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const fp = getClientFingerprint(req);
  const payload = `${videoId}:${exp}:${fp}`;
  const sig = crypto
    .createHmac("sha256", `${config.jwtSecret}:stream`)
    .update(payload)
    .digest("base64url");
  return { token: sig, exp };
}

export function verifyStreamToken(videoId: string, req: Request): boolean {
  const token = typeof req.query.st === "string" ? req.query.st : "";
  const exp = Number(req.query.exp) || 0;
  if (!token || !exp) return false;
  if (Math.floor(Date.now() / 1000) > exp) return false;

  const fp = getClientFingerprint(req);
  const payload = `${videoId}:${exp}:${fp}`;
  const expected = crypto
    .createHmac("sha256", `${config.jwtSecret}:stream`)
    .update(payload)
    .digest("base64url");

  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}

/**
 * Blocks hotlinking / direct curl / download-manager scraping by verifying Referer or Origin
 * when present (or requiring it in production).
 */
export function verifySameSiteReferer(req: Request): boolean {
  const referer = req.headers.referer || req.headers.origin || "";
  if (!referer) {
    // Block direct address-bar/curl downloads in production
    return !config.isProd;
  }

  const allowed = config.clientUrl
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  // Always allow localhost in development
  if (!config.isProd && (referer.includes("localhost") || referer.includes("127.0.0.1"))) {
    return true;
  }

  const host = req.headers.host || "";
  if (host && referer.includes(host)) {
    return true;
  }

  return allowed.some((origin) => referer.startsWith(origin));
}

export function buildSignedMasterUrl(videoId: string, req: Request): string {
  const { token, exp } = signStreamToken(videoId, req);
  return `/api/stream/${videoId}/master.m3u8?st=${encodeURIComponent(token)}&exp=${exp}`;
}
