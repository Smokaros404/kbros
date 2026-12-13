// Kbros admin dashboard.
// Everything is built with DOM methods and textContent: text typed in the
// admin is never inserted as HTML.

const DAYS = [
  ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'],
  ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']
];
const TABS = [
  ['products', 'Products'],
  ['categories', 'Categories'],
  ['business', 'Business info'],
  ['account', 'Account']
];

const state = {
  user: null,
  csrf: null,
  categories: [],
  products: [],
  settings: null,
  tab: 'products',
  preview: false,
  search: '',
  dirty: false
};

const app = document.getElementById('app');
const toasts = document.getElementById('toasts');

/* ================= helpers ================= */

const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'required', 'hidden', 'multiple', 'readOnly']);

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === '') continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

const euro = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const formatPrice = (cents) => euro.format(cents / 100);
const priceInput = (cents) => (cents / 100).toFixed(2);

function toast(message, { error = false } = {}) {
  const t = h('div', { class: `toast${error ? ' is-error' : ''}` }, message);
  toasts.append(t);
  setTimeout(() => t.remove(), error ? 6000 : 3000);
}

class ApiError extends Error {
  constructor(message, status, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

async function api(method, url, body, { image } = {}) {
  const headers = { Accept: 'application/json' };
  let payload;
  if (image) {
    headers['Content-Type'] = image.type;
    payload = image;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  if (method !== 'GET' && state.csrf) headers['X-CSRF-Token'] = state.csrf;

  let res;
  try {
    res = await fetch(`/api/admin${url}`, { method, headers, body: payload, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiError('No connection to the server. Check your internet and try again.', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.status === 401 && url !== '/login' && url !== '/session') {
    state.user = null;
    state.csrf = null;
    showLogin('Your session ended. Please log in again.');
    throw new ApiError('Please log in again.', 401);
  }
  if (!res.ok) throw new ApiError((data && data.error) || `Something went wrong (${res.status}).`, res.status, data && data.field);
  return data;
}

// Run an action, show any error as a toast. Returns false on error.
async function attempt(fn) {
  try {
    await fn();
    return true;
  } catch (err) {
    if (err.status !== 401) toast(err.message || 'Something went wrong.', { error: true });
    return false;
  }
}

function field(labelText, input, { hint, name } = {}) {
  const err = h('span', { class: 'field-error', hidden: true });
  const wrap = h('label', { dataset: { field: name || input.name || '' } }, labelText, hint ? h('span', { class: 'hint' }, hint) : null, input, err);
  return wrap;
}

function showFieldErrors(form, err) {
  form.querySelectorAll('.has-error').forEach((el) => el.classList.remove('has-error'));
  form.querySelectorAll('.field-error').forEach((el) => { el.hidden = true; el.textContent = ''; });
  if (!err || !err.field) return false;
  const key = String(err.field).split('.')[0];
  const wrap = form.querySelector(`[data-field="${CSS.escape(err.field)}"]`) || form.querySelector(`[data-field="${CSS.escape(key)}"]`);
  if (!wrap) return false;
  wrap.classList.add('has-error');
  const msg = wrap.querySelector('.field-error');
  if (msg) { msg.textContent = err.message; msg.hidden = false; }
  wrap.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const input = wrap.querySelector('input, select, textarea');
  if (input) input.focus({ preventScroll: true });
  return true;
}

function confirmLeave() {
  return !state.dirty || window.confirm('You have unsaved changes. Leave without saving?');
}

// Typing in a field that shows an error clears that error.
document.addEventListener('input', (e) => {
  const wrap = e.target.closest && e.target.closest('.has-error');
  if (!wrap) return;
  wrap.classList.remove('has-error');
  const msg = wrap.querySelector('.field-error');
  if (msg) { msg.hidden = true; msg.textContent = ''; }
});

window.addEventListener('beforeunload', (e) => {
  if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
});

/* ================= login ================= */

function showLogin(message) {
  state.dirty = false;
  document.querySelectorAll('dialog').forEach((d) => { if (d.open) d.close(); d.remove(); });
  const error = h('p', { class: 'form-error', role: 'alert', hidden: !message }, message || '');
  const username = h('input', { name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, maxlength: 100 });
  const password = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true, maxlength: 1000 });
  const submit = h('button', { class: 'btn btn-red', type: 'submit' }, 'Log in');
  const form = h('form', { class: 'login-card', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!username.value.trim() || !password.value) {
      error.textContent = 'Enter your username and password.';
      error.hidden = false;
      return;
    }
    submit.disabled = true;
    submit.textContent = 'Logging in…';
    try {
      const data = await api('POST', '/login', { username: username.value.trim(), password: password.value });
      state.user = data.user;
      state.csrf = data.csrfToken;
      state.preview = !!data.preview;
      password.value = '';
      await loadData();
      showShell();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      password.value = '';
      password.focus();
    } finally {
      submit.disabled = false;
      submit.textContent = 'Log in';
    }
  } },
  h('img', { src: '/img/wordmark.svg', alt: 'Kbros', width: 170, height: 71 }),
  h('h1', null, 'Admin'),
  error,
  field('Username', username),
  field('Password', password),
  submit);

  clear(app).append(h('main', { class: 'login' }, form));
  (username.value ? password : username).focus();
}

/* ================= data ================= */

async function loadData() {
  const data = await api('GET', '/data');
  state.categories = data.categories;
  state.products = data.products;
  state.settings = data.settings;
}

const categoryName = (id) => state.categories.find((c) => c.id === id)?.name || '';

function replaceProduct(p) {
  const i = state.products.findIndex((x) => x.id === p.id);
  if (i === -1) state.products.push(p); else state.products[i] = p;
}

function recountCategories() {
  for (const c of state.categories) c.product_count = state.products.filter((p) => p.category_id === c.id).length;
}

/* ================= shell ================= */

let view;

function showShell() {
  const fromHash = location.hash.slice(1);
  if (TABS.some(([k]) => k === fromHash)) state.tab = fromHash;

  const tabs = h('nav', { class: 'tabs', role: 'tablist', 'aria-label': 'Sections' },
    TABS.map(([key, label]) => h('button', {
      class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(state.tab === key), dataset: { tab: key },
      onclick: () => switchTab(key)
    }, label)));

  view = h('main', { class: 'main', id: 'view' });
  // append() skips empty parts (the preview note is often absent).
  append(clear(app), [
    h('header', { class: 'bar' },
      h('div', { class: 'bar-in' },
        h('div', { class: 'bar-brand' }, h('img', { src: '/img/wordmark.svg', alt: 'Kbros', width: 72, height: 30 }), 'Admin'),
        h('div', { class: 'bar-actions' },
          h('a', { class: 'btn btn-sm btn-ghost', href: '/', target: '_blank', rel: 'noopener' }, 'View site ↗'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: logout }, 'Log out')),
        tabs)),
    state.preview ? h('div', { class: 'preview-note', role: 'note' },
      'Preview server: changes are erased whenever the server restarts. ',
      'To keep them, give the server a disk and turn off PREVIEW_MODE (see README).') : null,
    view]);
  renderTab();
}

function switchTab(key) {
  if (key === state.tab || !confirmLeave()) return;
  state.dirty = false;
  state.tab = key;
  history.replaceState(null, '', `#${key}`);
  app.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === key)));
  renderTab();
  window.scrollTo(0, 0);
}

