#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "========================================="
echo "  StreamV Production Deployment Script"
echo "========================================="

# 1. Verify required system dependencies
for cmd in node npm ffmpeg ffprobe psql; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "[ERROR] Missing required command: $cmd"
    exit 1
  fi
done

if [ ! -f "$ROOT_DIR/server/.env" ]; then
  echo "[ERROR] server/.env not found!"
  echo "Copy server/.env.example to server/.env and fill in DATABASE_URL, JWT_SECRET, CLIENT_URL, STORAGE_DIR."
  exit 1
fi

if [ ! -f "$ROOT_DIR/web/.env.production" ] && [ ! -f "$ROOT_DIR/web/.env.local" ]; then
  echo "[INFO] Creating web/.env.production with same-origin API (NEXT_PUBLIC_API_URL=\"\")"
  cp "$ROOT_DIR/web/.env.example" "$ROOT_DIR/web/.env.production"
fi

mkdir -p "$ROOT_DIR/logs"

echo "[1/5] Installing dependencies..."
npm ci --prefix server 2>/dev/null || npm install --prefix server
npm ci --prefix web 2>/dev/null || npm install --prefix web

echo "[2/5] Generating Prisma client & syncing PostgreSQL schema..."
npm run db:generate --prefix server
npm run db:push --prefix server

echo "[3/5] Building backend (TypeScript)..."
npm run build --prefix server

echo "[4/5] Building frontend (Next.js production bundle)..."
npm run build --prefix web

echo "[5/5] Starting / reloading services..."
if command -v pm2 >/dev/null 2>&1; then
  pm2 startOrReload "$ROOT_DIR/ecosystem.config.cjs" --update-env
  pm2 save
  echo ""
  echo "[DONE] StreamV is running under PM2!"
  pm2 status
else
  echo ""
  echo "[DONE] Build complete! Start with PM2 (recommended) or systemd:"
  echo "  npm install -g pm2 && pm2 start ecosystem.config.cjs && pm2 save"
fi
