import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { openDatabase } from '../src/db.js';
import { createStore } from '../src/store.js';
import { createSessionStore } from '../src/security/sessions.js';
import { hashPassword } from '../src/security/password.js';
import { createApp } from '../src/app.js';

const PASSWORD = 'correct horse battery';

async function startApp(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbros-test-'));
  const config = {
    production: false,
    dataDir: dir,
    dbFile: path.join(dir, 'kbros.db'),
    uploadsDir: path.join(dir, 'uploads'),
    publicUrl: null,
    trustProxy: false,
    cookieSecure: false,
    sessionIdleHours: 48,
    sessionMaxDays: 7,
    timeZone: 'Europe/Athens',
    ...overrides
  };
  const db = openDatabase(config.dbFile);
  const store = createStore(db);
  store.initialize();
  store.createUser('owner', await hashPassword(PASSWORD));
  const sessions = createSessionStore(db, { idleHours: config.sessionIdleHours, maxDays: config.sessionMaxDays });
  const app = createApp({ store, sessions, config });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url, db, store, config,
    async close() {
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

// Small client that keeps the session cookie and CSRF token.
function client(base) {
  const c = {
    cookie: '',
    csrf: '',
    async req(method, url, { body, headers = {}, raw, type } = {}) {
      const h = { ...headers };
      if (c.cookie) h.cookie = c.cookie;
      if (c.csrf && method !== 'GET' && !('x-csrf-token' in h)) h['x-csrf-token'] = c.csrf;
      let payload;
      if (raw !== undefined) { payload = raw; h['content-type'] = type; }
      else if (body !== undefined) { payload = typeof body === 'string' ? body : JSON.stringify(body); h['content-type'] ??= 'application/json'; }
      const res = await fetch(base + url, { method, headers: h, body: payload, redirect: 'manual' });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        const [pair] = setCookie.split(';');
        c.cookie = pair.endsWith('=') ? '' : pair;
        c.lastSetCookie = setCookie;
      }
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, headers: res.headers, text, json };
    },
    async login(username = 'owner', password = PASSWORD) {
      const r = await c.req('POST', '/api/admin/login', { body: { username, password } });
      if (r.status === 200) c.csrf = r.json.csrfToken;
      return r;
    }
  };
  return c;
}

const jpeg = (w = 800, h = 600, exif) => {
  let img = sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 120, b: 40 } } }).jpeg();
  if (exif) img = img.withExif(exif);
  return img.toBuffer();
};

describe('public pages', () => {
  let t;
  before(async () => { t = await startApp(); });
  after(() => t.close());

  test('home page renders with strict security headers', async () => {
    const res = await fetch(t.url + '/');
    assert.equal(res.status, 200);
    const csp = res.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = await res.text();
    assert.match(body, /<html lang="el">/);
    assert.match(body, /\/vendor\/three-r128\/three\.min\.js/);
    assert.match(body, /<a class="admin-link" href="\/admin" rel="nofollow">Admin<\/a>/);
    assert.ok(!/<script>(?!<\/script>)/.test(body.replace(/<script type="application\/ld\+json">/g, '')), 'no inline scripts');
  });

  test('english page, redirects and 404', async () => {
    const en = await fetch(t.url + '/en');
    assert.match(await en.text(), /<html lang="en">/);
    assert.equal((await fetch(t.url + '/en/', { redirect: 'manual' })).status, 301);
    const nf = await fetch(t.url + '/nope');
    assert.equal(nf.status, 404);
    assert.match(await nf.text(), /404/);
  });

  test('static files, versioned caching, no dotfiles or source', async () => {
    const css = await fetch(t.url + '/css/site.css?v=0123456789ab');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(t.url + '/css/site.css')).headers.get('cache-control'), 'no-cache');
    assert.equal((await fetch(t.url + '/vendor/three-r128/three.min.js')).status, 200);
    for (const p of ['/../package.json', '/%2e%2e/package.json', '/src/app.js', '/server.js', '/.env', '/admin/../../server.js']) {
      assert.equal((await fetch(t.url + p)).status, 404, p);
    }
  });

  test('uploads only serve app-made names', async () => {
    for (const p of ['/uploads/kbros.db', '/uploads/..%2fkbros.db', `/uploads/${'a'.repeat(32)}-sm.webp`, `/uploads/${'a'.repeat(32)}-sm.webp.tmp`]) {
      assert.equal((await fetch(t.url + p)).status, 404, p);
    }
  });

  test('admin page is not indexed and not cached', async () => {
    const res = await fetch(t.url + '/admin');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('x-robots-tag'), /noindex/);
    const body = await res.text();
    assert.match(body, /\/admin\/admin\.js\?v=[a-f0-9]{12}/);
    assert.equal((await fetch(t.url + '/admin/admin.js')).status, 200);
  });

  test('robots and sitemap', async () => {
    assert.match(await (await fetch(t.url + '/robots.txt')).text(), /Disallow: \/admin/);
    assert.match(await (await fetch(t.url + '/sitemap.xml')).text(), /<loc>http:\/\/127\.0\.0\.1:\d+\/en<\/loc>/);
  });

  test('a spoofed Host header cannot inject markup', async () => {
    const res = await fetch(t.url + '/', { headers: { host: 'evil.example"><script>x</script>' } });
    const body = await res.text();
    assert.ok(!body.includes('<script>x</script>'));
  });
});