function renderTab() {
  clear(view);
  if (state.tab === 'products') renderProducts();
  else if (state.tab === 'categories') renderCategories();
  else if (state.tab === 'business') renderBusiness();
  else renderAccount();
}

async function logout() {
  if (!confirmLeave()) return;
  try { await api('POST', '/logout'); } catch { /* logged out anyway */ }
  state.user = null;
  state.csrf = null;
  state.dirty = false;
  showLogin();
}

/* ================= products ================= */

function renderProducts() {
  const search = h('input', {
    type: 'search', placeholder: 'Search products', 'aria-label': 'Search products', value: state.search,
    oninput: () => { state.search = search.value; drawList(); }
  });
  const list = h('div');

  append(view, [
    h('div', { class: 'view-head' },
      h('h1', null, 'Products'),
      h('button', { class: 'btn btn-red', type: 'button', onclick: () => openProduct(null), disabled: state.categories.length === 0 }, '+ Add product')),
    state.categories.length ? h('div', { class: 'search' }, search) : null,
    list
  ]);

  function drawList() {
    clear(list);
    if (state.categories.length === 0) {
      list.append(h('div', { class: 'empty-box' },
        h('p', null, 'Create a category first (for example “Sandwiches”), then add products to it.'),
        h('button', { class: 'btn btn-red', type: 'button', onclick: () => switchTab('categories') }, 'Go to categories')));
      return;
    }
    const q = state.search.trim().toLocaleLowerCase();
    const match = (p) => !q || [p.name, p.name_en, p.description, p.description_en].some((s) => s.toLocaleLowerCase().includes(q));
    let shown = 0;
    for (const c of state.categories) {
      const items = state.products.filter((p) => p.category_id === c.id);
      const visible = items.filter(match);
      if (q && visible.length === 0) continue;
      shown += visible.length;
      list.append(h('section', { class: 'group' },
        h('h2', { class: 'group-title' }, h('span', { lang: 'el' }, c.name), c.name_en ? h('span', { class: 'count' }, `· ${c.name_en}`) : null,
          h('span', { class: 'count' }, `(${items.length})`)),
        visible.length
          ? h('div', { class: 'rows' }, visible.map((p) => productRow(p, items, !q)))
          : h('p', { class: 'muted small' }, 'No products in this category yet.')));
    }
    if (q && shown === 0) list.append(h('p', { class: 'muted' }, 'No products match your search.'));
  }
  drawList();
  renderProducts.redraw = drawList;
}

