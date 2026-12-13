// Input validation for everything the admin can send.
// Every value is checked for type and length and cleaned of control
// characters; links must be https; numbers must be in range.

export class ValidationError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
    this.status = 400;
  }
}

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const CONTROL_SINGLE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const CONTROL_MULTI = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

export function text(input, key, { label = key, max, required = false, multiline = false } = {}) {
  let v = input?.[key];
  if (v === undefined || v === null) v = '';
  if (typeof v === 'number') v = String(v);
  if (typeof v !== 'string') throw new ValidationError(key, `${label} must be text.`);
  v = v.normalize('NFC').replace(/\r\n?/g, '\n');
  if (multiline) {
    v = v.replace(CONTROL_MULTI, '').replace(/\t/g, ' ').replace(/[ ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  } else {
    v = v.replace(/[\n\t]+/g, ' ').replace(CONTROL_SINGLE, '').replace(/ {2,}/g, ' ');
  }
  v = v.trim();
  if (required && !v) throw new ValidationError(key, `${label} is required.`);
  if ([...v].length > max) throw new ValidationError(key, `${label} must be at most ${max} characters.`);
  return v;
}

export function bool(input, key, { label = key, fallback } = {}) {
  const v = input?.[key];
  if (v === undefined && fallback !== undefined) return fallback;
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  throw new ValidationError(key, `${label} must be true or false.`);
}

export function id(value, label = 'id') {
  const n = typeof value === 'string' && /^\d{1,10}$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(n) || n < 1) throw new ValidationError(label, `Invalid ${label}.`);
  return n;
}

export function idList(input, key) {
  const v = input?.[key];
  if (!Array.isArray(v) || v.length > 1000) throw new ValidationError(key, 'Invalid order.');
  const ids = v.map((x) => id(x));
  if (new Set(ids).size !== ids.length) throw new ValidationError(key, 'Invalid order.');
  return ids;
}

// "4.50", "4,50", "4", 4.5 -> 450 (cents). Up to 9999.99.
export function price(input, key = 'price') {
  let v = input?.[key];
  if (typeof v === 'number' && Number.isFinite(v)) v = v.toFixed(2);
  if (typeof v !== 'string') throw new ValidationError(key, 'Price is required.');
  v = v.trim().replace(/\s|€/g, '').replace(',', '.');
  const m = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(v);
  if (!m) throw new ValidationError(key, 'Price must be a number like 4.50.');
  return Number(m[1]) * 100 + Number((m[2] || '0').padEnd(2, '0'));
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function time(v, field, label) {
  if (typeof v !== 'string' || !TIME_RE.test(v)) throw new ValidationError(field, `${label}: use a time like 09:30.`);
  return v;
}

export function httpsUrl(input, key, { label = key, max = 500, hosts = null } = {}) {
  const v = text(input, key, { label, max });
  if (!v) return '';
  let u;
  try {
    u = new URL(v);
  } catch {
    throw new ValidationError(key, `${label} must be a full link starting with https://`);
  }
  if (u.protocol !== 'https:' || u.username || u.password) {
    throw new ValidationError(key, `${label} must be a full link starting with https://`);
  }
  if (hosts && !hosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))) {
    throw new ValidationError(key, `${label} must be a link to ${hosts[0]}.`);
  }
  return u.href;
}

function coordinate(input, key, label, limit) {
  const raw = input?.[key];
  if (raw === undefined || raw === null || raw === '') return null;
  const n = typeof raw === 'string' ? Number(raw.trim().replace(',', '.')) : raw;
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > limit) {
    throw new ValidationError(key, `${label} must be a number between -${limit} and ${limit}.`);
  }
  return Math.round(n * 1e6) / 1e6;
}

/* ---------- entities ---------- */

export function category(input) {
  return {
    name: text(input, 'name', { label: 'Name (Greek)', max: 40, required: true }),
    name_en: text(input, 'name_en', { label: 'Name (English)', max: 40 })
  };
}

const PRODUCT_FIELDS = ['category_id', 'name', 'name_en', 'description', 'description_en', 'price', 'available', 'visible', 'featured'];

