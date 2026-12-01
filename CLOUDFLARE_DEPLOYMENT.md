# Cloudflare Deployment Guide (`tmovies.online`)

TMOVIES runs 100% natively on **Cloudflare Workers + Static Assets + D1 + KV + Durable Objects** using `wrangler.toml`, `cloudflare/worker.ts`, `cloudflare/auth.ts`, `cloudflare/d1.ts`, `cloudflare/tmdb.ts`, `cloudflare/stream.ts`, `cloudflare/watch-party-do.ts`, and `migrations/0001_initial.sql`.

## 1. Prerequisites

- Paid Cloudflare Workers plan (recommended for Durable Objects SQLite, D1, KV, and full Direct Stream CPU limits).
- Cloudflare account with `tmovies.online` added to Cloudflare DNS.
- Wrangler CLI authenticated (`npx wrangler login`).

## 2. Provision Cloudflare D1 & KV

1. Create the D1 database:
   ```bash
   npx wrangler d1 create tmovies-db
   ```
   Copy the returned `database_id` into `wrangler.toml`.

2. Apply database migrations:
   ```bash
   npx wrangler d1 migrations apply tmovies-db --remote
   ```

3. Create the KV namespace for TMDB response caching:
   ```bash
   npx wrangler kv namespace create TMDB_CACHE
   ```
   Copy the returned `id` into `wrangler.toml`.

## 3. Configure Encrypted Secrets

Never commit secrets to git. Set them using Wrangler:

```bash
npx wrangler secret put TMDB_API_KEY
npx wrangler secret put ADMIN_PASSCODE
npx wrangler secret put SESSION_SECRET
```

## 4. Build and Deploy

```bash
npm run build
npx wrangler deploy
```

## 5. Connecting `tmovies.online` & `www.tmovies.online` in Cloudflare Dashboard

1. Open **Cloudflare Dashboard** -> select your zone **tmovies.online**.
2. Go to **Workers & Pages** -> select the deployed **`tmovies`** Worker -> **Settings** -> **Domains & Routes** -> **Add** -> **Custom Domain**.
3. Add **`tmovies.online`** and **`www.tmovies.online`** as Custom Domains. Cloudflare automatically provisions the exact DNS records and TLS certificates targeting your Worker.
4. Confirm in **SSL/TLS** -> **Overview** that encryption mode is **Full (strict)** and **Always Use HTTPS** is enabled.
5. `cloudflare/worker.ts` automatically redirects `https://www.tmovies.online/*` to the canonical `https://tmovies.online/*` with HTTP `301`.