function productRow(p, siblings, canMove) {
  const index = siblings.findIndex((x) => x.id === p.id);

  const toggle = (key, label) => {
    const input = h('input', { type: 'checkbox', checked: p[key], onchange: async () => {
      input.disabled = true;
      const ok = await attempt(async () => {
        const { product } = await api('PATCH', `/products/${p.id}`, { [key]: input.checked });
        replaceProduct(product);
      });
      if (!ok) input.checked = !input.checked;
      input.disabled = false;
      renderProducts.redraw();
    } });
    return h('label', { class: 'switch' }, input, label);
  };

  const fav = h('button', {
    class: `icon-btn${p.featured ? ' is-on' : ''}`, type: 'button',
    title: p.featured ? 'Remove from favourites' : 'Add to favourites',
    'aria-label': p.featured ? 'Remove from favourites' : 'Add to favourites',
    'aria-pressed': String(p.featured),
    onclick: async () => {
      fav.disabled = true;
      await attempt(async () => {
        const { product } = await api('PATCH', `/products/${p.id}`, { featured: !p.featured });
        replaceProduct(product);
      });
      renderProducts.redraw();
    }
  }, '★');

  const move = (dir) => async () => {
    const ids = siblings.map((x) => x.id);
    const j = index + dir;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    await attempt(async () => {
      const { products } = await api('POST', '/products/reorder', { category_id: p.category_id, ids });
      state.products = products;
    });
    renderProducts.redraw();
  };

  const badges = [];
  if (!p.available) badges.push(h('span', { class: 'badge badge-red' }, 'Sold out'));
  if (!p.visible) badges.push(h('span', { class: 'badge' }, 'Hidden'));
  if (p.featured) badges.push(h('span', { class: 'badge badge-red' }, 'Favourite'));

  return h('article', { class: `row${p.visible ? '' : ' is-hidden'}` },
    p.image
      ? h('img', { class: 'thumb', src: `/uploads/${p.image}-sm.webp`, alt: '', width: 56, height: 56, loading: 'lazy' })
      : h('div', { class: 'thumb', 'aria-hidden': 'true' }, [...p.name][0] || ''),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-name' }, p.name),
      p.name_en && p.name_en !== p.name ? h('div', { class: 'row-sub' }, p.name_en) : null,
      h('div', { class: 'row-badges' }, h('span', { class: 'row-price' }, formatPrice(p.price_cents)), badges)),
    h('div', { class: 'row-controls' },
      toggle('available', 'Available'),
      toggle('visible', 'On menu'),
      h('span', { class: 'spacer' }),
      fav,
      canMove ? h('button', { class: 'icon-btn', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: index === 0, onclick: move(-1) }, '↑') : null,
      canMove ? h('button', { class: 'icon-btn', type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: index === siblings.length - 1, onclick: move(1) }, '↓') : null,
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openProduct(p) }, 'Edit'),
      h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => deleteProduct(p) }, 'Delete')));
}

