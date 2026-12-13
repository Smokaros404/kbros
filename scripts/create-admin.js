// Create the admin account, or reset its password.
//   npm run create-admin
// Asks for a username and password in the terminal (the password is not shown).
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { createStore } from '../src/store.js';
import { hashPassword, checkPasswordRules } from '../src/security/password.js';
import { username as checkUsername, ValidationError } from '../src/validate.js';

let muted = false;
const output = new Writable({
  write(chunk, enc, cb) {
    if (!muted) process.stdout.write(chunk, enc);
    cb();
  }
});
const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
const ask = (q, hidden = false) => new Promise((resolve) => {
  process.stdout.write(q);
  muted = hidden;
  rl.question('', (answer) => {
    muted = false;
    if (hidden) process.stdout.write('\n');
    resolve(answer);
  });
});

const config = loadConfig();
const db = openDatabase(config.dbFile);
const store = createStore(db);
store.initialize();

try {
  let name;
  for (;;) {
    try {
      name = checkUsername(await ask('Username: '));
      break;
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      console.log(err.message);
    }
  }
  let password;
  for (;;) {
    password = await ask('Password (at least 10 characters): ', true);
    const problem = checkPasswordRules(password, name);
    if (problem) { console.log(problem); continue; }
    if ((await ask('Repeat password: ', true)) !== password) { console.log('The passwords do not match.'); continue; }
    break;
  }
  const hash = await hashPassword(password);
  const existing = store.userByName(name);
  if (existing) {
    store.setPassword(existing.id, hash);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    console.log(`Password changed for "${existing.username}". Everyone logged in as this user was logged out.`);
  } else {
    store.createUser(name, hash);
    console.log(`Admin account "${name}" created. Log in at /admin`);
  }
} finally {
  rl.close();
  db.close();
}
