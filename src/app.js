// Express application: security headers, static files, public pages, admin.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { ROOT } from './config.js';
import { adminApi } from './routes/admin.js';
import { renderSite, renderNotFound, renderError } from './views/site.js';

const PUBLIC = path.join(ROOT, 'public');
const UPLOAD_NAME = /^[a-f0-9]{32}-(sm|lg)\.webp$/;
const HOST_RE = /^[A-Za-z0-9.-]+(:\d{1,5})?$|^\[[0-9A-Fa-f:.]+\](:\d{1,5})?$/;

export function createApp({ store, sessions, config }) {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.set('x-powered-by', false);
  app.set('etag', 'strong');
  app.set('strict routing', true); // "/en/" redirects to "/en" instead of being a second copy

  /* ---------- versioned asset URLs (/css/site.css?v=hash) ---------- */
  const assetCache = new Map();
  const asset = (url) => {
    const file = path.join(PUBLIC, url);
    let entry = assetCache.get(url);
    if (!entry || !config.production) {
      try {
        const st = fs.statSync(file);
        if (!entry || entry.mtime !== st.mtimeMs) {
          const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
          entry = { mtime: st.mtimeMs, hash };
          assetCache.set(url, entry);
        }
      } catch {
        return url;
      }
    }
    return `${url}?v=${entry.hash}`;
  };

  /* ---------- security headers ---------- */
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameSrc: ['https://www.openstreetmap.org'],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        baseUri: ["'none'"],
        objectSrc: ["'none'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        ...(config.production ? { upgradeInsecureRequests: [] } : {})
      }
    },
    strictTransportSecurity: config.production ? { maxAge: 31536000, includeSubDomains: false } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' }
  }));
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()');
    next();
  });

  // Compress pages and assets, but not admin API answers (they carry the
  // CSRF token; leaving them uncompressed rules out size-based attacks).
  app.use(compression({
    filter: (req, res) => !req.path.startsWith('/api/') && compression.filter(req, res)
  }));

  /* ---------- static files ---------- */
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (typeof req.query.v === 'string' && /^[a-f0-9]{12}$/.test(req.query.v)) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (req.path.startsWith('/vendor/') || req.path.startsWith('/fonts/')) {
      res.set('Cache-Control', 'public, max-age=604800');
    } else if (req.path.startsWith('/img/') || /^\/favicon/.test(req.path)) {
      res.set('Cache-Control', 'public, max-age=86400');
    }
    next();
  });
  const staticFiles = express.static(PUBLIC, {
    index: false,
    redirect: false,
    dotfiles: 'ignore',
    etag: true,
    setHeaders(res) {
      if (!res.getHeader('Cache-Control')) res.setHeader('Cache-Control', 'no-cache');
    }
  });
  app.use((req, res, next) => (req.path.startsWith('/admin/') || req.path === '/admin' ? next() : staticFiles(req, res, next)));

  // Product photos: only names the app itself creates.
  app.get('/uploads/:name', (req, res, next) => {
    if (!UPLOAD_NAME.test(req.params.name)) return next();
    res.sendFile(req.params.name, {
      root: config.uploadsDir,
      dotfiles: 'deny',
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff'
      }
    }, (err) => {
      if (err && !res.headersSent) next();
    });
  });

  /* ---------- admin ---------- */
  app.use('/api/admin', adminApi({ store, sessions, config }));

  const adminDir = path.join(PUBLIC, 'admin');
  const adminHeaders = (res) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'no-cache');
  };
  let adminPage = null;
  app.get('/admin', (req, res) => {
    adminHeaders(res);
    if (!adminPage || !config.production) {
      adminPage = fs.readFileSync(path.join(adminDir, 'index.html'), 'utf8')
        .replace(/__ASSET:([a-z0-9./-]+)__/g, (_, url) => asset(`/admin/${url}`));
    }
    res.type('html').send(adminPage);
  });
  app.get('/admin/', (req, res) => res.redirect(301, '/admin'));
  const adminStatic = express.static(adminDir, { index: false, redirect: false, dotfiles: 'ignore' });
  app.use('/admin', (req, res, next) => {
    if (req.path === '/index.html') return next();
    adminHeaders(res);
    adminStatic(req, res, next);
  });

  /* ---------- public pages ---------- */
  const baseUrl = (req) => {
    if (config.publicUrl) return config.publicUrl;
    const host = req.get('host');
    return `${req.protocol}://${host && HOST_RE.test(host) ? host : 'localhost'}`;
  };

  const sitePage = (lang) => (req, res) => {
    const html = renderSite({
      settings: store.getSettings(),
      menu: store.publicMenu(),
      lang,
      baseUrl: baseUrl(req),
      asset,
      timeZone: config.timeZone
    });
    res.set('Cache-Control', 'no-cache');
    res.type('html').send(String(html));
  };
  app.get('/', sitePage('el'));
  app.get('/en', sitePage('en'));
  app.get('/en/', (req, res) => res.redirect(301, '/en'));
  app.get('/el', (req, res) => res.redirect(301, '/'));

  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${baseUrl(req)}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (req, res) => {
    const base = baseUrl(req).replace(/&/g, '&amp;');
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url><loc>${base}/</loc><xhtml:link rel="alternate" hreflang="en" href="${base}/en"/></url>
  <url><loc>${base}/en</loc><xhtml:link rel="alternate" hreflang="el" href="${base}/"/></url>
</urlset>
`);
  });

  app.get('/healthz', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  /* ---------- errors ---------- */
  app.use((req, res) => {
    const lang = req.path.startsWith('/en') ? 'en' : 'el';
    res.status(404).type('html').send(String(renderNotFound({ lang, asset })));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = Number(err.status || err.statusCode) || 500;
    if (status >= 500) console.error('[error]', req.method, req.originalUrl, err);
    if (res.headersSent) return;
    if (status === 404) return res.status(404).type('html').send(String(renderNotFound({ lang: 'el', asset })));
    res.status(status >= 400 && status < 600 ? status : 500).type('html').send(String(renderError({ asset })));
  });

  return app;
}
