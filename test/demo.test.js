import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { createStore } from '../src/store.js';
import { seedDemo } from '../src/demo.js';
import { loadConfig } from '../src/config.js';

test('example products fill an empty menu only once', () => {
  const db = openDatabase(':memory:');
  const store = createStore(db);
  store.initialize();
  const added = seedDemo(store);
  assert.ok(added > 5);
  assert.equal(store.listProducts().length, added);
  assert.equal(seedDemo(store), 0, 'not added twice');
  assert.ok(store.publicMenu().length >= 4, 'spread over the starter categories');
  db.close();
});

test('PREVIEW_MODE and other settings are read from the environment', () => {
  assert.equal(loadConfig({}).previewMode, false);
  assert.equal(loadConfig({ PREVIEW_MODE: 'true' }).previewMode, true);
  assert.equal(loadConfig({ NODE_ENV: 'production' }).cookieSecure, true);
  assert.equal(loadConfig({ NODE_ENV: 'production', COOKIE_SECURE: 'false' }).cookieSecure, false);
  assert.equal(loadConfig({ TRUST_PROXY: '1' }).trustProxy, 1);
  assert.equal(loadConfig({ PUBLIC_URL: 'https://kbros.gr/path' }).publicUrl, 'https://kbros.gr');
  assert.throws(() => loadConfig({ PUBLIC_URL: 'kbros.gr' }), /PUBLIC_URL/);
});
