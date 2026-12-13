// Public menu page, rendered on the server.
import { html, raw, safeHref, jsonForScript } from './html.js';
import { STRINGS, pick, formatPrice } from '../i18n.js';
import { DAY_KEYS, DAY_NAMES, openStatus, describeStatus, zonedNow } from '../../public/js/hours.js';
import { IMAGE_ID_RE } from '../images.js';

const ICONS = {
  phone: '<path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z"/>',
  email: '<path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2.2V17h16V7.2l-8 5.3-8-5.3zM5.4 7l6.6 4.4L18.6 7H5.4z"/>',
  instagram: '<path d="M7.5 2h9A5.5 5.5 0 0 1 22 7.5v9a5.5 5.5 0 0 1-5.5 5.5h-9A5.5 5.5 0 0 1 2 16.5v-9A5.5 5.5 0 0 1 7.5 2zm0 2A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20h9a3.5 3.5 0 0 0 3.5-3.5v-9A3.5 3.5 0 0 0 16.5 4h-9zM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm5.3-3.2a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z"/>',
  facebook: '<path d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.8c0-.9.3-1.5 1.6-1.5h1.7V4.4a22 22 0 0 0-2.5-.1c-2.4 0-4.1 1.5-4.1 4.2v2.3H7.5V14h2.7v8h3.3z"/>',
  pin: '<path d="M12 2a7 7 0 0 1 7 7c0 5.2-7 13-7 13S5 14.2 5 9a7 7 0 0 1 7-7zm0 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"/>'
};
const icon = (name) => raw(`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`);

function imageTag(id, alt, { sizes, eager = false, cls }) {
  if (typeof id !== 'string' || !IMAGE_ID_RE.test(id)) return '';
  return html`<img class="${cls}" src="/uploads/${id}-sm.webp" srcset="/uploads/${id}-sm.webp 480w, /uploads/${id}-lg.webp 1200w" sizes="${sizes}" alt="${alt}" width="480" height="480" ${raw(eager ? '' : 'loading="lazy" ')}decoding="async">`;
}

function directionsUrl(s, lang) {
  if (s.maps_url) return s.maps_url;
  if (s.lat !== null && s.lng !== null) return `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;
  const address = pick(s, 'address', lang);
  if (address) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  return '';
}

function mapEmbed(s, t) {
  if (s.lat === null || s.lng === null) return '';
  const d = 0.006;
  const bbox = [s.lng - d * 1.6, s.lat - d, s.lng + d * 1.6, s.lat + d].map((n) => n.toFixed(6)).join(',');
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${s.lat},${s.lng}`;
  return html`<div class="map"><iframe src="${src}" title="${t.mapTitle}" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin"></iframe></div>`;
}

function menuItem(p, lang, t) {
  const name = pick(p, 'name', lang);
  const desc = pick(p, 'description', lang);
  const soldOut = !p.available;
  return html`
          <li class="item${p.image ? ' has-img' : ''}${soldOut ? ' is-soldout' : ''}">
            ${p.image ? imageTag(p.image, name, { sizes: '84px', cls: 'item-img' }) : ''}
            <div class="item-text">
              <p class="item-line"><span class="item-name">${name}</span>${p.featured ? html`<span class="fav-mark" title="${t.favourite}"><span aria-hidden="true">★</span><span class="sr">${t.favourite}</span></span>` : ''}<span class="leader" aria-hidden="true"></span><span class="price">${formatPrice(p.price_cents, lang)}</span></p>
              ${desc ? html`<p class="item-desc">${desc}</p>` : ''}
              ${soldOut ? html`<p class="soldout">${t.soldOut}</p>` : ''}
            </div>
          </li>`;
}

function favItem(p, lang, t) {
  const name = pick(p, 'name', lang);
  const soldOut = !p.available;
  return html`
          <li class="fav${soldOut ? ' is-soldout' : ''}">
            ${p.image ? imageTag(p.image, name, { sizes: '64px', cls: 'fav-img' }) : ''}
            <span class="fav-name">${name}</span>
            <span class="fav-price">${soldOut ? t.soldOut : formatPrice(p.price_cents, lang)}</span>
          </li>`;
}

function hoursList(s, lang, t, today) {
  return html`
        <ul class="hours">
          ${DAY_KEYS.map((key, i) => {
            const d = s.hours[key];
            const value = d.closed ? t.closed : `${d.open} – ${d.close}`;
            return html`<li${raw(i === today ? ' class="is-today"' : '')}><span class="day">${DAY_NAMES[lang][i]}${i === today ? html` <span class="today">${t.today}</span>` : ''}</span><span class="leader" aria-hidden="true"></span><span class="time">${value}</span></li>`;
          })}
        </ul>`;
}