// partial = true: only the fields present are checked (quick toggles).
export function product(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('body', 'Invalid data.');
  const out = {};
  const has = (k) => !partial || Object.prototype.hasOwnProperty.call(input, k);
  if (partial && !PRODUCT_FIELDS.some((k) => k in input)) throw new ValidationError('body', 'Nothing to update.');

  if (has('category_id')) out.category_id = id(input.category_id, 'category_id');
  if (has('name')) out.name = text(input, 'name', { label: 'Name (Greek)', max: 80, required: true });
  if (has('name_en')) out.name_en = text(input, 'name_en', { label: 'Name (English)', max: 80 });
  if (has('description')) out.description = text(input, 'description', { label: 'Description (Greek)', max: 400, multiline: true });
  if (has('description_en')) out.description_en = text(input, 'description_en', { label: 'Description (English)', max: 400, multiline: true });
  if (has('price')) out.price_cents = price(input, 'price');
  for (const k of ['available', 'visible', 'featured']) {
    if (has(k)) out[k] = bool(input, k, { fallback: partial ? undefined : k !== 'featured' }) ? 1 : 0;
  }
  return out;
}

export function hours(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('hours', 'Invalid opening hours.');
  const out = {};
  for (const day of DAY_KEYS) {
    const d = input[day];
    if (!d || typeof d !== 'object') throw new ValidationError(`hours.${day}`, 'Invalid opening hours.');
    const closed = bool(d, 'closed', { label: 'Closed' });
    const open = time(d.open, `hours.${day}`, 'Opening time');
    const close = time(d.close, `hours.${day}`, 'Closing time');
    if (!closed && open === close) {
      throw new ValidationError(`hours.${day}`, 'Opening and closing time cannot be the same.');
    }
    out[day] = { closed, open, close };
  }
  return out;
}

export function settings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('body', 'Invalid data.');

  const phone = text(input, 'phone', { label: 'Phone', max: 30 });
  if (phone && !/^\+?[0-9 ()\-.]{5,30}$/.test(phone)) throw new ValidationError('phone', 'Phone may contain only digits, spaces and + ( ) - .');

  const email = text(input, 'email', { label: 'Email', max: 120 });
  if (email && !/^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}$/.test(email)) throw new ValidationError('email', 'Email address is not valid.');

  let instagram = text(input, 'instagram', { label: 'Instagram', max: 200 });
  if (instagram) {
    const m = /^(?:https?:\/\/(?:www\.)?instagram\.com\/)?@?([A-Za-z0-9._]{1,30})\/?(?:\?.*)?$/.exec(instagram);
    if (!m) throw new ValidationError('instagram', 'Instagram: enter your username, e.g. kbros.lemnos');
    instagram = m[1];
  }

  const lat = coordinate(input, 'lat', 'Latitude', 90);
  const lng = coordinate(input, 'lng', 'Longitude', 180);
  if ((lat === null) !== (lng === null)) throw new ValidationError('lat', 'Enter both latitude and longitude, or neither.');

  return {
    name: text(input, 'name', { label: 'Business name', max: 60, required: true }),
    tagline: text(input, 'tagline', { label: 'Tagline (Greek)', max: 140 }),
    tagline_en: text(input, 'tagline_en', { label: 'Tagline (English)', max: 140 }),
    about: text(input, 'about', { label: 'About (Greek)', max: 1000, multiline: true }),
    about_en: text(input, 'about_en', { label: 'About (English)', max: 1000, multiline: true }),
    announcement: text(input, 'announcement', { label: 'Announcement (Greek)', max: 200 }),
    announcement_en: text(input, 'announcement_en', { label: 'Announcement (English)', max: 200 }),
    address: text(input, 'address', { label: 'Address (Greek)', max: 160 }),
    address_en: text(input, 'address_en', { label: 'Address (English)', max: 160 }),
    phone,
    email,
    instagram,
    facebook: httpsUrl(input, 'facebook', { label: 'Facebook', hosts: ['facebook.com', 'fb.com'] }),
    maps_url: httpsUrl(input, 'maps_url', { label: 'Map link' }),
    lat,
    lng,
    hours: hours(input.hours),
    hours_note: text(input, 'hours_note', { label: 'Hours note (Greek)', max: 160 }),
    hours_note_en: text(input, 'hours_note_en', { label: 'Hours note (English)', max: 160 })
  };
}

export function username(value) {
  const v = text({ username: value }, 'username', { label: 'Username', max: 40, required: true });
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(v)) {
    throw new ValidationError('username', 'Username: 3-40 letters, digits, dot, dash or underscore.');
  }
  return v;
}
