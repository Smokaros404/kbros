// Adds example products so you can see how the menu looks.
//   npm run seed:demo
// Only runs when there are no products yet. Delete or edit the examples in
// the admin before going live: the prices are made up.
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { createStore } from '../src/store.js';
import { seedDemo } from '../src/demo.js';

const config = loadConfig();
const db = openDatabase(config.dbFile);
const store = createStore(db);
store.initialize();
const added = seedDemo(store);
console.log(added ? `Added ${added} example products. Edit or delete them in the admin.` : 'There are already products; nothing added.');
db.close();
