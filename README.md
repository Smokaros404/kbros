# Kbros · cantina menu website (Lemnos, Greece)

A dark, black-and-red menu website for **Kbros** with the spinning 3D logo,
in Greek and English, plus a password-protected **admin dashboard** where the
owner manages products, photos, categories, opening hours and contact details
from a phone or computer.

- Public site: `/` (Greek) and `/en` (English)
- Admin dashboard: `/admin`

## What the owner can do in the admin

- **Products**: add, edit, delete, photo upload (photos are resized
  automatically), price, Greek + English name and description.
  Quick switches: *Available* (off = "Sold out"), *On menu* (hide without
  deleting), ★ *Favourite* (shown at the top). Change order with the arrows.
- **Categories**: add, rename, reorder, delete (only when empty).
- **Business info**: name, tagline, a red announcement bar (e.g. "Closed for
  the winter"), opening hours per day (late hours such as 18:00–02:00 work),
  address and map, phone, email, Instagram, Facebook, "About" text.
- **Account**: change password (logs out every other device).

The site shows "Open now / Closed" using Greek time, so it is right for
visitors abroad too.

## Run it on your computer

Needs [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run create-admin     # choose a username and password (10+ characters)
npm run seed:demo        # optional: example products to see the design
npm run dev
```

Open <http://localhost:3000> and <http://localhost:3000/admin>.

## Put it online

The site is a small Node.js server that keeps its data in the `data/` folder
(an SQLite database and the photos). Any host that runs Node.js **and keeps
files on disk** works. It must be served over **HTTPS** (the admin login
refuses plain HTTP in production).

### Option A: a small VPS with Docker (recommended, about €5/month)

1. Point your domain (e.g. `kbros.gr`) to the server's IP address (DNS "A" record).
2. On the server:
   ```bash
   git clone <this repository> kbros && cd kbros
   cp .env.example .env        # set DOMAIN and PUBLIC_URL to your domain
   docker compose up -d --build
   docker compose exec app node scripts/create-admin.js
   ```
   [Caddy](https://caddyserver.com) gets and renews the HTTPS certificate automatically.
3. Visit `https://your-domain/admin` and log in.

### Option B: Render (quickest, works from a phone)

1. Open <https://render.com/deploy?repo=https://github.com/Smokaros404/kbros>
   and sign in (a GitHub account works).
2. Render reads `render.yaml` and asks for **ADMIN_PASSWORD**: choose one
   with at least 10 characters. The username is `owner`.
3. Tap **Deploy**. After a few minutes the site is at
   `https://kbros-xxxx.onrender.com` and the admin at `/admin`.

This uses Render's **free plan as a preview**: the server sleeps after a while
without visitors (the first visit then takes about a minute), and its files
are reset whenever it restarts, so **changes made in the admin do not last**.
`PREVIEW_MODE=true` refills the menu with example products after each restart
and shows a notice in the admin.

**Render with a disk (for the real site):** in the service's settings switch
to a paid instance type, add a **Disk** with mount path `/var/data`, then set
the environment variables `DATA_DIR=/var/data`, `PREVIEW_MODE=false` and
`PUBLIC_URL` (your address), and redeploy. Products and photos are then kept.

### Option C: another Node.js host (Railway, Fly.io, ...)

- Start command: `npm start` (install command: `npm ci --omit=dev`).
- Attach a **persistent disk/volume** and set `DATA_DIR` to its path,
  otherwise products and photos are lost on every redeploy.
- Set `NODE_ENV=production`, `TRUST_PROXY=1`, `PUBLIC_URL=https://your-domain`.
- Create the owner account once with `ADMIN_USERNAME` and `ADMIN_PASSWORD`,
  then remove those two variables.

### Settings (environment variables)

| Variable | Default | What it does |
|---|---|---|
| `NODE_ENV` | – | Set to `production` on the live site (Secure cookies, HSTS). |
| `PUBLIC_URL` | – | Full site address, e.g. `https://kbros.gr`. Used for Google and share links. |
| `TRUST_PROXY` | off | `1` when one proxy in front handles HTTPS (Caddy, Render, ...). |
| `PORT` | `3000` | Port to listen on. |
| `DATA_DIR` | `./data` | Database and photos. **Back this up.** |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | – | First start only: creates the owner account. |
| `SESSION_IDLE_HOURS` | `48` | Log out after this long without activity. |
| `SESSION_MAX_DAYS` | `7` | Log out after this long in any case. |
| `COOKIE_SECURE` | on in production | `false` only to test over plain HTTP on a local network. |
| `PREVIEW_MODE` | off | `true` on a preview server whose files are reset on restart: fills an empty menu with examples and warns in the admin. |

## Backups

```bash
npm run backup        # or: docker compose exec app node scripts/backup.js
```

This writes a consistent copy of the database and photos to
`data/backups/kbros-<date>/`, even while the site is running. Copy that folder
somewhere safe (your computer, cloud storage) regularly.

Forgot the admin password? Run `npm run create-admin` again with the same
username to set a new one.

## Security

- Passwords stored only as **scrypt** hashes; no default password exists.
- Login is **rate-limited** (10 failed tries per 15 minutes per address, plus a
  global limit), takes the same time whether or not the username exists, and
  answers with one generic message.
- Sessions: random 256-bit token in an `HttpOnly`, `SameSite=Strict`,
  `Secure`, `__Host-` cookie; only its SHA-256 is stored. Idle and absolute
  timeouts; logout and password change end sessions on the server.
- Every change needs a per-session **CSRF token**, a same-origin request and a
  JSON (or image) body.
- All input is validated on the server (types, lengths, https-only links,
  price format, time format); all output is HTML-escaped, and stored text is
  never inserted as HTML.
- Strict **Content-Security-Policy** (only this site's own scripts, no inline
  scripts or styles, no framing), plus `nosniff`, Referrer-Policy,
  Permissions-Policy and HSTS.
- Photos: only JPEG/PNG/WebP (checked by their contents), size and pixel
  limits, re-encoded to WebP, which removes hidden data such as GPS location.
  Random file names; old files are deleted.
- No third-party scripts or CDNs: Three.js is served from this site.
- Dependencies: 5 well-known packages, `npm audit` clean, and dependency
  install scripts are turned off (`.npmrc`).
- The app runs as a non-root user in Docker.

## Development

```bash
npm test              # automated tests (hours, validation, escaping, API security)
npm run dev           # restarts on server changes
```

Project layout:

```
server.js               start-up, first admin account, housekeeping
src/app.js              security headers, static files, pages
src/routes/admin.js     admin API (login, products, categories, settings)
src/views/site.js       public page (server-rendered, escaped by default)
src/validate.js         all input checks
src/store.js, db.js     SQLite data access and schema
src/security/           passwords, sessions, rate limits
src/images.js           photo checks and re-encoding
public/js/logo3d.js     the 3D spinning logo
public/js/hours.js      opening-hours logic (used by server and browser)
public/admin/           admin dashboard
```

### The 3D logo

`public/js/logo3d.js` is the owner's `KBROS_3D_Spinning_Logo.html` design
(model, materials, lights and spin unchanged), embedded in the page. It uses
Three.js r128, served from `public/vendor/three-r128/` (copied unchanged from
the official `three@0.128.0` npm package). Visitors whose device has no
WebGL see `public/img/logo-3d.webp`, a still image of the same logo.

The 2D header wordmark and the favicon are drawn by `npm run build:wordmark`
from the Luckiest Guy font in `assets-src/`.

## Credits and licences

- [Three.js](https://threejs.org) r128: MIT licence (`public/vendor/three-r128/LICENSE.txt`).
- Luckiest Guy font by Astigmatic: Apache License 2.0 (`assets-src/LICENSE-LuckiestGuy.txt`).
- Fira Sans and Fira Sans Extra Condensed (site lettering): SIL Open Font License 1.1 (`public/fonts/OFL.txt`).
- Map: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
