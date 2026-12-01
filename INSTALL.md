# Detaljno uputstvo za instalaciju na plaćeni Cloudflare Workers (TMOVIES)

Ceo sajt (React frontend, TMDB katalog + KV keš, korisnička autentifikacija, watchlist/omiljeni/istorija, podešavanja, Admin panel, Embed serveri uključujući **Vidora · Mirror**, prijave grešaka, Direct Stream ekstraktori + HLS/subtitle proxy, dinamički SEO/sitemap i real-time Watch Party preko Durable Objects) u potpunosti radi direktno na **Cloudflare Workers Paid + Static Assets + D1 + KV + Durable Objects**.

Odvojen Node.js server ili VPS više **nije potreban**.

---

## 1. Preduslovi

1. **Plaćeni Cloudflare Workers plan** ($5/mesec — potreban za Durable Objects sa SQLite-om, veće CPU limite za Direct Stream ekstraktore, D1 i KV).
2. **Cloudflare nalog** sa dodatim domenom (npr. `tmovies.online`).
3. **Node.js 20+** instaliran na računaru (`node -v`).
4. **TMDB API ključ** (v3 API Key ili Read Access Token) sa [themoviedb.org](https://www.themoviedb.org/settings/api).
5. Instalirane zavisnosti u folderu projekta:
   ```bash
   npm install
   ```

---

## 2. Prijava na Cloudflare putem Wrangler CLI

Uloguj se u svoj Cloudflare nalog iz terminala (u root folderu projekta):

```bash
npx wrangler login
```

Otvoriće se browser — klikni **Allow** da autorizuješ Wrangler.

Ako imaš više Cloudflare naloga, proveri koji je aktivan sa:

```bash
npx wrangler whoami
```

---

## 3. Kreiranje Cloudflare D1 baze i primena migracija

1. Kreiraj D1 bazu podataka:
   ```bash
   npx wrangler d1 create tmovies-db
   ```
2. Iz ispisa u terminalu kopiraj `database_id` (UUID string) i zameni `REPLACE_WITH_YOUR_D1_DATABASE_ID` u fajlu `wrangler.toml`.
3. Primeni početnu SQL šemu (`migrations/0001_initial.sql`) na produkcionu (remote) D1 bazu:
   ```bash
   npx wrangler d1 migrations apply tmovies-db --remote
   ```
   Potvrdi sa `y` kada te pita za izvršavanje.

> **Automatsko inicijalno punjenje (seed):** Pri prvom HTTP zahtevu ka Worker-u, `cloudflare/d1.ts` automatski ubacuje podrazumevane streaming provajdere, test izvore, podešavanja sajta i sve embed servere (uključujući **Vidora · Mirror**).

---

## 4. Kreiranje Cloudflare KV Namespace-a (za TMDB keš)

1. Kreiraj KV namespace za keširanje odgovora TMDB API-ja:
   ```bash
   npx wrangler kv namespace create TMDB_CACHE
   ```
2. Kopiraj dobijeni `id` iz terminala i zameni `REPLACE_WITH_YOUR_KV_NAMESPACE_ID` u fajlu `wrangler.toml`.

---

## 5. Provera podešavanja u `wrangler.toml`

Otvori `wrangler.toml` i proveri da li sadrži tvoj domen i prave ID-jeve:

```toml
name = "tmovies"
main = "cloudflare/worker.ts"
compatibility_date = "2025-03-01"
compatibility_flags = ["nodejs_compat"]

[assets]
directory = "./dist"
binding = "ASSETS"
run_worker_first = true

[vars]
APP_URL = "https://tvojdomen.com"
CANONICAL_HOST = "tvojdomen.com"
# Opciono: podrazumevani email glavnog admina
# ADMIN_EMAIL = "tvoj-email@domen.com"
```

Šta radi svako novo podešavanje u `wrangler.toml`:
- `main = "cloudflare/worker.ts"` — jedinstvena ulazna tačka za sve `/api/*`, `/ws/party`, SEO i statiku.
- `compatibility_flags = ["nodejs_compat"]` — omogućava `node:crypto` (`scrypt`, HMAC potpisivanje sesija, dekripciju pojedinih stream provajdera).
- `run_worker_first = true` — osigurava da svi zahtevi (uključujući `/`, `/movie/...`, `/tv/...`, `/api/*`, `/sitemap.xml`, `/robots.txt` i `www.` redirect) najpre prođu kroz Worker pre slanja statike.
- `[[durable_objects.bindings]]` (`WATCH_PARTY` / `WatchPartyRoom`) i `[[migrations]]` (`new_sqlite_classes = ["WatchPartyRoom"]`) — automatski aktiviraju Durable Objects za real-time **Watch Party** WebSocket sobe prilikom prvog `wrangler deploy`.
- `APP_URL` i `CANONICAL_HOST` — postavi svoj domen (`https://tvojdomen.com` bez kose crte na kraju i `tvojdomen.com`). Worker automatski preusmerava `www.<domen>` na `<domen>` (HTTP `301`).

---

## 6. Dodavanje šifrovanih tajnih ključeva (Secrets)

Nikada ne upisuj lozinke i ključeve direktno u `wrangler.toml` ili git. Postavi ih bezbedno kao Cloudflare tajne:

1. **TMDB API ključ (obavezno za katalog i detalje):**
   ```bash
   npx wrangler secret put TMDB_API_KEY
   ```
   Nalepi svoj TMDB v3 API Key ili Read Access Token i pritisni Enter.

2. **Tajna za potpisivanje sesija (`SESSION_SECRET`, preporučeno za produkciju):**
   Generiši nasumičan ključ od 32 bajta (npr. `openssl rand -hex 32` ili u Node-u: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) pa ga sačuvaj:
   ```bash
   npx wrangler secret put SESSION_SECRET
   ```
   *(Ovo garantuje da korisničke i admin sesije ostaju važeće na svim Cloudflare edge lokacijama.)*

3. **Administratorska lozinka (`ADMIN_PASSCODE`, opciono):**
   ```bash
   npx wrangler secret put ADMIN_PASSCODE
   ```
   - Ako **postaviš** `ADMIN_PASSCODE`, prijava na `/admin` koristi tu lozinku (i opcionalni `ADMIN_EMAIL`).
   - Ako **ne postaviš** `ADMIN_PASSCODE`, pri prvoj poseti `/admin` stranici prikazaće se bezbedna forma za jednokratnu registraciju prvog administratora koja se trajno zaključava čim se kreira prvi admin nalog u D1 bazi.

*(Napomena: `GEMINI_API_KEY` nije potreban osim ako naknadno ne dodaješ AI funkcije.)*

---

## 7. Build i Deploy celog sajta

1. Izgradi produkcioni frontend u `./dist`:
   ```bash
   npm run build
   ```
2. Deploy-uj Worker + Assets + Durable Object (`WatchPartyRoom`):
   ```bash
   npx wrangler deploy
   ```

Pri prvom deploy-u Wrangler će automatski registrovati `WatchPartyRoom` Durable Object migraciju (`v1`) i otpremiti kompletan `./dist` folder zajedno sa `cloudflare/worker.ts`.

---

## 8. Povezivanje domena i preporučena Cloudflare podešavanja

1. Otvori **Cloudflare Dashboard** → izaberi svoju zonu/domen.
2. U levom meniju idi na **Compute (Workers) → Workers & Pages** → otvori Worker **`tmovies`**.
3. Idi na **Settings → Domains & Routes → Add → Custom Domain**.
4. Dodaj:
   - **`tvojdomen.com`**
   - **`www.tvojdomen.com`**
   *(Cloudflare automatski pravi DNS zapise i SSL sertifikate i usmerava saobraćaj na Worker.)*
5. U podešavanjima zone domena proveri sledeće:
   - **SSL/TLS → Overview**: postavi na **Full (strict)**.
   - **SSL/TLS → Edge Certificates**: uključi **Always Use HTTPS**.
   - **Network**: proveri da je **WebSockets** uključen (neophodno za `/ws/party` Watch Party sobe).
   - **Caching**: nemoj dodavati agresivno *Cache Everything* pravilo na `/api/*` — Worker već sam postavlja `Cache-Control: private, no-store` za sve `/api/auth/*`, `/api/user/*` i `/api/admin/*` rute i KV keš za TMDB.

---

## 9. Provera rada nakon deploy-a

Nakon što se domen poveže, proveri ključne rute u browser-u ili terminalu:

1. **Zdravlje Worker-a i TMDB status:**
   `https://tvojdomen.com/api/health`
   Treba da vrati `{"ok":true,"tmdbConfigured":true,"runtime":"cloudflare-worker",...}`.
2. **Bootstrap i Embed serveri (uključujući Vidora):**
   `https://tvojdomen.com/api/bootstrap`
   Proveri da li se vraćaju `embedServers` (sa `server_5_vidora`) i `providers`.
3. **Direct Stream lista provajdera:**
   `https://tvojdomen.com/api/stream/providers?mediaType=movie`
4. **Admin panel:**
   Otvori `https://tvojdomen.com/admin` i uloguj se (ili završi prvu registraciju admina ako nisi postavio `ADMIN_PASSCODE`).

---

## 10. Lokalno testiranje i buduća ažuriranja

- **Lokalno pokretanje sa Wrangler emulatorom (D1 + KV + Durable Objects):**
  ```bash
  npx wrangler d1 migrations apply tmovies-db --local
  npm run build
  npx wrangler dev
  ```
- **Praćenje grešaka i logova uživo iz produkcije:**
  ```bash
  npx wrangler tail
  ```
- **Provera podataka u produkcionoj D1 bazi:**
  ```bash
  npx wrangler d1 execute tmovies-db --remote --command "SELECT id, name, is_enabled, sort_order FROM embed_servers ORDER BY sort_order ASC;"
  ```
- **Ažuriranje sajta nakon svake izmene koda:**
  ```bash
  npm run build
  npx wrangler deploy
  ```
