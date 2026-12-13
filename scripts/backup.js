// Safe backup of the database and photos, even while the site is running.
//   npm run backup
// Writes data/backups/kbros-YYYY-MM-DD-HHMM/ with kbros.db and uploads/.
// Copy that folder somewhere else (your computer, cloud storage) regularly.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { loadConfig } from '../src/config.js';

const config = loadConfig();
if (!fs.existsSync(config.dbFile)) {
  console.error(`No database found at ${config.dbFile}`);
  process.exit(1);
}
const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
const dest = path.join(config.dataDir, 'backups', `kbros-${stamp}`);
fs.mkdirSync(dest, { recursive: true });

const db = new Database(config.dbFile, { readonly: true });
await db.backup(path.join(dest, 'kbros.db'));
db.close();

if (fs.existsSync(config.uploadsDir)) {
  fs.cpSync(config.uploadsDir, path.join(dest, 'uploads'), {
    recursive: true,
    filter: (src) => !src.endsWith('.tmp')
  });
}
console.log(`Backup written to ${dest}`);
