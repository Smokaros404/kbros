// Text for the public site in Greek (default) and English.
export const LANGS = ['el', 'en'];

export const STRINGS = {
  el: {
    htmlLang: 'el',
    locale: 'el-GR',
    ogLocale: 'el_GR',
    skip: 'Μετάβαση στο μενού',
    nav: { menu: 'Μενού', hours: 'Ωράριο', location: 'Πού είμαστε', contact: 'Επικοινωνία' },
    switchLang: 'English',
    switchLangShort: 'EN',
    seeMenu: 'Δες το μενού',
    directions: 'Οδηγίες',
    menuTitle: 'Μενού',
    favourites: 'Τα αγαπημένα μας',
    favourite: 'Αγαπημένο',
    soldOut: 'Εξαντλήθηκε',
    categories: 'Κατηγορίες',
    menuEmpty: 'Το μενού ετοιμάζεται. Πέρνα σύντομα!',
    hoursTitle: 'Ωράριο',
    closed: 'Κλειστά',
    today: 'σήμερα',
    locationTitle: 'Πού είμαστε',
    openInMaps: 'Άνοιγμα στους χάρτες',
    mapTitle: 'Χάρτης με την τοποθεσία μας',
    contactTitle: 'Επικοινωνία',
    phone: 'Τηλέφωνο',
    email: 'Email',
    aboutTitle: 'Για εμάς',
    footer: 'Καντίνα στη Λήμνο',
    notFound: 'Η σελίδα δεν βρέθηκε.',
    backHome: 'Αρχική',
    defaultDescription: 'Kbros: καντίνα στη Λήμνο. Σάντουιτς, χοτ ντογκ, πατάτες, καφέδες και δροσερά ποτά.'
  },
  en: {
    htmlLang: 'en',
    locale: 'en-IE',
    ogLocale: 'en_GB',
    skip: 'Skip to the menu',
    nav: { menu: 'Menu', hours: 'Hours', location: 'Find us', contact: 'Contact' },
    switchLang: 'Ελληνικά',
    switchLangShort: 'ΕΛ',
    seeMenu: 'See the menu',
    directions: 'Directions',
    menuTitle: 'Menu',
    favourites: 'Our favourites',
    favourite: 'Favourite',
    soldOut: 'Sold out',
    categories: 'Categories',
    menuEmpty: 'Our menu is on its way. Check back soon!',
    hoursTitle: 'Opening hours',
    closed: 'Closed',
    today: 'today',
    locationTitle: 'Find us',
    openInMaps: 'Open in Maps',
    mapTitle: 'Map showing where we are',
    contactTitle: 'Contact',
    phone: 'Phone',
    email: 'Email',
    aboutTitle: 'About us',
    footer: 'Cantina on Lemnos, Greece',
    notFound: 'Page not found.',
    backHome: 'Home',
    defaultDescription: 'Kbros: a cantina on Lemnos, Greece. Sandwiches, hot dogs, fries, coffee and cold drinks.'
  }
};

/** English text when the owner filled it in, otherwise the Greek. */
export function pick(obj, field, lang) {
  if (lang === 'en') {
    const en = obj[`${field}_en`];
    if (typeof en === 'string' && en.trim()) return en;
  }
  return obj[field] ?? '';
}

const priceFormats = new Map();
export function formatPrice(cents, lang) {
  const locale = STRINGS[lang].locale;
  if (!priceFormats.has(locale)) {
    priceFormats.set(locale, new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }));
  }
  return priceFormats.get(locale).format(cents / 100);
}
