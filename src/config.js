// Runtime configuration, read once from environment variables.
// See .env.example for what each one does.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function int(value, fallback, min, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// TRUST_PROXY: "false"/"0" (default), "true"/a hop count, or a list of
// addresses/subnets understood by Express ("loopback", "10.0.0.0/8", ...).
function trustProxy(value) {
  if (value === undefined || value === '' || value === 'false' || value === '0') return false;
  if (value === 'true') return 1;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

function publicUrl(value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol');
    return u.origin;
  } catch {
    throw new Error(`PUBLIC_URL must be a full URL such as https://kbros.gr (got "${value}")`);
  }
}

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const dataDir = path.resolve(ROOT, env.DATA_DIR || 'data');
  return {
    production,
    port: int(env.PORT, 3000, 0, 65535),
    host: env.HOST || '0.0.0.0',
    dataDir,
    dbFile: path.join(dataDir, 'kbros.db'),
    uploadsDir: path.join(dataDir, 'uploads'),
    publicUrl: publicUrl(env.PUBLIC_URL),
    trustProxy: trustProxy(env.TRUST_PROXY),
    // Secure cookies need HTTPS. On by default in production.
    cookieSecure: bool(env.COOKIE_SECURE, production),
    sessionIdleHours: int(env.SESSION_IDLE_HOURS, 48, 1, 24 * 30),
    sessionMaxDays: int(env.SESSION_MAX_DAYS, 7, 1, 90),
    timeZone: env.TIME_ZONE || 'Europe/Athens',
    // Preview servers whose files are wiped on restart (e.g. Render's free
    // plan): fill an empty menu with examples and warn in the admin.
    previewMode: bool(env.PREVIEW_MODE, false),
    // Only used on first start, to create the owner account.
    bootstrapAdmin: env.ADMIN_USERNAME && env.ADMIN_PASSWORD
      ? { username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD }
      : null
  };
}