async function deleteProduct(p) {
  if (!window.confirm(`Delete “${p.name}”? This cannot be undone.`)) return;
  await attempt(async () => {
    await api('DELETE', `/products/${p.id}`);
    state.products = state.products.filter((x) => x.id !== p.id);
    recountCategories();
    toast('Product deleted');
  });
  renderProducts.redraw();
}

/* ---------- photo preparation (in the browser, before upload) ---------- */

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('unreadable'));
    img.src = url;
  });
}

// Shrink big phone photos before uploading (faster on mobile data). The
// server checks and re-encodes the photo again anyway.
async function preparePhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a photo (JPG or PNG).');
  if (file.size > 40 * 1024 * 1024) throw new Error('This photo is too large.');
  const url = URL.createObjectURL(file);
  try {
    let img;
    try {
      img = await loadImage(url);
    } catch {
      throw new Error('This photo format is not supported here. Please use a JPG or PNG photo.');
    }
    const max = 2000;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const hgt = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = hgt;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#151515'; // see-through parts match the menu cards
    ctx.fillRect(0, 0, w, hgt);
    ctx.drawImage(img, 0, 0, w, hgt);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('This photo could not be prepared. Try another one.');
    if (blob.size > 12 * 1024 * 1024) throw new Error('This photo is too large.');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------- product dialog ---------- */

function openProduct(product) {
  let current = product; // becomes the saved product after the first save
  let photo = { blob: null, remove: false, previewUrl: null };

  const name = h('input', { name: 'name', maxlength: 80, required: true, value: product?.name || '' });
  const nameEn = h('input', { name: 'name_en', maxlength: 80, value: product?.name_en || '' });
  const category = h('select', { name: 'category_id', required: true },
    state.categories.map((c) => h('option', { value: String(c.id), selected: product ? product.category_id === c.id : false }, c.name)));
  const price = h('input', { name: 'price', inputmode: 'decimal', autocomplete: 'off', placeholder: '4.50', required: true, value: product ? priceInput(product.price_cents) : '' });
  const desc = h('textarea', { name: 'description', maxlength: 400, rows: 3, value: product?.description || '' });
  const descEn = h('textarea', { name: 'description_en', maxlength: 400, rows: 3, value: product?.description_en || '' });
  const available = h('input', { type: 'checkbox', name: 'available', checked: product ? product.available : true });
  const visible = h('input', { type: 'checkbox', name: 'visible', checked: product ? product.visible : true });
  const featured = h('input', { type: 'checkbox', name: 'featured', checked: product ? product.featured : false });

  const preview = h('div', { class: 'photo-preview' });
  const fileInput = h('input', { type: 'file', accept: 'image/*', class: 'file-input', id: 'photo-file' });
  const removeBtn = h('button', { class: 'btn btn-sm btn-danger', type: 'button' }, 'Remove photo');
  const photoErr = h('span', { class: 'field-error', hidden: true });

  function drawPreview() {
    clear(preview);
    const src = photo.previewUrl || (!photo.remove && current?.image ? `/uploads/${current.image}-sm.webp` : null);
    if (src) preview.append(h('img', { class: 'photo-preview', src, alt: 'Photo preview' }));
    else preview.append('No photo');
    removeBtn.hidden = !src;
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    photoErr.hidden = true;
    try {
      const blob = await preparePhoto(file);
      if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
      photo = { blob, remove: false, previewUrl: URL.createObjectURL(blob) };
      drawPreview();
    } catch (err) {
      photoErr.textContent = err.message;
      photoErr.hidden = false;
    }
  });
  removeBtn.addEventListener('click', () => {
    if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    photo = { blob: null, remove: true, previewUrl: null };
    drawPreview();
  });
  drawPreview();

  const formError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const save = h('button', { class: 'btn btn-red', type: 'submit' }, 'Save');
  const title = h('h2', null, product ? 'Edit product' : 'New product');

  const form = h('form', { class: 'dialog-form', novalidate: true },
    h('div', { class: 'dialog-head' }, title,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
    formError,
    h('div', { class: 'grid-2' },
      field('Name (Greek)', name),
      field('Name (English)', nameEn, { hint: 'Optional. Shown on the English page.' })),
    h('div', { class: 'grid-2' },
      field('Category', category),
      field('Price (€)', price)),
    field('Description (Greek)', desc, { hint: 'Optional, e.g. the ingredients.' }),
    field('Description (English)', descEn, { hint: 'Optional.' }),
    h('div', { class: 'stack', dataset: { field: 'image' } },
      h('strong', null, 'Photo'),
      h('div', { class: 'photo' }, preview,
        h('div', { class: 'stack' },
          h('div', { class: 'photo-actions' },
            h('label', { class: 'btn btn-sm', for: 'photo-file' }, 'Choose photo'), fileInput, removeBtn),
          h('span', { class: 'hint' }, 'JPG or PNG. Square photos look best.'),
          photoErr))),
    h('div', { class: 'toggles' },
      h('label', { class: 'switch' }, available, 'Available (turn off to show “Sold out”)'),
      h('label', { class: 'switch' }, visible, 'Show on the menu'),
      h('label', { class: 'switch' }, featured, 'Favourite (shown at the top of the menu)')),
    h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
      save));

  const dialog = h('dialog', { 'aria-label': product ? 'Edit product' : 'New product' }, form);
  let changed = false;
  form.addEventListener('input', () => { changed = true; });
  form.addEventListener('change', () => { changed = true; });

  function close(force = false) {
    if (!force && (changed || photo.blob || photo.remove) && !window.confirm('Discard your changes?')) return;
    if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    dialog.close();
    dialog.remove();
    renderProducts.redraw && state.tab === 'products' && renderProducts.redraw();
  }
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError.hidden = true;
    showFieldErrors(form, null);
    const body = {
      name: name.value,
      name_en: nameEn.value,
      category_id: Number(category.value),
      price: price.value,
      description: desc.value,
      description_en: descEn.value,
      available: available.checked,
      visible: visible.checked,
      featured: featured.checked
    };
    save.disabled = true;
    save.textContent = 'Saving…';
    try {
      const saved = current
        ? await api('PUT', `/products/${current.id}`, body)
        : await api('POST', '/products', body);
      current = saved.product;
      replaceProduct(current);
      title.textContent = 'Edit product';
      try {
        if (photo.blob) {
          save.textContent = 'Uploading photo…';
          const res = await api('PUT', `/products/${current.id}/image`, undefined, { image: photo.blob });
          current = res.product;
        } else if (photo.remove && current.image) {
          const res = await api('DELETE', `/products/${current.id}/image`);
          current = res.product;
        }
        replaceProduct(current);
      } catch (err) {
        if (err.status === 401) return;
        recountCategories();
        formError.textContent = `The product was saved, but the photo was not: ${err.message}`;
        formError.hidden = false;
        return;
      }
      recountCategories();
      toast('Saved');
      close(true);
    } catch (err) {
      if (err.status === 401) return;
      if (!showFieldErrors(form, err)) {
        formError.textContent = err.message;
        formError.hidden = false;
        formError.scrollIntoView({ block: 'center' });
      }
    } finally {
      save.disabled = false;
      save.textContent = 'Save';
    }
  });

  document.body.append(dialog);
  dialog.showModal();
  name.focus();
}

