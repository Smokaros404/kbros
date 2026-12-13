// Server-side sessions stored in SQLite.
// The cookie holds a random token; the database stores only its SHA-256, so a
// copy of the database cannot be used to log in.
import crypto from 'node:crypto';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function createSessionStore(db, { idleHours, maxDays }) {
  const idleMs = idleHours * 3600 * 1000;
  const maxMs = maxDays * 24 * 3600 * 1000;

  const q = {
    insert: db.prepare(`INSERT INTO sessions (id_hash, user_id, csrf_token, created_at, last_seen, expires_at)
                        VALUES (?, ?, ?, ?, ?, ?)`),
    get: db.prepare(`SELECT s.id_hash, s.user_id, s.csrf_token, s.last_seen, s.expires_at, u.username
                     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`),
    touch: db.prepare('UPDATE sessions SET last_seen = ? WHERE id_hash = ?'),
    delete: db.prepare('DELETE FROM sessions WHERE id_hash = ?'),
    deleteOthers: db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?'),
    purge: db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR last_seen <= ?')
  };

  return {
    maxAgeMs: maxMs,

    create(userId) {
      const sid = token();
      const csrf = token();
      const now = Date.now();
      q.insert.run(sha256(sid), userId, csrf, now, now, now + maxMs);
      return { sid, csrf };
    },

    lookup(sid) {
      if (typeof sid !== 'string' || !TOKEN_RE.test(sid)) return null;
      const idHash = sha256(sid);
      const row = q.get.get(idHash);
      if (!row) return null;
      const now = Date.now();
      if (row.expires_at <= now || row.last_seen + idleMs <= now) {
        q.delete.run(idHash);
        return null;
      }
      if (now - row.last_seen > 60 * 1000) q.touch.run(now, idHash);
      return { idHash, userId: row.user_id, username: row.username, csrf: row.csrf_token };
    },

    destroy(sid) {
      if (typeof sid === 'string' && TOKEN_RE.test(sid)) q.delete.run(sha256(sid));
    },

    destroyOthers(userId, keepIdHash) {
      q.deleteOthers.run(userId, keepIdHash);
    },

    purgeExpired() {
      const now = Date.now();
      return q.purge.run(now, now - idleMs).changes;
    }
  };
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export function parseCookies(header) {
  const out = Object.create(null);
  if (typeof header !== 'string' || header.length > 8192) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    if (!name) continue;
    let value = part.slice(i + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    if (!(name in out)) {
      try { out[name] = decodeURIComponent(value); } catch { out[name] = value; }
    }
  }
  return out;
}
