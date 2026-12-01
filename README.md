# TMOVIES (`https://tmovies.online`)

A full-stack movie, TV series, and anime discovery and streaming platform built with React, TypeScript, Tailwind CSS, Express + WebSockets (local/Node runtime), and Cloudflare Workers + D1 + KV + Durable Objects (production edge deployment).

## Features

- **Homepage & Discovery**: Cinematic hero carousel, 6-provider metadata showcase (`Netflix`, `Disney+`, `Apple TV+`, `Prime Video`, `Max`, `Hulu`), Continue Watching, 2x2 spotlight grids, and categorized carousels.
- **Dedicated Browsing**: `/movies`, `/series`, `/tv`, `/anime`, `/trending`, and `/genres` with functional genre, year, rating, language, provider filtering, sorting, and pagination.
- **Rich Detail Pages**: `/movie/:id/:slug` and `/tv/:id/:slug` with full metadata, cast & crew credits, trailer modals, reviews, seasons & episode lists, recommendations, and similar titles.
- **Modular Video Player**: `/watch/movie/:id` and `/watch/tv/:id/:season/:episode` supporting HLS (`hls.js`), MP4, and DASH (`dashjs`), automatic source fallback, WebVTT & SRT subtitle parsing, quality/speed/audio settings, Lights Off, Theater mode, Picture-in-Picture, keyboard shortcuts, and TV Auto Next countdown.
- **Real-Time Watch Party**: Synchronized playback (`play`, `pause`, `seek`), participant list, and room chat powered by WebSockets (`ws` locally, Cloudflare Durable Objects in production).
- **Accounts & Guest Mode**: Optional user registration/login (`scrypt` password hashing + HMAC-SHA256 Bearer tokens) syncing watchlists, favorites, continue watching, viewing history, and preferences, alongside local browser persistence for guests.
- **Server-Authorized Admin Console (`/admin`)**: Dashboard analytics, hero slide overrides, provider toggles, authorized video source registry, announcements, error logs, and `TMDB_API_KEY` status.
- **SEO & PWA**: Server-side HTML meta tag injection for `/movie/:id/*` and `/tv/:id/*`, JSON-LD (`WebSite`, `Movie`, `TVSeries`, `FAQPage`), `/sitemap.xml`, `/robots.txt`, and installable PWA manifest + service worker.

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure server secrets:
   ```bash
   cp .env.example .env
   ```
   - `TMDB_API_KEY`: Your TMDB v3 API key or v4 Read Access Token (kept strictly on the server; when unset, TMOVIES runs with an honest local preview catalog).
   - `ADMIN_PASSCODE`: Password for `/admin` (if unset, `/admin` displays a one-time first-run setup form).
   - `SESSION_SECRET`: Strong random string for signing session tokens.
3. Start development server on port `3000`:
   ```bash
   npm run dev
   ```
4. Run unit tests and typecheck:
   ```bash
   npm test
   npm run lint
   npm run build
   ```