/* ================= categories ================= */

function renderCategories() {
  const name = h('input', { name: 'name', maxlength: 40, placeholder: 'e.g. Σάντουιτς' });
  const nameEn = h('input', { name: 'name_en', maxlength: 40, placeholder: 'e.g. Sandwiches' });
  const addForm = h('form', { class: 'add-cat', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    showFieldErrors(addForm, null);
    try {
      const data = await api('POST', '/categories', { name: name.value, name_en: nameEn.value });
      state.categories = data.categories;
      name.value = '';
      nameEn.value = '';
      toast('Category added');
      drawList();
      name.focus();
    } catch (err) {
      if (err.status !== 401 && !showFieldErrors(addForm, err)) toast(err.message, { error: true });
    }
  } },
  field('New category (Greek)', name),
  field('English name', nameEn),
  h('button', { class: 'btn btn-red', type: 'submit' }, 'Add'));

  const list = h('div', { class: 'rows' });
  append(view, [
    h('div', { class: 'view-head' }, h('h1', null, 'Categories')),
    h('p', { class: 'muted intro' }, 'Categories group the menu. Use the arrows to change their order on the site.'),
    addForm,
    list
  ]);

  function drawList() {
    clear(list);
    if (!state.categories.length) list.append(h('p', { class: 'muted' }, 'No categories yet.'));
    state.categories.forEach((c, i) => list.append(categoryRow(c, i)));
  }

  function categoryRow(c, i) {
    const row = h('article', { class: 'row cat-row' });
    const show = () => {
      row.classList.remove('is-editing');
      clear(row).append(
        h('div', { class: 'row-main' },
          h('div', { class: 'row-name' }, c.name),
          h('div', { class: 'row-sub' }, [c.name_en || '—', ' · ', `${c.product_count} product${c.product_count === 1 ? '' : 's'}`])),
        h('div', { class: 'row-controls' },
          h('button', { class: 'icon-btn', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
          h('button', { class: 'icon-btn', type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: i === state.categories.length - 1, onclick: () => move(i, 1) }, '↓'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: edit }, 'Rename'),
          h('button', {
            class: 'btn btn-sm btn-danger', type: 'button', disabled: c.product_count > 0,
            title: c.product_count > 0 ? 'Move or delete its products first' : 'Delete category',
            onclick: remove
          }, 'Delete')));
    };
    const edit = () => {
      const n = h('input', { name: 'name', maxlength: 40, value: c.name, 'aria-label': 'Name (Greek)' });
      const ne = h('input', { name: 'name_en', maxlength: 40, value: c.name_en, 'aria-label': 'Name (English)' });
      const f = h('form', { class: 'cat-edit', novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        showFieldErrors(f, null);
        try {
          const data = await api('PUT', `/categories/${c.id}`, { name: n.value, name_en: ne.value });
          state.categories = data.categories;
          toast('Category saved');
          drawList();
        } catch (err) {
          if (err.status !== 401 && !showFieldErrors(f, err)) toast(err.message, { error: true });
        }
      } },
      field('Greek', n), field('English', ne),
      h('div', { class: 'photo-actions' },
        h('button', { class: 'btn btn-sm btn-red', type: 'submit' }, 'Save'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: show }, 'Cancel')));
      clear(row).append(f);
      row.classList.add('is-editing');
      n.focus();
    };
    const remove = async () => {
      if (!window.confirm(`Delete the category “${c.name}”?`)) return;
      await attempt(async () => {
        const data = await api('DELETE', `/categories/${c.id}`);
        state.categories = data.categories;
        toast('Category deleted');
      });
      drawList();
    };
    show();
    return row;
  }

  async function move(i, dir) {
    const ids = state.categories.map((c) => c.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    await attempt(async () => {
      const data = await api('POST', '/categories/reorder', { ids });
      state.categories = data.categories;
      const fresh = await api('GET', '/data');
      state.products = fresh.products;
    });
    drawList();
  }

  drawList();
}

