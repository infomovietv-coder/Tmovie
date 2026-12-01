import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { resetSeedCacheForTests } from './d1';
import type { D1Database, D1PreparedStatement, Env } from './env';
import { validateWorkerUpstreamUrl } from './stream';
import { handleWorkerRequest } from './worker';

function createD1Adapter(sqlite: DatabaseSync): D1Database {
  const makeStmt = (query: string, boundValues: unknown[] = []): D1PreparedStatement => ({
    bind(...values: unknown[]) {
      return makeStmt(query, values);
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const row = sqlite.prepare(query).get(...boundValues) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    },
    async all<T = Record<string, unknown>>() {
      const rows = sqlite.prepare(query).all(...boundValues) as T[];
      return { results: rows, success: true, meta: { changes: 0 } };
    },
    async run() {
      const res = sqlite.prepare(query).run(...boundValues);
      return {
        success: true,
        meta: {
          changes: Number(res.changes || 0),
          last_row_id: Number(res.lastInsertRowid || 0),
        },
      };
    },
  });

  return {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch(statements: D1PreparedStatement[]) {
      const results = [];
      for (const stmt of statements) {
        const res = await stmt.run();
        results.push({ success: res.success, meta: res.meta });
      }
      return results;
    },
  };
}

function createTestEnv(): Env {
  resetSeedCacheForTests();
  const sqlite = new DatabaseSync(':memory:');
  const migrationSql = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8');
  sqlite.exec(migrationSql);

  const kvStore = new Map<string, string>();
  const sampleHtml = `<!doctype html><html><head>
    <title>TMOVIES</title>
    <meta name="description" content="Default" />
    <link rel="canonical" href="https://tmovies.online/" />
    <meta property="og:title" content="TMOVIES" />
    <meta property="og:description" content="Default" />
    <meta property="og:url" content="https://tmovies.online/" />
  </head><body><div id="root"></div></body></html>`;

  return {
    DB: createD1Adapter(sqlite),
    TMDB_CACHE: {
      async get(key, type) {
        const raw = kvStore.get(key);
        if (!raw) return null;
        return type === 'json' ? JSON.parse(raw) : raw;
      },
      async put(key, value) {
        kvStore.set(key, value);
      },
    },
    ASSETS: {
      async fetch(input) {
        const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const p = new URL(reqUrl).pathname;
        if (p === '/index.html') {
          return new Response(sampleHtml, { status: 200, headers: { 'Content-Type': 'text/html' } });
        }
        if (p === '/assets/app.js') {
          return new Response('console.log("ok")', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
        }
        if (p === '/test-media/subtitles/sr.srt') {
          return new Response('1\n00:00:01,000 --> 00:00:03,000\nZdravo\n', { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      },
    },
    WATCH_PARTY: {
      idFromName(name) {
        return name;
      },
      get() {
        return {
          async fetch() {
            return new Response('DO stub ok', { status: 200 });
          },
        };
      },
    },
    SESSION_SECRET: 'test-session-secret-0123456789abcdef',
    APP_URL: 'https://tmovies.online',
    CANONICAL_HOST: 'tmovies.online',
  };
}

test('Worker health, bootstrap seeding (incl. Vidora), catalog, and static/SEO routes work', async () => {
  const env = createTestEnv();

  const healthRes = await handleWorkerRequest(new Request('https://tmovies.online/api/health'), env);
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as { ok: boolean; runtime: string };
  assert.equal(health.ok, true);
  assert.equal(health.runtime, 'cloudflare-worker');

  const bootRes = await handleWorkerRequest(new Request('https://tmovies.online/api/bootstrap'), env);
  assert.equal(bootRes.status, 200);
  const boot = (await bootRes.json()) as {
    embedServers: Array<{ id: string; name: string; movieUrlTemplate: string }>;
    providers: unknown[];
    adminStatus: { mode: string };
  };
  assert.equal(boot.adminStatus.mode, 'unclaimed');
  assert.ok(boot.providers.length >= 6);
  const vidora = boot.embedServers.find((s) => s.id === 'server_5_vidora');
  assert.ok(vidora);
  assert.equal(vidora.name, 'Vidora · Mirror');
  assert.ok(vidora.movieUrlTemplate.includes('primaryColor=f5c400'));

  const homeRes = await handleWorkerRequest(new Request('https://tmovies.online/api/home'), env);
  assert.equal(homeRes.status, 200);
  const home = (await homeRes.json()) as { source: string; hero: unknown[] };
  assert.equal(home.source, 'catalog-preview');
  assert.ok(home.hero.length > 0);

  // SEO SSR injection & www canonical redirect
  const wwwRes = await handleWorkerRequest(new Request('https://www.tmovies.online/movies'), env);
  assert.equal(wwwRes.status, 301);
  assert.equal(wwwRes.headers.get('location'), 'https://tmovies.online/movies');

  const movieHtmlRes = await handleWorkerRequest(new Request('https://tmovies.online/movie/550/fight-club'), env);
  assert.equal(movieHtmlRes.status, 200);
  const movieHtml = await movieHtmlRes.text();
  assert.ok(movieHtml.includes('Fight Club (1999) - Movie Details | TMOVIES'));

  const adminHtmlRes = await handleWorkerRequest(new Request('https://tmovies.online/admin'), env);
  const adminHtml = await adminHtmlRes.text();
  assert.ok(adminHtml.includes('noindex, nofollow'));

  // SRT -> VTT via ASSETS
  const vttRes = await handleWorkerRequest(
    new Request('https://tmovies.online/api/subtitles/vtt?src=%2Ftest-media%2Fsubtitles%2Fsr.srt'),
    env
  );
  assert.equal(vttRes.status, 200);
  const vttText = await vttRes.text();
  assert.ok(vttText.startsWith('WEBVTT'));
  assert.ok(vttText.includes('00:00:01.000 --> 00:00:03.000'));

  // Search API with type filter & people matching on preview catalog
  const searchRes = await handleWorkerRequest(
    new Request('https://tmovies.online/api/search?q=Christopher%20Nolan&type=movie&sort=rating'),
    env
  );
  assert.equal(searchRes.status, 200);
  const searchJson = (await searchRes.json()) as {
    results: Array<{ title: string }>;
    people: Array<{ name: string }>;
  };
  assert.ok(searchJson.results.length > 0);
  assert.ok(searchJson.people.some((p) => p.name === 'Christopher Nolan'));
});

test('Worker auth, user library/preferences, admin claim, embed server CRUD, and reports work end-to-end', async () => {
  const env = createTestEnv();

  // 1. Register user + update preferences + watchlist
  const regRes = await handleWorkerRequest(
    new Request('https://tmovies.online/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'viewer@example.com', username: 'viewer1', password: 'password123' }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regData = (await regRes.json()) as { token: string; user: { id: string } };
  assert.ok(regData.token);

  const prefRes = await handleWorkerRequest(
    new Request('https://tmovies.online/api/user/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regData.token}` },
      body: JSON.stringify({ preferred_subtitle_lang: 'sr', autoplay_next: false }),
    }),
    env
  );
  assert.equal(prefRes.status, 200);

  const libRes = await handleWorkerRequest(
    new Request('https://tmovies.online/api/user/library', {
      headers: { Authorization: `Bearer ${regData.token}` },
    }),
    env
  );
  assert.equal(libRes.status, 200);
  const libData = (await libRes.json()) as { preferences: { preferred_subtitle_lang: string } };
  assert.equal(libData.preferences.preferred_subtitle_lang, 'sr');

  // 2. Claim admin once, verify second claim is blocked
  const claimRes = await handleWorkerRequest(
    new Request('https://tmovies.online/api/admin/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@tmovies.online', username: 'Owner', password: 'StrongAdminPassword1!' }),
    }),
    env
  );
  assert.equal(claimRes.status, 201);
  const claimData = (await claimRes.json()) as { token: string };

  const secondClaim = await handleWorkerRequest(
    new Request('https://tmovies.online/api/admin/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'hacker@tmovies.online', username: 'Hacker', password: 'StrongAdminPassword1!' }),
    }),
    env
  );
  assert.equal(secondClaim.status, 409);

  // 3. Submit report and resolve via admin
  const reportRes = await handleWorkerRequest(
    new Request('https://tmovies.online/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mediaId: 550,
        mediaType: 'movie',
        title: 'Fight Club',
        reason: 'Stream offline',
        serverId: 'server_5_vidora',
      }),
    }),
    env
  );
  assert.equal(reportRes.status, 201);
  const repJson = (await reportRes.json()) as { id: number };
  assert.ok(repJson.id > 0);

  const patchRep = await handleWorkerRequest(
    new Request(`https://tmovies.online/api/admin/reports/${repJson.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${claimData.token}` },
      body: JSON.stringify({ status: 'resolved' }),
    }),
    env
  );
  assert.equal(patchRep.status, 200);

  // 4. Add & delete embed server via admin
  const addSrv = await handleWorkerRequest(
    new Request('https://tmovies.online/api/admin/embed-servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${claimData.token}` },
      body: JSON.stringify({
        name: 'Test Custom Mirror',
        badge: '1080p',
        dotColor: '#F5C400',
        movieUrlTemplate: 'https://vidora.ac/movie/{id}',
        tvUrlTemplate: 'https://vidora.ac/tv/{id}/{season}/{episode}',
      }),
    }),
    env
  );
  assert.equal(addSrv.status, 201);
  const srvJson = (await addSrv.json()) as { server: { id: string } };
  assert.ok(srvJson.server.id);

  const delSrv = await handleWorkerRequest(
    new Request(`https://tmovies.online/api/admin/embed-servers/${srvJson.server.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${claimData.token}` },
    }),
    env
  );
  assert.equal(delSrv.status, 200);
});

test('Worker proxy SSRF validation blocks private/local URLs and allows public HTTPS URLs', async () => {
  const env = createTestEnv();

  assert.throws(() => validateWorkerUpstreamUrl('http://127.0.0.1/secret'));
  assert.throws(() => validateWorkerUpstreamUrl('http://169.254.169.254/latest/meta-data/'));
  assert.throws(() => validateWorkerUpstreamUrl('https://localhost:8443/test'));
  assert.throws(() => validateWorkerUpstreamUrl('file:///etc/passwd'));

  const ok = validateWorkerUpstreamUrl('https://cdn.example.com/video/master.m3u8');
  assert.equal(ok.hostname, 'cdn.example.com');

  const proxyBlocked = await handleWorkerRequest(
    new Request('https://tmovies.online/api/proxy?url=http%3A%2F%2F127.0.0.1%2Fadmin'),
    env
  );
  assert.equal(proxyBlocked.status, 403);

  const streamProviders = await handleWorkerRequest(new Request('https://tmovies.online/api/stream/providers'), env);
  assert.equal(streamProviders.status, 200);
  const provData = (await streamProviders.json()) as { success: boolean; providers: unknown[] };
  assert.equal(provData.success, true);
  assert.ok(provData.providers.length >= 12);
});
