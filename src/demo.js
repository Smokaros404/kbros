// Example products, used by "npm run seed:demo" and by PREVIEW_MODE.
// The prices are made up: replace them in the admin before going live.

const DEMO = [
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

/** Adds the example products if there are none. Returns how many were added. */
export function seedDemo(store) {
  if (store.listProducts().length > 0) return 0;
  const categories = store.listCategories();
  if (categories.length === 0) return 0;
  const byEnglish = new Map(categories.map((c) => [c.name_en, c.id]));
  for (const [cat, name, name_en, description, description_en, price_cents, featured] of DEMO) {
    store.createProduct({
      category_id: byEnglish.get(cat) ?? categories[0].id,
      name, name_en, description, description_en, price_cents, featured: featured ? 1 : 0
    });
  }
  return DEMO.length;
}