/* ================= business info ================= */

function renderBusiness() {
  const s = state.settings;
  const input = (name, props = {}) => h('input', { name, value: s[name] ?? '', ...props });
  const area = (name, props = {}) => h('textarea', { name, value: s[name] ?? '', rows: 4, ...props });

  const hoursRows = DAYS.map(([key, label]) => {
    const d = s.hours[key];
    const open = h('input', { type: 'checkbox', checked: !d.closed, 'aria-label': `${label} open` });
    const from = h('input', { type: 'time', value: d.open, step: 300, 'aria-label': `${label} opening time` });
    const to = h('input', { type: 'time', value: d.close, step: 300, 'aria-label': `${label} closing time` });
    const row = h('div', { class: `hours-row${d.closed ? ' is-closed' : ''}`, dataset: { field: `hours.${key}` } },
      h('span', { class: 'day' }, label),
      h('label', { class: 'switch' }, open, h('span', { class: 'small' }, 'Open')),
      h('div', { class: 'times' }, from, to),
      h('span', { class: 'field-error', hidden: true }));
    open.addEventListener('change', () => row.classList.toggle('is-closed', !open.checked));
    return { key, open, from, to, row };
  });

  const copyMonday = h('button', { class: 'btn btn-sm', type: 'button', onclick: () => {
    const [mon, ...rest] = hoursRows;
    for (const r of rest) {
      r.open.checked = mon.open.checked;
      r.from.value = mon.from.value;
      r.to.value = mon.to.value;
      r.row.classList.toggle('is-closed', !r.open.checked);
    }
    markDirty();
  } }, 'Copy Monday to all days');

  const dirtyNote = h('span', { class: 'dirty', hidden: true }, 'Unsaved changes');
  const save = h('button', { class: 'btn btn-red', type: 'submit' }, 'Save changes');
  const markDirty = () => { state.dirty = true; dirtyNote.hidden = false; };

  const form = h('form', { class: 'settings', novalidate: true },
    h('div', { class: 'view-head' }, h('h1', null, 'Business info')),
    h('fieldset', null, h('legend', null, 'Basics'),
      field('Business name', input('name', { maxlength: 60, required: true })),
      h('div', { class: 'grid-2' },
        field('Tagline (Greek)', input('tagline', { maxlength: 140 }), { hint: 'Short line under the logo.' }),
        field('Tagline (English)', input('tagline_en', { maxlength: 140 })))),
    h('fieldset', null, h('legend', null, 'Announcement'),
      h('p', { class: 'hint' }, 'Shown in a red bar at the top of the site, e.g. “Closed for the winter, see you in May!”. Leave empty to hide it.'),
      h('div', { class: 'grid-2' },
        field('Announcement (Greek)', input('announcement', { maxlength: 200 })),
        field('Announcement (English)', input('announcement_en', { maxlength: 200 })))),
    h('fieldset', null, h('legend', null, 'Opening hours'),
      h('p', { class: 'hint' }, 'Times are Greek time. A closing time earlier than the opening time means after midnight (e.g. 18:00 – 02:00).'),
      h('div', { class: 'hours-grid' }, hoursRows.map((r) => r.row)),
      h('div', null, copyMonday),
      h('div', { class: 'grid-2' },
        field('Note (Greek)', input('hours_note', { maxlength: 160 }), { hint: 'Optional, e.g. “Open June to September”.' }),
        field('Note (English)', input('hours_note_en', { maxlength: 160 })))),
    h('fieldset', null, h('legend', null, 'Location'),
      h('div', { class: 'grid-2' },
        field('Address (Greek)', input('address', { maxlength: 160 })),
        field('Address (English)', input('address_en', { maxlength: 160 }))),
      h('div', { class: 'grid-2' },
        field('Latitude', input('lat', { inputmode: 'decimal', value: s.lat ?? '', placeholder: '39.87' })),
        field('Longitude', input('lng', { inputmode: 'decimal', value: s.lng ?? '', placeholder: '25.06' }))),
      h('p', { class: 'hint' }, 'To get the numbers: in Google Maps, press and hold (or right-click) on your spot and copy the two numbers shown. With them the site shows a map.'),
      field('Google Maps link', input('maps_url', { type: 'url', maxlength: 500, placeholder: 'https://maps.app.goo.gl/…' }), { hint: 'Optional. Used for the “Directions” button.' })),
    h('fieldset', null, h('legend', null, 'Contact'),
      h('div', { class: 'grid-2' },
        field('Phone', input('phone', { type: 'tel', maxlength: 30, placeholder: '+30 22540 00000' })),
        field('Email', input('email', { type: 'email', maxlength: 120 }))),
      h('div', { class: 'grid-2' },
        field('Instagram username', input('instagram', { maxlength: 200, placeholder: 'kbros.lemnos', autocapitalize: 'none' })),
        field('Facebook page link', input('facebook', { type: 'url', maxlength: 500, placeholder: 'https://www.facebook.com/…' })))),
    h('fieldset', null, h('legend', null, 'About'),
      field('About (Greek)', area('about', { maxlength: 1000 }), { hint: 'Optional. A few words about Kbros.' }),
      field('About (English)', area('about_en', { maxlength: 1000 }))),
    h('div', { class: 'save-bar' }, dirtyNote, save));

  form.addEventListener('input', markDirty);
  form.addEventListener('change', markDirty);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFieldErrors(form, null);
    const val = (n) => form.elements.namedItem(n).value;
    const body = {};
    for (const n of ['name', 'tagline', 'tagline_en', 'announcement', 'announcement_en', 'hours_note', 'hours_note_en',
      'address', 'address_en', 'lat', 'lng', 'maps_url', 'phone', 'email', 'instagram', 'facebook', 'about', 'about_en']) {
      body[n] = val(n);
    }
    body.hours = {};
    for (const r of hoursRows) body.hours[r.key] = { closed: !r.open.checked, open: r.from.value, close: r.to.value };

    save.disabled = true;
    save.textContent = 'Saving…';
    try {
      const data = await api('PUT', '/settings', body);
      state.settings = data.settings;
      state.dirty = false;
      dirtyNote.hidden = true;
      toast('Business info saved');
      if (body.instagram !== data.settings.instagram) form.elements.namedItem('instagram').value = data.settings.instagram;
    } catch (err) {
      if (err.status !== 401) {
        showFieldErrors(form, err);
        toast(err.message, { error: true });
      }
    } finally {
      save.disabled = false;
      save.textContent = 'Save changes';
    }
  });

  view.append(form);
}