function structuredData(s, menu, baseUrl, lang) {
  const spec = DAY_KEYS.map((key, i) => ({ key, i, d: s.hours[key] }))
    .filter(({ d }) => !d.closed)
    .map(({ i, d }) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: `https://schema.org/${DAY_NAMES.en[i]}`,
      opens: d.open,
      closes: d.close
    }));
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FastFoodRestaurant',
    name: s.name,
    url: baseUrl + (lang === 'en' ? '/en' : '/'),
    image: `${baseUrl}/img/og.png`,
    logo: `${baseUrl}/img/apple-touch-icon.png`,
    servesCuisine: ['Sandwiches', 'Hot dogs', 'Fast food'],
    priceRange: '€',
    hasMenu: `${baseUrl}${lang === 'en' ? '/en' : '/'}#menu`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: pick(s, 'address', lang) || undefined,
      addressRegion: lang === 'en' ? 'Lemnos' : 'Λήμνος',
      addressCountry: 'GR'
    },
    openingHoursSpecification: spec
  };
  if (s.phone) data.telephone = s.phone;
  if (s.email) data.email = s.email;
  if (s.lat !== null && s.lng !== null) data.geo = { '@type': 'GeoCoordinates', latitude: s.lat, longitude: s.lng };
  const same = [s.instagram && `https://www.instagram.com/${s.instagram}/`, s.facebook].filter(Boolean);
  if (same.length) data.sameAs = same;
  void menu;
  return data;
}

