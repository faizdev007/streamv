# Deploying StreamV to a Linux Server (Ubuntu / Debian)

This guide deploys **StreamV** on any Linux VPS or dedicated server with **100% free open-source software** (Node.js, PostgreSQL, FFmpeg, Nginx, PM2, and free Let's Encrypt HTTPS).

---

## 1. Install Server Prerequisites

```bash
sudo apt update
sudo apt install -y curl git ffmpeg postgresql nginx certbot python3-certbot-nginx

# Install Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Install PM2 process manager globally
sudo npm install -g pm2
```

---

## 2. Create PostgreSQL Database

```bash
sudo -u postgres psql -c "CREATE USER streamv WITH PASSWORD 'CHOOSE_A_STRONG_PASSWORD' CREATEDB;"
sudo -u postgres psql -c "CREATE DATABASE streamv OWNER streamv;"
```

---

## 3. Copy Project & Configure Environment

Upload or clone this project to `/var/www/streamv`:

```bash
cd /var/www/streamv

# Backend production env
cp server/.env.example server/.env
nano server/.env
```

In `server/.env`, update:
- `DATABASE_URL` with your strong PostgreSQL password and port (`5432` on most servers)
- `REDIS_URL="redis://127.0.0.1:6379"` to enable Redis-backed catalog caching & anti-scraping rate limiting (falls back gracefully if omitted)
- `JWT_SECRET` — generate a random secret via `openssl rand -hex 32`
- `CLIENT_URL` — your domain (e.g. `https://stream.yourdomain.com`)
- `COOKIE_SECURE=true` (when using HTTPS)
- `STORAGE_DIR=/var/www/streamv/storage`

For the frontend (same-origin behind Nginx):
```bash
cp web/.env.example web/.env.production
```
*(Keep `NEXT_PUBLIC_API_URL=""` so all API, media, and WebSocket calls go through your single domain with zero CORS issues.)*

---

## 4. Run the Automated Deploy Script

```bash
chmod +x deploy/deploy.sh
./deploy/deploy.sh

# Seed the initial Admin account (first deploy only)
npm run db:seed --prefix server

# Enable PM2 auto-start on server reboot
pm2 startup
```

> **Important Security Step:** After your first login as `admin@streamv.local` / `admin123`, create a new personal account, promote it to **Admin** in `/admin` → **Users**, and delete the default seeded `admin@streamv.local` account.

---

## 5. Configure Nginx & Free HTTPS (Let's Encrypt)

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/streamv
sudo nano /etc/nginx/sites-available/streamv   # Replace stream.yourdomain.com & paths if needed

sudo ln -s /etc/nginx/sites-available/streamv /etc/nginx/sites-enabled/streamv
sudo nginx -t
sudo systemctl reload nginx

# Enable free automatic HTTPS
sudo certbot --nginx -d stream.yourdomain.com
```

---

## 6. Firewall (UFW)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

---

## Updating Later
Whenever you push changes to your server, simply run:
```bash
./deploy/deploy.sh
```
It installs dependencies, syncs PostgreSQL schema changes, rebuilds `server` and `web`, and zero-downtime reloads PM2!

---

## 7. Automatic Git Deployment (GitHub Actions)

This repository includes `.github/workflows/deploy.yml` and `deploy/setup-server.sh` for automatic CI/CD deployment on every push to `main`.

1. On GitHub, go to **Settings → Secrets and variables → Actions → New repository secret** and add:
   - `SERVER_HOST` — Your server's public IP or domain
   - `SERVER_USER` — SSH username (e.g., `ubuntu` or `root`)
   - `SERVER_SSH_KEY` — Private SSH key authorized on your server (`~/.ssh/authorized_keys`)
   - `SERVER_PORT` *(optional)* — SSH port (defaults to `22`)
   - `DEPLOY_PATH` *(optional)* — Target folder on your server (defaults to `/var/www/quorixstream`)
2. Push to `main` (or trigger **Actions → Deploy QuorixStream to Server → Run workflow**).
   - First, GitHub runs a clean build & type-check (`verify` job).
   - Then it connects to your server, runs `deploy/setup-server.sh` (which checks Node.js 22, FFmpeg, PostgreSQL, Redis, Nginx, and PM2 and **only installs what is missing**), runs `deploy/deploy.sh`, reloads PM2, and verifies `/api/health`.
