// Kbros server entry point.
//   npm start            (production: set NODE_ENV=production)
//   npm run dev          (restarts when server files change)
import { loadConfig } from './src/config.js';
import { openDatabase } from './src/db.js';
import { createStore } from './src/store.js';
import { createSessionStore } from './src/security/sessions.js';
import { hashPassword, checkPasswordRules } from './src/security/password.js';
import { username as checkUsername } from './src/validate.js';
import { removeOrphans } from './src/images.js';
import { seedDemo } from './src/demo.js';
import { createApp } from './src/app.js';

const config = loadConfig();
const db = openDatabase(config.dbFile);
const store = createStore(db);
store.initialize();
const sessions = createSessionStore(db, { idleHours: config.sessionIdleHours, maxDays: config.sessionMaxDays });

// First start: create the owner account from ADMIN_USERNAME / ADMIN_PASSWORD.
if (store.userCount() === 0) {
  if (config.bootstrapAdmin) {
    const name = checkUsername(config.bootstrapAdmin.username);
    const problem = checkPasswordRules(config.bootstrapAdmin.password, name);
    if (problem) {
      console.error(`ADMIN_PASSWORD: ${problem}`);
      process.exit(1);
    }
    store.createUser(name, await hashPassword(config.bootstrapAdmin.password));
    console.log(`Created admin account "${name}". You can now remove ADMIN_PASSWORD from the environment.`);
  } else {
    console.warn('No admin account yet. Create one with:  npm run create-admin');
  }
}

// Preview server: an empty menu gets the example products and a notice.
if (config.previewMode && seedDemo(store) > 0) {
  const s = store.getSettings();
  if (!s.announcement) {
    store.saveSettings({
      ...s,
      announcement: 'Προεπισκόπηση: ενδεικτικά προϊόντα και τιμές.',
      announcement_en: 'Preview: example products and prices.'
    });
  }
  console.log('PREVIEW_MODE: added example products.');
}

const app = createApp({ store, sessions, config });
const server = app.listen(config.port, config.host, () => {
  const { port } = server.address();
  console.log(`Kbros is running on http://localhost:${port}  (admin: /admin)`);
  if (config.production && !config.publicUrl) console.warn('Tip: set PUBLIC_URL (e.g. https://kbros.gr) for correct links in search results and shares.');
});
server.requestTimeout = 120 * 1000;
server.headersTimeout = 30 * 1000;

// Housekeeping: expired sessions, and photo files no product uses.
const cleanup = async () => {
  try {
    sessions.purgeExpired();
    await removeOrphans(config.uploadsDir, store.allImages());
  } catch (err) {
    console.error('[cleanup]', err);
  }
};
cleanup();
const timer = setInterval(cleanup, 6 * 60 * 60 * 1000);
timer.unref();

let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, shutting down...`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(0), 10 * 1000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
