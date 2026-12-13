// Data access: categories, products, settings and users.
// All queries are prepared statements with bound parameters.
import { DAY_KEYS, ValidationError } from './validate.js';

export class NotFoundError extends Error {
  constructor(message = 'Not found.') {
    super(message);
    this.status = 404;
  }
}

export function defaultSettings() {
  const hours = {};
  for (const d of DAY_KEYS) hours[d] = { closed: false, open: '10:00', close: '23:00' };
  return {
    name: 'Kbros',
    tagline: 'Σάντουιτς, χοτ ντογκ, πατάτες και δροσερά ποτά στη Λήμνο.',
    tagline_en: 'Sandwiches, hot dogs, fries and cold drinks on Lemnos.',
    about: '',
    about_en: '',
    announcement: '',
    announcement_en: '',
    address: 'Λήμνος',
    address_en: 'Lemnos, Greece',
    phone: '',
    email: '',
    instagram: '',
    facebook: '',
    maps_url: '',
    lat: null,
    lng: null,
    hours,
    hours_note: '',
    hours_note_en: ''
  };
}

const DEFAULT_CATEGORIES = [
  ['Σάντουιτς', 'Sandwiches'],
  ['Χοτ ντογκ', 'Hot dogs'],
  ['Πατάτες & σνακ', 'Fries & snacks'],
  ['Καφέδες', 'Coffee'],
  ['Αναψυκτικά & ποτά', 'Soft drinks & drinks']
];

const toProduct = (r) => r && ({
  id: r.id,
  category_id: r.category_id,
  name: r.name,
  name_en: r.name_en,
  description: r.description,
  description_en: r.description_en,
  price_cents: r.price_cents,
  image: r.image,
  available: !!r.available,
  visible: !!r.visible,
  featured: !!r.featured,
  sort_order: r.sort_order,
  updated_at: r.updated_at
});