/* ================= account ================= */

function renderAccount() {
  const current = h('input', { type: 'password', name: 'current', autocomplete: 'current-password' });
  const next = h('input', { type: 'password', name: 'password', autocomplete: 'new-password', minlength: 10 });
  const repeat = h('input', { type: 'password', name: 'repeat', autocomplete: 'new-password' });
  const submit = h('button', { class: 'btn btn-red', type: 'submit' }, 'Change password');

  const form = h('form', { class: 'stack', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    showFieldErrors(form, null);
    if (next.value !== repeat.value) {
      showFieldErrors(form, { field: 'repeat', message: 'The new passwords do not match.' });
      return;
    }
    submit.disabled = true;
    try {
      await api('POST', '/password', { current: current.value, password: next.value });
      current.value = next.value = repeat.value = '';
      toast('Password changed. Other devices were logged out.');
    } catch (err) {
      if (err.status !== 401 && !showFieldErrors(form, err)) toast(err.message, { error: true });
    } finally {
      submit.disabled = false;
    }
  } },
  field('Current password', current),
  field('New password', next, { hint: 'At least 10 characters. A few random words work well.' }),
  field('Repeat new password', repeat),
  h('div', null, submit));

  append(view, [
    h('div', { class: 'view-head' }, h('h1', null, 'Account')),
    h('fieldset', null,
      h('legend', null, 'Change password'),
      h('p', { class: 'muted' }, 'Logged in as ', h('strong', null, state.user?.username || '')),
      form)
  ]);
}

/* ================= start ================= */

async function start() {
  try {
    const data = await api('GET', '/session');
    state.user = data.user;
    state.csrf = data.csrfToken;
    state.preview = !!data.preview;
    await loadData();
    showShell();
  } catch (err) {
    if (err.status === 401 || err.status === undefined) showLogin();
    else showLogin(err.message);
  }
}

start();