describe('admin API', () => {
  let t;
  before(async () => { t = await startApp(); });
  after(() => t.close());

  test('login: wrong password, then right password with a safe cookie', async () => {
    const c = client(t.url);
    const bad = await c.login('owner', 'wrong password here');
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error, 'Wrong username or password.');
    const unknown = await c.login('nobody', 'wrong password here');
    assert.equal(unknown.json.error, bad.json.error); // no hint which part was wrong
    const ok = await c.login();
    assert.equal(ok.status, 200);
    assert.match(ok.json.csrfToken, /^[A-Za-z0-9_-]{43}$/);
    assert.match(c.lastSetCookie, /HttpOnly/i);
    assert.match(c.lastSetCookie, /SameSite=Strict/i);
    assert.match(c.lastSetCookie, /Path=\//);
    assert.equal(ok.headers.get('cache-control'), 'no-store');
    const session = await c.req('GET', '/api/admin/session');
    assert.equal(session.json.user.username, 'owner');
  });

  test('login is case-insensitive for the username and rejects non-JSON', async () => {
    const c = client(t.url);
    assert.equal((await c.login('OWNER')).status, 200);
    const form = await c.req('POST', '/api/admin/login', { body: 'username=owner&password=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(form.status, 415);
    const textPlain = await c.req('POST', '/api/admin/login', { body: '{"username":"owner"}', headers: { 'content-type': 'text/plain' } });
    assert.equal(textPlain.status, 415);
    const broken = await c.req('POST', '/api/admin/login', { body: '{"username":', headers: { 'content-type': 'application/json' } });
    assert.equal(broken.status, 400);
  });

  test('everything needs a session', async () => {
    const c = client(t.url);
    assert.equal((await c.req('GET', '/api/admin/data')).status, 401);
    assert.equal((await c.req('POST', '/api/admin/products', { body: {} })).status, 401);
    assert.equal((await c.req('PUT', '/api/admin/settings', { body: {} })).status, 401);
    c.cookie = 'kbros_sid=' + 'A'.repeat(43);
    assert.equal((await c.req('GET', '/api/admin/data')).status, 401);
  });

  test('CSRF token and same-origin are required to change data', async () => {
    const c = client(t.url);
    await c.login();
    const cat = (await c.req('GET', '/api/admin/data')).json.categories[0].id;
    const body = { category_id: cat, name: 'Τοστ', price: '2.50' };
    assert.equal((await c.req('POST', '/api/admin/products', { body, headers: { 'x-csrf-token': '' } })).status, 403);
    assert.equal((await c.req('POST', '/api/admin/products', { body, headers: { 'x-csrf-token': 'x'.repeat(43) } })).status, 403);
    assert.equal((await c.req('POST', '/api/admin/products', { body, headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await c.req('POST', '/api/admin/products', { body, headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await c.req('POST', '/api/admin/products', { body, headers: { origin: t.url } })).status, 201);
    // Another session's token does not work.
    const other = client(t.url);
    await other.login();
    assert.equal((await c.req('POST', '/api/admin/products', { body, headers: { 'x-csrf-token': other.csrf } })).status, 403);
  });

  test('product lifecycle, validation and safe output', async () => {
    const c = client(t.url);
    await c.login();
    const cat = (await c.req('GET', '/api/admin/data')).json.categories[0].id;

    const bad = await c.req('POST', '/api/admin/products', { body: { category_id: cat, name: 'X', price: 'free' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, 'price');
    assert.equal((await c.req('POST', '/api/admin/products', { body: { category_id: 99999, name: 'X', price: '1' } })).json.field, 'category_id');

    const evil = '<img src=x onerror=alert(1)>"\'';
    const created = await c.req('POST', '/api/admin/products', {
      body: { category_id: cat, name: evil, name_en: 'Safe <b>', description: 'line1\nline2', price: '3,80', featured: true }
    });
    assert.equal(created.status, 201);
    const p = created.json.product;
    assert.equal(p.price_cents, 380);
    assert.equal(p.name, evil);

    const page = await (await fetch(t.url + '/')).text();
    assert.ok(!page.includes('<img src=x'), 'name must be escaped on the page');
    assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;'));
    const en = await (await fetch(t.url + '/en')).text();
    assert.ok(en.includes('Safe &lt;b&gt;'));

    const patched = await c.req('PATCH', `/api/admin/products/${p.id}`, { body: { available: false } });
    assert.equal(patched.json.product.available, false);
    assert.equal(patched.json.product.name, evil);
    assert.match(await (await fetch(t.url + '/')).text(), /Εξαντλήθηκε/);

    assert.equal((await c.req('PATCH', `/api/admin/products/${p.id}`, { body: { visible: false } })).status, 200);
    assert.ok(!(await (await fetch(t.url + '/')).text()).includes('&lt;img src=x'), 'hidden products are not shown');

    assert.equal((await c.req('PATCH', `/api/admin/products/${p.id}`, { body: { price_cents: 1 } })).status, 400);
    assert.equal((await c.req('PUT', '/api/admin/products/abc', { body: {} })).status, 400);
    assert.equal((await c.req('PUT', '/api/admin/products/99999', { body: { category_id: cat, name: 'x', price: '1' } })).status, 404);
    assert.equal((await c.req('DELETE', `/api/admin/products/${p.id}`)).status, 200);
    assert.equal((await c.req('DELETE', `/api/admin/products/${p.id}`)).status, 404);
  });

  test('categories: create, reorder, cannot delete when in use', async () => {
    const c = client(t.url);
    await c.login();
    const created = await c.req('POST', '/api/admin/categories', { body: { name: 'Γλυκά', name_en: 'Desserts' } });
    assert.equal(created.status, 201);
    const id = created.json.id;
    const prod = await c.req('POST', '/api/admin/products', { body: { category_id: id, name: 'Κρέπα', price: '4' } });
    const del = await c.req('DELETE', `/api/admin/categories/${id}`);
    assert.equal(del.status, 400);
    assert.match(del.json.error, /still has 1 product/);
    await c.req('DELETE', `/api/admin/products/${prod.json.product.id}`);
    const ids = created.json.categories.map((x) => x.id).reverse();
    const re = await c.req('POST', '/api/admin/categories/reorder', { body: { ids } });
    assert.deepEqual(re.json.categories.map((x) => x.id), ids);
    assert.equal((await c.req('POST', '/api/admin/categories/reorder', { body: { ids: ids.slice(1) } })).status, 400);
    assert.equal((await c.req('DELETE', `/api/admin/categories/${id}`)).status, 200);
  });

  test('settings are validated and shown on the site', async () => {
    const c = client(t.url);
    await c.login();
    const { settings } = (await c.req('GET', '/api/admin/data')).json;
    const bad = await c.req('PUT', '/api/admin/settings', { body: { ...settings, facebook: 'javascript:alert(1)' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, 'facebook');
    const good = await c.req('PUT', '/api/admin/settings', {
      body: { ...settings, announcement: 'Ανοιχτά <b>όλο</b> το καλοκαίρι', phone: '+30 22540 12345', lat: '39.8759', lng: '25.0623', instagram: '@kbros' }
    });
    assert.equal(good.status, 200);
    const page = await (await fetch(t.url + '/')).text();
    assert.ok(page.includes('Ανοιχτά &lt;b&gt;όλο&lt;/b&gt; το καλοκαίρι'));
    assert.ok(page.includes('href="tel:+302254012345"'));
    assert.ok(page.includes('https://www.instagram.com/kbros/'));
    assert.ok(page.includes('openstreetmap.org/export/embed.html'));
  });

  test('photos: checked, re-encoded without metadata, replaced and cleaned up', async () => {
    const c = client(t.url);
    await c.login();
    const cat = (await c.req('GET', '/api/admin/data')).json.categories[0].id;
    const { product } = (await c.req('POST', '/api/admin/products', { body: { category_id: cat, name: 'Photo test', price: '1' } })).json;
    const url = `/api/admin/products/${product.id}/image`;

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="100" height="100"/></svg>');
    assert.equal((await c.req('PUT', url, { raw: svg, type: 'image/png' })).status, 400);
    assert.equal((await c.req('PUT', url, { raw: svg, type: 'image/svg+xml' })).status, 415);
    assert.equal((await c.req('PUT', url, { raw: Buffer.from('not an image at all'), type: 'image/jpeg' })).status, 400);
    const truncated = (await jpeg()).subarray(0, 300);
    assert.equal((await c.req('PUT', url, { raw: truncated, type: 'image/jpeg' })).status, 400);
    assert.equal((await c.req('PUT', url, { raw: await jpeg(), type: 'image/jpeg', headers: { 'x-csrf-token': 'nope' } })).status, 403);

    const withExif = await jpeg(2400, 1800, { IFD0: { Copyright: 'SECRET-OWNER-INFO', Artist: 'SECRET-OWNER-INFO' } });
    assert.ok(withExif.includes('SECRET-OWNER-INFO'));
    const up = await c.req('PUT', url, { raw: withExif, type: 'image/jpeg' });
    assert.equal(up.status, 200, up.text);
    const image = up.json.product.image;
    assert.match(image, /^[a-f0-9]{32}$/);

    for (const [suffix, max] of [['sm', 480], ['lg', 1200]]) {
      const res = await fetch(`${t.url}/uploads/${image}-${suffix}.webp`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'image/webp');
      assert.match(res.headers.get('cache-control'), /immutable/);
      const buf = Buffer.from(await res.arrayBuffer());
      assert.ok(!buf.includes('SECRET-OWNER-INFO'), 'metadata must be removed');
      const meta = await sharp(buf).metadata();
      assert.equal(meta.format, 'webp');
      assert.equal(Math.max(meta.width, meta.height), max);
      assert.equal(meta.exif, undefined);
    }
    const page = await (await fetch(t.url + '/')).text();
    assert.ok(page.includes(`/uploads/${image}-sm.webp`));

    const second = await c.req('PUT', url, { raw: await jpeg(300, 300), type: 'image/jpeg' });
    assert.equal(second.status, 200);
    assert.notEqual(second.json.product.image, image);
    assert.ok(!fs.existsSync(path.join(t.config.uploadsDir, `${image}-sm.webp`)), 'old photo deleted');

    const image2 = second.json.product.image;
    assert.equal((await c.req('DELETE', `/api/admin/products/${product.id}`)).status, 200);
    assert.ok(!fs.existsSync(path.join(t.config.uploadsDir, `${image2}-lg.webp`)), 'photo deleted with product');
    assert.equal((await c.req('PUT', url, { raw: await jpeg(), type: 'image/jpeg' })).status, 404);
    assert.deepEqual(fs.readdirSync(t.config.uploadsDir), [], 'no files left behind');
  });

  test('oversized requests are refused', async () => {
    const c = client(t.url);
    await c.login();
    const big = await c.req('PUT', '/api/admin/settings', { body: JSON.stringify({ name: 'x'.repeat(200 * 1024) }) });
    assert.equal(big.status, 413);
  });

  test('password change logs out other devices', async () => {
    const a = client(t.url);
    const b = client(t.url);
    await a.login();
    await b.login();
    assert.equal((await a.req('POST', '/api/admin/password', { body: { current: 'not it at all', password: 'a brand new password' } })).json.field, 'current');
    assert.equal((await a.req('POST', '/api/admin/password', { body: { current: PASSWORD, password: 'short' } })).json.field, 'password');
    assert.equal((await a.req('POST', '/api/admin/password', { body: { current: PASSWORD, password: 'a brand new password' } })).status, 200);
    assert.equal((await a.req('GET', '/api/admin/data')).status, 200);
    assert.equal((await b.req('GET', '/api/admin/data')).status, 401);
    assert.equal((await client(t.url).login('owner', PASSWORD)).status, 401);
    assert.equal((await a.req('POST', '/api/admin/password', { body: { current: 'a brand new password', password: PASSWORD } })).status, 200);
  });

  test('logout ends the session on the server', async () => {
    const c = client(t.url);
    await c.login();
    const saved = c.cookie;
    assert.equal((await c.req('POST', '/api/admin/logout')).status, 200);
    c.cookie = saved; // reuse the old cookie
    assert.equal((await c.req('GET', '/api/admin/data')).status, 401);
  });

  test('expired and idle sessions are rejected', async () => {
    const c = client(t.url);
    await c.login();
    t.db.prepare('UPDATE sessions SET last_seen = ?').run(Date.now() - 49 * 3600 * 1000);
    assert.equal((await c.req('GET', '/api/admin/data')).status, 401);
    await c.login();
    t.db.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() - 1000);
    assert.equal((await c.req('GET', '/api/admin/data')).status, 401);
  });

  test('database stores only hashes of session tokens and passwords', async () => {
    const c = client(t.url);
    await c.login();
    const token = c.cookie.split('=')[1];
    const rows = t.db.prepare('SELECT id_hash FROM sessions').all();
    assert.ok(rows.every((r) => r.id_hash !== token && /^[a-f0-9]{64}$/.test(r.id_hash)));
    const user = t.db.prepare('SELECT password_hash FROM users').get();
    assert.ok(!user.password_hash.includes(PASSWORD));
  });
});

describe('login rate limit', () => {
  let t;
  before(async () => { t = await startApp(); });
  after(() => t.close());

  test('too many wrong passwords are blocked, even with the right one', async () => {
    const c = client(t.url);
    let last;
    for (let i = 0; i < 11; i++) last = await c.login('owner', `wrong password ${i}`);
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get('retry-after')) > 0);
    assert.equal((await c.login()).status, 429);
  });
});

describe('HTTPS-only cookies', () => {
  let t;
  before(async () => { t = await startApp({ cookieSecure: true, trustProxy: 1 }); });
  after(() => t.close());

  test('login over plain HTTP is refused with an explanation', async () => {
    const r = await client(t.url).login();
    assert.equal(r.status, 400);
    assert.match(r.json.error, /HTTPS/);
  });

  test('behind an HTTPS proxy the cookie is Secure and __Host- prefixed', async () => {
    const c = client(t.url);
    const r = await c.req('POST', '/api/admin/login', { body: { username: 'owner', password: PASSWORD }, headers: { 'x-forwarded-proto': 'https' } });
    assert.equal(r.status, 200);
    assert.match(c.lastSetCookie, /^__Host-kbros_sid=/);
    assert.match(c.lastSetCookie, /Secure/);
  });
});
