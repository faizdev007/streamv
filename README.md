# StreamV — Self-Hosted Animation Streaming Platform

A 100% free, open-source, self-hosted animation movies, series, and short clips streaming platform powered by **Next.js**, **Node.js + Express + Socket.IO**, **FFmpeg (Adaptive Bitrate HLS)**, and **PostgreSQL (Prisma)**.

## Features
- **Adaptive Bitrate Streaming (HLS):** Every uploaded video is automatically transcoded by FFmpeg into multiple bitrates (`360p`, `480p`, `720p`, `1080p`) so viewers get smooth playback on any device and internet speed, with automatic switching + manual quality selector.
- **Admin Studio Dashboard (`/admin`):** Upload animation movies, short clips, or series episodes with real-time upload progress and live FFmpeg transcoding progress via Socket.IO.
- **User Accounts:** Register, sign in, and manage personal collections (`USER` & `ADMIN` roles).
- **Search & Discovery (`/search`):** Filter by title, series, description, category (`MOVIE`, `SHORT_CLIP`, `EPISODE`), genre, and sort order.
- **Favorites, Watch History & Share (`/library`):** Save favorites, auto-resume from last timestamp, track watched videos, and share direct or timestamped links.
- **Group Watch Party (`/parties`, `/party/<code>`):** Create a synced room for friends to watch movies or series episodes together with real-time play/pause/seek/speed sync, host controls, live chat, and emoji reactions.

## Quick Start
1. Ensure PostgreSQL is running on port `5433` with database `streamv` (configured in `server/.env`).
2. Start both the API server (`http://localhost:4000`) and Next.js frontend (`http://localhost:3000`):
   ```bash
   npm run dev
   ```
3. Open [http://localhost:3000](http://localhost:3000).

### Default Seeded Accounts
- **Admin:** `admin.stream@quorix.co.in` / `lifequorix007`
- **Viewer:** `faiz@streamv.co.in` / `viewer123`
# streamv
