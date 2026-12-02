#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APT_UPDATED=0

SUDO=""
if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
fi

apt_update_once() {
  if [ "$APT_UPDATED" -eq 0 ] && command -v apt-get >/dev/null 2>&1; then
    echo "[INSTALL] Running apt-get update..."
    $SUDO apt-get update -y
    APT_UPDATED=1
  fi
}

echo "=================================================="
echo "  QuorixStream Pre-Flight Dependency Check"
echo "=================================================="

# 1. Check Node.js (>= 20)
NEED_NODE=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed 's/v//' | cut -d. -f1)"
  if [ "$NODE_MAJOR" -ge 20 ]; then
    echo "[OK] Node.js $(node -v) already installed"
  else
    echo "[UPGRADE] Node.js $(node -v) is older than v20 — upgrading to Node 22 LTS"
    NEED_NODE=1
  fi
else
  echo "[MISSING] Node.js — installing Node 22 LTS"
  NEED_NODE=1
fi

if [ "$NEED_NODE" -eq 1 ]; then
  apt_update_once
  $SUDO apt-get install -y curl ca-certificates gnupg
  curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
  $SUDO apt-get install -y nodejs
  echo "[INSTALLED] Node.js $(node -v)"
fi

# 2. Check FFmpeg & ffprobe (required for multi-bitrate HLS + thumbnails + timeline sprites)
if command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1; then
  echo "[OK] FFmpeg already installed ($(ffmpeg -version | head -n 1))"
else
  echo "[MISSING] FFmpeg / ffprobe — installing..."
  apt_update_once
  $SUDO apt-get install -y ffmpeg
  echo "[INSTALLED] FFmpeg"
fi

# 3. Check PostgreSQL
if command -v psql >/dev/null 2>&1; then
  echo "[OK] PostgreSQL already installed ($(psql --version))"
else
  echo "[MISSING] PostgreSQL — installing..."
  apt_update_once
  $SUDO apt-get install -y postgresql postgresql-contrib
  $SUDO systemctl enable --now postgresql || true
  echo "[INSTALLED] PostgreSQL"
fi

# 4. Check Redis (optional cache & rate-limiter)
if command -v redis-server >/dev/null 2>&1 || command -v redis-cli >/dev/null 2>&1; then
  echo "[OK] Redis already installed"
else
  echo "[MISSING] Redis — installing..."
  apt_update_once
  $SUDO apt-get install -y redis-server
  $SUDO systemctl enable --now redis-server || true
  echo "[INSTALLED] Redis"
fi

# 5. Check Nginx
if command -v nginx >/dev/null 2>&1; then
  echo "[OK] Nginx already installed ($(nginx -v 2>&1))"
else
  echo "[MISSING] Nginx — installing..."
  apt_update_once
  $SUDO apt-get install -y nginx
  $SUDO systemctl enable --now nginx || true
  echo "[INSTALLED] Nginx"
fi

# 6. Check PM2
if command -v pm2 >/dev/null 2>&1; then
  echo "[OK] PM2 already installed (v$(pm2 -v))"
else
  echo "[MISSING] PM2 — installing globally via npm..."
  $SUDO npm install -g pm2
  echo "[INSTALLED] PM2"
fi

# 7. Ensure environment files exist (never overwrite existing production secrets!)
if [ ! -f "$ROOT_DIR/server/.env" ]; then
  echo "[SETUP] Creating server/.env from server/.env.example..."
  cp "$ROOT_DIR/server/.env.example" "$ROOT_DIR/server/.env"
  if command -v openssl >/dev/null 2>&1; then
    RAND_SECRET="$(openssl rand -hex 32)"
    sed -i "s|REPLACE_WITH_64_CHAR_RANDOM_HEX_SECRET|$RAND_SECRET|g" "$ROOT_DIR/server/.env"
  fi
  echo "[ACTION NEEDED] Please review $ROOT_DIR/server/.env (DATABASE_URL, CLIENT_URL, STORAGE_DIR)."
else
  echo "[OK] server/.env already exists"
fi

if [ ! -f "$ROOT_DIR/web/.env.production" ] && [ ! -f "$ROOT_DIR/web/.env.local" ]; then
  echo "[SETUP] Creating web/.env.production from web/.env.example (same-origin API)..."
  cp "$ROOT_DIR/web/.env.example" "$ROOT_DIR/web/.env.production"
else
  echo "[OK] web environment file already exists"
fi

mkdir -p "$ROOT_DIR/logs" "$ROOT_DIR/storage/uploads" "$ROOT_DIR/storage/hls" "$ROOT_DIR/storage/thumbnails" "$ROOT_DIR/storage/keys"

echo "=================================================="
echo "  All required dependencies are ready!"
echo "=================================================="
