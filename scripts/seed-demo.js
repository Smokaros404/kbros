// Adds example products so you can see how the menu looks.
//   npm run seed:demo
// Only runs when there are no products yet. Delete or edit the examples in
// the admin before going live: the prices are made up.
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { createStore } from '../src/store.js';

const config = loadConfig();
const db = openDatabase(config.dbFile);
const store = createStore(db);
store.initialize();

if (store.listProducts().length > 0) {
  console.log('There are already products; nothing added.');
} else {
  const byEnglish = new Map(store.listCategories().map((c) => [c.name_en, c.id]));
  const firstCat = store.listCategories()[0]?.id;
  const cat = (en) => byEnglish.get(en) ?? firstCat;
  const demo = [
    ['Sandwiches', 'Κλαμπ σάντουιτς', 'Club sandwich', 'Κοτόπουλο, μπέικον, τυρί, ντομάτα, μαρούλι, μαγιονέζα', 'Chicken, bacon, cheese, tomato, lettuce, mayo', 650, true],
    ['Sandwiches', 'Τοστ γαλοπούλα', 'Turkey toastie', 'Γαλοπούλα και τυρί σε φρυγανισμένο ψωμί', 'Turkey and cheese on toasted bread', 350, false],
    ['Sandwiches', 'Μπαγκέτα Kbros', 'Kbros baguette', 'Ζαμπόν, σαλάμι, τυρί, ντομάτα, μαρούλι και η σάλτσα μας', 'Ham, salami, cheese, tomato, lettuce and our sauce', 550, false],
    ['Hot dogs', 'Χοτ ντογκ κλασικό', 'Classic hot dog', 'Λουκάνικο, μουστάρδα, κέτσαπ', 'Sausage, mustard, ketchup', 400, true],
    ['Hot dogs', 'Χοτ ντογκ σπέσιαλ', 'Special hot dog', 'Λουκάνικο, τυρί, μπέικον, πατατάκια, σως', 'Sausage, cheese, bacon, crisps, sauce', 500, false],
    ['Fries & snacks', 'Πατάτες τηγανητές', 'French fries', 'Φρέσκιες πατάτες με αλάτι και ρίγανη', 'Fresh-cut fries with salt and oregano', 300, true],
    ['Fries & snacks', 'Πατάτες με τυρί', 'Cheese fries', '', '', 400, false],
    ['Coffee', 'Freddo espresso', 'Freddo espresso', '', '', 250, false],
    ['Coffee', 'Φραπές', 'Frappé', '', '', 220, false],
    ['Soft drinks & drinks', 'Αναψυκτικό κουτί', 'Soft drink (can)', '330ml', '330ml', 180, false],
    ['Soft drinks & drinks', 'Νερό', 'Water', '500ml', '500ml', 50, false]
  ];
  for (const [c, name, name_en, description, description_en, price_cents, featured] of demo) {
    store.createProduct({ category_id: cat(c), name, name_en, description, description_en, price_cents, featured: featured ? 1 : 0 });
  }
  console.log(`Added ${demo.length} example products. Edit or delete them in the admin.`);
}
db.close();
