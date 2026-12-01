import crypto from 'node:crypto';
import { d1All, d1First } from './d1';
import { errorResponse, getClientIp, type Env } from './env';

let ephemeralSecret: string | null = null;

export interface SessionPayload {
  userId: string;
  email: string;
  username: string;
  role: 'user' | 'admin';
  exp: number;
}

function getSigningSecret(env: Env): string {
  const envSecret = env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function signSessionToken(
  env: Env,
  payload: Omit<SessionPayload, 'exp'>,
  ttlSeconds = 60 * 60 * 24 * 7
): string {
  const full: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret(env)).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(env: Env, token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret(env)).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}

export function requireAuth(request: Request, env: Env): { ok: true; auth: SessionPayload } | { ok: false; response: Response } {
  const token = extractBearerToken(request);
  const payload = token ? verifySessionToken(env, token) : null;
  if (!payload) {
    return { ok: false, response: errorResponse('Authentication required', 401) };
  }
  return { ok: true, auth: payload };
}

export function requireAdmin(request: Request, env: Env): { ok: true; auth: SessionPayload } | { ok: false; response: Response } {
  const token = extractBearerToken(request);
  const payload = token ? verifySessionToken(env, token) : null;
  if (!payload || payload.role !== 'admin') {
    return { ok: false, response: errorResponse('Administrator authorization required', 403) };
  }
  return { ok: true, auth: payload };
}

export async function getAdminAuthStatus(env: Env): Promise<{ configured: boolean; mode: 'env' | 'claimed' | 'unclaimed' }> {
  const envPasscode = env.ADMIN_PASSCODE?.trim();
  if (envPasscode && envPasscode.length > 0 && !envPasscode.startsWith('MY_')) {
    return { configured: true, mode: 'env' };
  }
  const row = await d1First<{ value: string }>(env.DB, "SELECT value FROM site_settings WHERE key = 'admin_password_hash'");
  const adminUser = await d1First<{ id: string }>(env.DB, "SELECT id FROM users WHERE role = 'admin' LIMIT 1");
  const claimed = Boolean(row?.value) || Boolean(adminUser?.id);
  return { configured: claimed, mode: claimed ? 'claimed' : 'unclaimed' };
}

export async function verifyAdminPasscode(env: Env, passcode: string): Promise<boolean> {
  const envPasscode = env.ADMIN_PASSCODE?.trim();
  if (envPasscode && envPasscode.length > 0 && !envPasscode.startsWith('MY_')) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPasscode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const row = await d1First<{ value: string }>(env.DB, "SELECT value FROM site_settings WHERE key = 'admin_password_hash'");
  if (row?.value && verifyPassword(passcode, row.value)) {
    return true;
  }
  const adminUsers = await d1All<{ password_hash: string }>(env.DB, "SELECT password_hash FROM users WHERE role = 'admin'");
  return adminUsers.some((u) => verifyPassword(passcode, u.password_hash));
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(request: Request, pathname: string, maxRequests: number, windowMs: number): Response | null {
  const ip = getClientIp(request);
  const key = `${pathname}:${ip}`;
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (rateBuckets.size > 2000) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest) rateBuckets.delete(oldest);
    }
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }
  if (bucket.count >= maxRequests) {
    return errorResponse('Too many requests. Please wait a moment and try again.', 429);
  }
  bucket.count += 1;
  return null;
}
