// Tiny HTML templating with escaping by default.
//   html`<p>${userText}</p>`  -> userText is escaped
//   raw(trustedMarkup)        -> inserted as is (only for markup built here)
// Attribute values must always be quoted in templates.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"'`]/g, (c) => ESCAPES[c]);
}

class Raw {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export const raw = (value) => new Raw(String(value));

function render(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof Raw) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');
  return escapeHtml(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Raw(out);
}

// Only allow link schemes we generate ourselves; anything else becomes "#".
export function safeHref(url) {
  if (typeof url !== 'string') return '#';
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  if (url.startsWith('#')) return url;
  try {
    const u = new URL(url);
    if (['https:', 'http:', 'mailto:', 'tel:'].includes(u.protocol)) return u.href;
  } catch { /* fall through */ }
  return '#';
}

// JSON for <script type="application/ld+json">: "<" is escaped so the data
// can never close the script element.
export function jsonForScript(value) {
  return raw(JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029'));
}
