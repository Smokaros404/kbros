// Small in-memory fixed-window rate limiter.
// Fine for a single server process, which is how this app runs.

export function createLimiter({ windowMs, max, maxKeys = 20000 }) {
  const hits = new Map();

  const sweep = () => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  };
  const timer = setInterval(sweep, Math.min(windowMs, 60 * 1000));
  timer.unref();

  const entry = (key) => {
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.resetAt <= now) {
      if (!e && hits.size >= maxKeys) {
        sweep();
        // Still full: drop the oldest tenth rather than grow without bound.
        if (hits.size >= maxKeys) {
          let n = Math.ceil(maxKeys / 10);
          for (const k of hits.keys()) { hits.delete(k); if (--n <= 0) break; }
        }
      }
      e = { count: 0, resetAt: now + windowMs };
      hits.set(key, e);
    }
    return e;
  };

  return {
    /** Is the key over the limit? Does not count a hit. */
    blocked(key) {
      const e = hits.get(key);
      if (!e || e.resetAt <= Date.now() || e.count < max) return 0;
      return Math.max(1, Math.ceil((e.resetAt - Date.now()) / 1000));
    },
    /** Count one hit; returns seconds to wait if now over the limit, else 0. */
    hit(key) {
      const e = entry(key);
      e.count++;
      if (e.count <= max) return 0;
      return Math.max(1, Math.ceil((e.resetAt - Date.now()) / 1000));
    },
    reset(key) {
      hits.delete(key);
    },
    stop() {
      clearInterval(timer);
      hits.clear();
    }
  };
}

// One key per client. IPv6 clients get one key per /64, because a single
// connection usually controls a whole /64 and could otherwise rotate.
export function clientKey(ip) {
  if (typeof ip !== 'string' || !ip) return 'unknown';
  if (ip.startsWith('::ffff:') && ip.includes('.')) return ip.slice(7);
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return full.slice(0, 4).map((x) => x.toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