export function createStore(db) {
  const q = {
    settingGet: db.prepare('SELECT value FROM settings WHERE key = ?'),
    settingSet: db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
                            ON CONFLICT(key) DO UPDATE SET value = excluded.value`),

    catList: db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
                         FROM categories c ORDER BY c.sort_order, c.id`),
    catGet: db.prepare('SELECT * FROM categories WHERE id = ?'),
    catMaxOrder: db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM categories'),
    catInsert: db.prepare(`INSERT INTO categories (name, name_en, sort_order, created_at, updated_at)
                           VALUES (?, ?, ?, ?, ?)`),
    catUpdate: db.prepare('UPDATE categories SET name = ?, name_en = ?, updated_at = ? WHERE id = ?'),
    catDelete: db.prepare('DELETE FROM categories WHERE id = ?'),
    catCount: db.prepare('SELECT COUNT(*) AS n FROM products WHERE category_id = ?'),
    catOrder: db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?'),
    catAllIds: db.prepare('SELECT id FROM categories'),

    prodList: db.prepare(`SELECT p.* FROM products p JOIN categories c ON c.id = p.category_id
                          ORDER BY c.sort_order, c.id, p.sort_order, p.id`),
    prodGet: db.prepare('SELECT * FROM products WHERE id = ?'),
    prodMaxOrder: db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM products WHERE category_id = ?'),
    prodInsert: db.prepare(`INSERT INTO products
      (category_id, name, name_en, description, description_en, price_cents, available, visible, featured, sort_order, created_at, updated_at)
      VALUES (@category_id, @name, @name_en, @description, @description_en, @price_cents, @available, @visible, @featured, @sort_order, @now, @now)`),
    prodDelete: db.prepare('DELETE FROM products WHERE id = ?'),
    prodSetImage: db.prepare('UPDATE products SET image = ?, updated_at = ? WHERE id = ?'),
    prodOrder: db.prepare('UPDATE products SET sort_order = ? WHERE id = ? AND category_id = ?'),
    prodIdsInCat: db.prepare('SELECT id FROM products WHERE category_id = ?'),
    imageInUse: db.prepare('SELECT 1 FROM products WHERE image = ? LIMIT 1'),
    allImages: db.prepare('SELECT image FROM products WHERE image IS NOT NULL'),

    userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    userCount: db.prepare('SELECT COUNT(*) AS n FROM users'),
    userInsert: db.prepare('INSERT INTO users (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)'),
    userSetPassword: db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
  };

  const requireCategory = (id) => {
    const c = q.catGet.get(id);
    if (!c) throw new ValidationError('category_id', 'Choose a category.');
    return c;
  };

  const store = {
    /* ---------- settings ---------- */
    getSettings() {
      const row = q.settingGet.get('site');
      const defaults = defaultSettings();
      if (!row) return defaults;
      let saved = {};
      try { saved = JSON.parse(row.value) || {}; } catch { saved = {}; }
      const merged = { ...defaults, ...saved };
      merged.hours = { ...defaults.hours };
      for (const d of DAY_KEYS) if (saved.hours && saved.hours[d]) merged.hours[d] = saved.hours[d];
      return merged;
    },

    saveSettings(settings) {
      q.settingSet.run('site', JSON.stringify(settings));
      return store.getSettings();
    },

    /** First start: default settings and starter categories. */
    initialize() {
      db.transaction(() => {
        if (q.settingGet.get('initialized')) return;
        if (!q.settingGet.get('site')) q.settingSet.run('site', JSON.stringify(defaultSettings()));
        if (q.catAllIds.all().length === 0) {
          const now = Date.now();
          DEFAULT_CATEGORIES.forEach(([el, en], i) => q.catInsert.run(el, en, i, now, now));
        }
        q.settingSet.run('initialized', JSON.stringify(Date.now()));
      })();
    },

    /* ---------- categories ---------- */
    listCategories() {
      return q.catList.all().map((c) => ({
        id: c.id, name: c.name, name_en: c.name_en, sort_order: c.sort_order, product_count: c.product_count
      }));
    },

    createCategory(data) {
      const now = Date.now();
      const order = q.catMaxOrder.get().m + 1;
      const { lastInsertRowid } = q.catInsert.run(data.name, data.name_en, order, now, now);
      return Number(lastInsertRowid);
    },

    updateCategory(id, data) {
      if (q.catUpdate.run(data.name, data.name_en, Date.now(), id).changes === 0) throw new NotFoundError('Category not found.');
    },

    deleteCategory(id) {
      db.transaction(() => {
        if (!q.catGet.get(id)) throw new NotFoundError('Category not found.');
        const { n } = q.catCount.get(id);
        if (n > 0) {
          throw new ValidationError('category', `This category still has ${n} product${n === 1 ? '' : 's'}. Move or delete ${n === 1 ? 'it' : 'them'} first.`);
        }
        q.catDelete.run(id);
      })();
    },

    reorderCategories(ids) {
      db.transaction(() => {
        const existing = new Set(q.catAllIds.all().map((r) => r.id));
        if (ids.length !== existing.size || !ids.every((i) => existing.has(i))) {
          throw new ValidationError('ids', 'The list of categories changed. Reload the page and try again.');
        }
        ids.forEach((id, i) => q.catOrder.run(i, id));
      })();
    },

    /* ---------- products ---------- */
    listProducts() {
      return q.prodList.all().map(toProduct);
    },

    getProduct(id) {
      const p = toProduct(q.prodGet.get(id));
      if (!p) throw new NotFoundError('Product not found.');
      return p;
    },

    createProduct(data) {
      return db.transaction(() => {
        requireCategory(data.category_id);
        const order = q.prodMaxOrder.get(data.category_id).m + 1;
        const { lastInsertRowid } = q.prodInsert.run({
          name_en: '', description: '', description_en: '', available: 1, visible: 1, featured: 0,
          ...data, sort_order: order, now: Date.now()
        });
        return Number(lastInsertRowid);
      })();
    },

    /** Update the given fields only. Moving to another category puts the product last there. */
    updateProduct(id, data) {
      db.transaction(() => {
        const current = q.prodGet.get(id);
        if (!current) throw new NotFoundError('Product not found.');
        const fields = { ...data };
        if (fields.category_id !== undefined && fields.category_id !== current.category_id) {
          requireCategory(fields.category_id);
          fields.sort_order = q.prodMaxOrder.get(fields.category_id).m + 1;
        }
        const allowed = ['category_id', 'name', 'name_en', 'description', 'description_en', 'price_cents', 'available', 'visible', 'featured', 'sort_order'];
        const keys = Object.keys(fields).filter((k) => allowed.includes(k));
        if (keys.length === 0) return;
        const sql = `UPDATE products SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = @now WHERE id = @id`;
        db.prepare(sql).run({ ...Object.fromEntries(keys.map((k) => [k, fields[k]])), now: Date.now(), id });
      })();
    },

    /** Returns the image id that was attached, so the caller can delete its files. */
    deleteProduct(id) {
      return db.transaction(() => {
        const current = q.prodGet.get(id);
        if (!current) throw new NotFoundError('Product not found.');
        q.prodDelete.run(id);
        return current.image;
      })();
    },

    /** Sets the image and returns the previous one (or null). */
    setProductImage(id, image) {
      return db.transaction(() => {
        const current = q.prodGet.get(id);
        if (!current) throw new NotFoundError('Product not found.');
        q.prodSetImage.run(image, Date.now(), id);
        return current.image;
      })();
    },

    reorderProducts(categoryId, ids) {
      db.transaction(() => {
        requireCategory(categoryId);
        const existing = new Set(q.prodIdsInCat.all(categoryId).map((r) => r.id));
        if (ids.length !== existing.size || !ids.every((i) => existing.has(i))) {
          throw new ValidationError('ids', 'The list of products changed. Reload the page and try again.');
        }
        ids.forEach((pid, i) => q.prodOrder.run(i, pid, categoryId));
      })();
    },

    imageInUse(image) {
      return !!q.imageInUse.get(image);
    },

    allImages() {
      return q.allImages.all().map((r) => r.image);
    },

    /** Categories (in order) with their visible products, for the public menu. */
    publicMenu() {
      const products = store.listProducts().filter((p) => p.visible);
      return store.listCategories()
        .map((c) => ({ ...c, products: products.filter((p) => p.category_id === c.id) }))
        .filter((c) => c.products.length > 0);
    },

    /* ---------- users ---------- */
    userByName(username) {
      return q.userByName.get(username) || null;
    },
    userById(id) {
      return q.userById.get(id) || null;
    },
    userCount() {
      return q.userCount.get().n;
    },
    createUser(username, passwordHash) {
      const now = Date.now();
      return Number(q.userInsert.run(username, passwordHash, now, now).lastInsertRowid);
    },
    setPassword(userId, passwordHash) {
      q.userSetPassword.run(passwordHash, Date.now(), userId);
    }
  };
  return store;
}