export function renderSite({ settings: s, menu, lang, baseUrl, asset, timeZone, now = new Date() }) {
  const t = STRINGS[lang];
  const other = lang === 'el' ? 'en' : 'el';
  const path = lang === 'en' ? '/en' : '/';
  const otherPath = other === 'en' ? '/en' : '/';
  const zoned = zonedNow(now, timeZone);
  const status = openStatus(s.hours, zoned);
  const statusText = describeStatus(status, lang);
  const tagline = pick(s, 'tagline', lang);
  const about = pick(s, 'about', lang);
  const announcement = pick(s, 'announcement', lang);
  const address = pick(s, 'address', lang);
  const hoursNote = pick(s, 'hours_note', lang);
  const directions = directionsUrl(s, lang);
  const favourites = menu.flatMap((c) => c.products).filter((p) => p.featured);
  const title = `${s.name} · ${t.footer}`;
  const description = tagline || t.defaultDescription;
  const phoneHref = s.phone ? `tel:${s.phone.replace(/[^\d+]/g, '')}` : '';
  const hasContact = Boolean(s.phone || s.email || s.instagram || s.facebook || about);

  return html`<!doctype html>
<html lang="${t.htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="#0a0a0a">
<meta name="color-scheme" content="dark">
<link rel="canonical" href="${baseUrl}${path}">
<link rel="alternate" hreflang="el" href="${baseUrl}/">
<link rel="alternate" hreflang="en" href="${baseUrl}/en">
<link rel="alternate" hreflang="x-default" href="${baseUrl}/">
<meta property="og:type" content="restaurant">
<meta property="og:site_name" content="${s.name}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${baseUrl}${path}">
<meta property="og:image" content="${baseUrl}/img/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="${t.ogLocale}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="stylesheet" href="${asset('/css/site.css')}">
<script type="application/ld+json">${jsonForScript(structuredData(s, menu, baseUrl, lang))}</script>
</head>
<body>
<a class="skip" href="#menu">${t.skip}</a>
<header class="topbar">
  <div class="wrap topbar-in">
    <a class="brand" href="${path}"><img src="/img/wordmark.svg" alt="${s.name}" width="112" height="47"></a>
    <nav class="nav" aria-label="${t.nav.menu}">
      <a href="#menu">${t.nav.menu}</a>
      <a href="#hours">${t.nav.hours}</a>
      <a href="#location">${t.nav.location}</a>
      ${hasContact ? html`<a href="#contact">${t.nav.contact}</a>` : ''}
    </nav>
    <a class="lang" href="${otherPath}" hreflang="${other}" lang="${other}" title="${t.switchLang}">${t.switchLangShort}</a>
  </div>
</header>
<div class="awning" aria-hidden="true"><div class="awning-cloth"></div></div>
${announcement ? html`<p class="notice" role="note">${announcement}</p>` : ''}
<main>
  <section class="hero" aria-labelledby="hero-title">
    <h1 id="hero-title" class="sr">${s.name}</h1>
    <div class="hero-logo" data-logo3d data-label="${s.name}">
      <img class="hero-fallback" src="/img/logo-3d.webp" alt="${s.name}" width="1100" height="550" fetchpriority="high">
    </div>
    <div class="hero-text wrap">
      <p class="status ${status.open ? 'is-open' : 'is-closed'}" data-status data-lang="${lang}" data-tz="${timeZone}" data-hours="${JSON.stringify(s.hours)}" aria-live="polite"><strong data-status-label>${statusText.label}</strong><span data-status-detail>${statusText.detail ? ` · ${statusText.detail}` : ''}</span></p>
      ${tagline ? html`<p class="tagline">${tagline}</p>` : ''}
      <p class="hero-cta">
        <a class="btn" href="#menu">${t.seeMenu}</a>
        ${directions ? html`<a class="link-arrow" href="${safeHref(directions)}" target="_blank" rel="noopener noreferrer">${t.directions} <span aria-hidden="true">→</span></a>` : ''}
      </p>
    </div>
  </section>

  <section id="menu" class="menu" aria-labelledby="menu-title">
    <div class="wrap">
      <h2 id="menu-title" class="menu-title">${t.menuTitle}</h2>
      ${menu.length === 0 ? html`<p class="empty">${t.menuEmpty}</p>` : html`
      <nav class="cat-nav" aria-label="${t.categories}">
        <div class="cat-nav-in">
          ${menu.map((c) => html`<a href="#cat-${c.id}" data-cat-link="${c.id}">${pick(c, 'name', lang)}</a>`)}
        </div>
      </nav>
      ${favourites.length ? html`
      <section class="favs" aria-labelledby="favs-title">
        <h3 id="favs-title" class="favs-title">${t.favourites}</h3>
        <ul class="fav-list">${favourites.map((p) => favItem(p, lang, t))}
        </ul>
      </section>` : ''}
      <div class="cats">
      ${menu.map((c) => html`
        <section class="cat" id="cat-${c.id}" data-cat="${c.id}" aria-labelledby="cat-${c.id}-title">
          <h3 class="cat-title" id="cat-${c.id}-title"><span>${pick(c, 'name', lang)}</span></h3>
          <ul class="items">${c.products.map((p) => menuItem(p, lang, t))}
          </ul>
        </section>`)}
      </div>`}
    </div>
  </section>

  <section class="info" aria-label="${t.contactTitle}">
    <div class="wrap info-grid">
      <div class="info-col" id="hours">
        <h2 class="info-title"><span>${t.hoursTitle}</span></h2>
        ${hoursList(s, lang, t, zoned.day)}
        ${hoursNote ? html`<p class="note">${hoursNote}</p>` : ''}
      </div>
      <div class="info-col" id="location">
        <h2 class="info-title"><span>${t.locationTitle}</span></h2>
        ${address ? html`<p class="address">${address}</p>` : ''}
        ${mapEmbed(s, t)}
        ${directions ? html`<p><a class="link-arrow" href="${safeHref(directions)}" target="_blank" rel="noopener noreferrer">${t.openInMaps} <span aria-hidden="true">→</span></a></p>` : ''}
      </div>
      ${hasContact ? html`<div class="info-col" id="contact">
        <h2 class="info-title"><span>${t.contactTitle}</span></h2>
        <ul class="contact">
          ${s.phone ? html`<li><a href="${safeHref(phoneHref)}">${icon('phone')}<span>${s.phone}</span></a></li>` : ''}
          ${s.email ? html`<li><a href="${safeHref(`mailto:${s.email}`)}">${icon('email')}<span>${s.email}</span></a></li>` : ''}
          ${s.instagram ? html`<li><a href="${safeHref(`https://www.instagram.com/${s.instagram}/`)}" target="_blank" rel="noopener noreferrer">${icon('instagram')}<span>@${s.instagram}</span></a></li>` : ''}
          ${s.facebook ? html`<li><a href="${safeHref(s.facebook)}" target="_blank" rel="noopener noreferrer">${icon('facebook')}<span>Facebook</span></a></li>` : ''}
        </ul>
        ${about ? html`<p class="about">${about}</p>` : ''}
      </div>` : ''}
    </div>
  </section>
</main>
<footer class="footer">
  <div class="wrap footer-in">
    <img src="/img/wordmark.svg" alt="${s.name}" width="86" height="36">
    <span>${t.footer} · © ${String(now.getFullYear())}</span>
    <nav class="footer-links" aria-label="${t.footer}">
      <a href="${otherPath}" hreflang="${other}" lang="${other}">${t.switchLang}</a>
      <a class="admin-link" href="/admin" rel="nofollow">Admin</a>
    </nav>
  </div>
</footer>
<script type="module" src="${asset('/js/site.js')}"></script>
<script defer src="/vendor/three-r128/three.min.js"></script>
<script defer src="/vendor/three-r128/RoomEnvironment.js"></script>
<script defer src="${asset('/js/logo3d.js')}"></script>
</body>
</html>
`;
}

export function renderNotFound({ lang = 'el', asset }) {
  const t = STRINGS[lang];
  return html`<!doctype html>
<html lang="${t.htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>404 · Kbros</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${asset('/css/site.css')}">
</head>
<body class="error-page">
<main class="error-box">
  <img src="/img/wordmark.svg" alt="Kbros" width="220" height="92">
  <h1>404</h1>
  <p>${t.notFound}</p>
  <a class="btn btn-red" href="${lang === 'en' ? '/en' : '/'}">${t.backHome}</a>
</main>
</body>
</html>
`;
}

export function renderError({ asset }) {
  return html`<!doctype html>
<html lang="el">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Kbros</title>
<link rel="stylesheet" href="${asset('/css/site.css')}">
</head>
<body class="error-page">
<main class="error-box">
  <img src="/img/wordmark.svg" alt="Kbros" width="220" height="92">
  <p>Κάτι πήγε στραβά. Δοκίμασε ξανά σε λίγο.<br><span lang="en">Something went wrong. Please try again shortly.</span></p>
  <a class="btn btn-red" href="/">Kbros</a>
</main>
</body>
</html>
`;
}
