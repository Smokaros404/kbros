// Admin JSON API: login, products, categories, settings, password.
//
// Protection layers, in order:
//   1. Requests that change data must come from this site (Origin check)
//      and carry JSON (or an image), which cross-site forms cannot send.
//   2. A valid session cookie (HttpOnly, SameSite=Strict, Secure on HTTPS).
//   3. A per-session CSRF token in the X-CSRF-Token header.
//   4. Rate limits on login attempts and on the API as a whole.
//   5. Every input validated on the server (src/validate.js).
import express from 'express';
import * as v from '../validate.js';
import { ValidationError } from '../validate.js';
import { hashPassword, verifyPassword, getDummyHash, checkPasswordRules } from '../security/password.js';
import { parseCookies, safeEqual } from '../security/sessions.js';
import { createLimiter, clientKey } from '../security/rateLimit.js';
import { saveImage, deleteImage, MAX_UPLOAD_BYTES } from '../images.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function cookieName(config) {
  // The __Host- prefix makes browsers refuse the cookie unless it is Secure,
  // host-only and for the whole site.
  return config.cookieSecure ? '__Host-kbros_sid' : 'kbros_sid';
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function adminApi({ store, sessions, config }) {
  const router = express.Router();
  const COOKIE = cookieName(config);

  const loginPerIp = createLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
  const loginGlobal = createLimiter({ windowMs: 15 * 60 * 1000, max: 200 });
  const apiPerIp = createLimiter({ windowMs: 5 * 60 * 1000, max: 600 });
  const uploadsPerIp = createLimiter({ windowMs: 10 * 60 * 1000, max: 60 });
  router.limiters = [loginPerIp, loginGlobal, apiPerIp, uploadsPerIp];

  const json = express.json({ limit: '100kb', strict: true, type: 'application/json' });
  const rawImage = express.raw({ limit: MAX_UPLOAD_BYTES, type: IMAGE_TYPES });

  /* ---------- middleware ---------- */

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  router.use((req, res, next) => {
    const wait = apiPerIp.hit(clientKey(req.ip));
    if (wait) {
      res.set('Retry-After', String(wait));
      return next(new HttpError(429, 'Too many requests. Please wait a moment.'));
    }
    next();
  });

  // Same-origin check for anything that changes data.
  router.use((req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    if (origin) {
      let host;
      try { host = new URL(origin).host; } catch { host = null; }
      const allowed = new Set([req.get('host'), req.get('x-forwarded-host')].filter(Boolean).map((h) => h.split(',')[0].trim()));
      if (config.publicUrl) allowed.add(new URL(config.publicUrl).host);
      if (!host || !allowed.has(host)) return next(new HttpError(403, 'Request blocked: wrong origin.'));
    } else {
      const site = req.get('sec-fetch-site');
      if (site && site !== 'same-origin' && site !== 'none') return next(new HttpError(403, 'Request blocked: wrong origin.'));
    }
    next();
  });

  const requireJson = (req, res, next) => {
    if (!req.is('application/json')) return next(new HttpError(415, 'Send JSON.'));
    json(req, res, next);
  };

  const requireAuth = (req, res, next) => {
    const sid = parseCookies(req.get('cookie'))[COOKIE];
    const session = sid ? sessions.lookup(sid) : null;
    if (!session) {
      if (sid) clearCookie(res);
      return next(new HttpError(401, 'Please log in.'));
    }
    req.session = session;
    req.sid = sid;
    next();
  };

  const requireCsrf = (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (!safeEqual(req.get('x-csrf-token') || '', req.session.csrf)) {
      return next(new HttpError(403, 'Your session expired. Reload the page.'));
    }
    next();
  };

  const auth = [requireAuth, requireCsrf];

  function setCookie(res, sid) {
    res.cookie(COOKIE, sid, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: 'strict',
      path: '/',
      maxAge: sessions.maxAgeMs
    });
  }
  function clearCookie(res) {
    res.clearCookie(COOKIE, { httpOnly: true, secure: config.cookieSecure, sameSite: 'strict', path: '/' });
  }

  const tooMany = (res, wait) => {
    res.set('Retry-After', String(wait));
    const minutes = Math.max(1, Math.ceil(wait / 60));
    return new HttpError(429, `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  };

  const adminData = () => ({
    categories: store.listCategories(),
    products: store.listProducts(),
    settings: store.getSettings()
  });

  const productOut = (id) => store.getProduct(id);

  /* ---------- session ---------- */

  router.post('/login', requireJson, async (req, res, next) => {
    const key = clientKey(req.ip);
    const wait = loginPerIp.blocked(key) || loginGlobal.blocked('all');
    if (wait) return next(tooMany(res, wait));

    if (config.cookieSecure && !req.secure) {
      return next(new HttpError(400,
        'Admin login needs HTTPS. If the site is behind a proxy that handles HTTPS, set TRUST_PROXY. For testing on your own computer, set COOKIE_SECURE=false.'));
    }

    const body = req.body || {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const fail = () => {
      const w = loginPerIp.hit(key) || loginGlobal.hit('all');
      if (w) return next(tooMany(res, w));
      next(new HttpError(401, 'Wrong username or password.'));
    };
    if (!username || !password || username.length > 100 || password.length > 1000) return fail();

    const user = store.userByName(username);
    const ok = await verifyPassword(password, user ? user.password_hash : await getDummyHash());
    if (!user || !ok) return fail();

    loginPerIp.reset(key);
    const old = parseCookies(req.get('cookie'))[COOKIE];
    if (old) sessions.destroy(old);
    const { sid, csrf } = sessions.create(user.id);
    setCookie(res, sid);
    res.json({ user: { username: user.username }, csrfToken: csrf, preview: config.previewMode });
  });

  router.post('/logout', ...auth, (req, res) => {
    sessions.destroy(req.sid);
    clearCookie(res);
    res.json({ ok: true });
  });

  router.get('/session', requireAuth, (req, res) => {
    res.json({ user: { username: req.session.username }, csrfToken: req.session.csrf, preview: config.previewMode });
  });

  router.post('/password', ...auth, requireJson, async (req, res, next) => {
    const key = clientKey(req.ip);
    const wait = loginPerIp.blocked(key);
    if (wait) return next(tooMany(res, wait));
    const body = req.body || {};
    const user = store.userById(req.session.userId);
    const current = typeof body.current === 'string' ? body.current : '';
    if (!user || !current || current.length > 1000 || !(await verifyPassword(current, user.password_hash))) {
      loginPerIp.hit(key);
      throw new ValidationError('current', 'Your current password is not correct.');
    }
    const problem = checkPasswordRules(body.password, user.username);
    if (problem) throw new ValidationError('password', problem);
    if (body.password === current) throw new ValidationError('password', 'Choose a password different from the current one.');
    store.setPassword(user.id, await hashPassword(body.password));
    sessions.destroyOthers(user.id, req.session.idHash);
    res.json({ ok: true });
  });

  /* ---------- data ---------- */

  router.get('/data', requireAuth, (req, res) => {
    res.json(adminData());
  });

  /* ---------- categories ---------- */

  router.post('/categories', ...auth, requireJson, (req, res) => {
    const id = store.createCategory(v.category(req.body));
    res.status(201).json({ id, categories: store.listCategories() });
  });

  router.put('/categories/:id', ...auth, requireJson, (req, res) => {
    store.updateCategory(v.id(req.params.id), v.category(req.body));
    res.json({ categories: store.listCategories() });
  });

  router.delete('/categories/:id', ...auth, (req, res) => {
    store.deleteCategory(v.id(req.params.id));
    res.json({ categories: store.listCategories() });
  });

  router.post('/categories/reorder', ...auth, requireJson, (req, res) => {
    store.reorderCategories(v.idList(req.body, 'ids'));
    res.json({ categories: store.listCategories() });
  });

  /* ---------- products ---------- */

  router.post('/products', ...auth, requireJson, (req, res) => {
    const id = store.createProduct(v.product(req.body));
    res.status(201).json({ product: productOut(id) });
  });

  router.put('/products/:id', ...auth, requireJson, (req, res) => {
    const id = v.id(req.params.id);
    store.updateProduct(id, v.product(req.body));
    res.json({ product: productOut(id) });
  });

  router.patch('/products/:id', ...auth, requireJson, (req, res) => {
    const id = v.id(req.params.id);
    store.updateProduct(id, v.product(req.body, { partial: true }));
    res.json({ product: productOut(id) });
  });

  router.delete('/products/:id', ...auth, async (req, res) => {
    const image = store.deleteProduct(v.id(req.params.id));
    if (image && !store.imageInUse(image)) await deleteImage(image, config.uploadsDir);
    res.json({ ok: true });
  });

  router.post('/products/reorder', ...auth, requireJson, (req, res) => {
    const categoryId = v.id(req.body?.category_id, 'category_id');
    store.reorderProducts(categoryId, v.idList(req.body, 'ids'));
    res.json({ products: store.listProducts() });
  });

  router.put('/products/:id/image', ...auth, (req, res, next) => {
    const wait = uploadsPerIp.hit(clientKey(req.ip));
    if (wait) {
      res.set('Retry-After', String(wait));
      return next(new HttpError(429, 'Too many uploads. Please wait a few minutes.'));
    }
    if (!req.is(IMAGE_TYPES)) return next(new HttpError(415, 'Please upload a JPG, PNG or WebP photo.'));
    rawImage(req, res, next);
  }, async (req, res) => {
    const id = v.id(req.params.id);
    store.getProduct(id); // 404 before doing any work
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new ValidationError('image', 'The photo is empty.');
    const image = await saveImage(req.body, config.uploadsDir);
    let previous;
    try {
      previous = store.setProductImage(id, image);
    } catch (err) {
      await deleteImage(image, config.uploadsDir); // product was deleted meanwhile
      throw err;
    }
    if (previous && !store.imageInUse(previous)) await deleteImage(previous, config.uploadsDir);
    res.json({ product: productOut(id) });
  });

  router.delete('/products/:id/image', ...auth, async (req, res) => {
    const id = v.id(req.params.id);
    const previous = store.setProductImage(id, null);
    if (previous && !store.imageInUse(previous)) await deleteImage(previous, config.uploadsDir);
    res.json({ product: productOut(id) });
  });

  /* ---------- settings ---------- */

  router.put('/settings', ...auth, requireJson, (req, res) => {
    res.json({ settings: store.saveSettings(v.settings(req.body)) });
  });

  router.use((req, res, next) => next(new HttpError(404, 'Not found.')));

  // JSON errors for the API. Internal details are logged, never sent.
  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    if (err instanceof ValidationError) return res.status(400).json({ error: err.message, field: err.field });
    let status = Number(err.status || err.statusCode) || 500;
    let message = err.message;
    if (err.type === 'entity.too.large') message = req.is(IMAGE_TYPES) ? 'This photo is too large (max 12 MB).' : 'Request too large.';
    else if (err.type === 'entity.parse.failed') message = 'Invalid JSON.';
    else if (err.type && status < 500) message = 'Invalid request.';
    if (status >= 500 || status < 400) {
      console.error('[admin api]', req.method, req.originalUrl, err);
      status = 500;
      message = 'Something went wrong on the server. Please try again.';
    }
    res.status(status).json({ error: message });
  });

  return router;
}
