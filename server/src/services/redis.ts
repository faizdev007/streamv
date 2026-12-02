import Redis from "ioredis";
import { Request, Response, NextFunction } from "express";

let redisClient: Redis | null = null;
let redisReady = false;

export function initRedis(): Redis | null {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    console.log("[Redis] REDIS_URL not set — using in-memory fallback (set REDIS_URL in .env on your server)");
    return null;
  }

  try {
    const client = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: false,
      retryStrategy(times) {
        if (times > 5) return null; // Stop retrying if unreachable so app stays healthy
        return Math.min(times * 300, 2000);
      },
    });

    client.on("ready", () => {
      redisReady = true;
      console.log("[Redis] Connected and ready");
    });

    client.on("error", (err) => {
      if (redisReady) {
        console.warn("[Redis] Connection error, falling back gracefully:", err.message);
      }
      redisReady = false;
    });

    client.on("end", () => {
      redisReady = false;
    });

    redisClient = client;
    return client;
  } catch (err) {
    console.warn("[Redis] Init failed, using in-memory fallback:", err);
    return null;
  }
}

export function isRedisReady(): boolean {
  return Boolean(redisClient && redisReady);
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    }
  }
}

// ---------- Cache Helpers (Redis with automatic in-memory fallback) ----------

const memoryCache = new Map<string, { value: string; expiresAt: number }>();

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (isRedisReady() && redisClient) {
    try {
      const raw = await redisClient.get(`streamv:${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      // fallback
    }
  }
  const hit = memoryCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return JSON.parse(hit.value) as T;
  }
  memoryCache.delete(key);
  return null;
}

export async function cacheSet(key: string, value: unknown, ttlSec = 30): Promise<void> {
  const serialized = JSON.stringify(value);
  if (isRedisReady() && redisClient) {
    try {
      await redisClient.set(`streamv:${key}`, serialized, "EX", ttlSec);
      return;
    } catch {
      // fallback
    }
  }
  memoryCache.set(key, { value: serialized, expiresAt: Date.now() + ttlSec * 1000 });
}

export async function cacheDel(key: string): Promise<void> {
  memoryCache.delete(key);
  if (isRedisReady() && redisClient) {
    try {
      await redisClient.del(`streamv:${key}`);
    } catch {
      // ignore
    }
  }
}

// ---------- Rate Limiter Middleware (Redis-backed with in-memory fallback) ----------

const memRateStore = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(options: {
  prefix: string;
  windowSec: number;
  max: number;
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `rl:${options.prefix}:${ip}`;

    if (isRedisReady() && redisClient) {
      try {
        const count = await redisClient.incr(key);
        if (count === 1) {
          await redisClient.expire(key, options.windowSec);
        }
        if (count > options.max) {
          res.status(429).json({ error: "Too many requests. Please try again shortly." });
          return;
        }
        next();
        return;
      } catch {
        // fall through to in-memory
      }
    }

    const now = Date.now();
    const entry = memRateStore.get(key);
    if (!entry || entry.resetAt <= now) {
      memRateStore.set(key, { count: 1, resetAt: now + options.windowSec * 1000 });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > options.max) {
      res.status(429).json({ error: "Too many requests. Please try again shortly." });
      return;
    }
    next();
  };
}
