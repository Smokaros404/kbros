// Opening hours logic, shared by the server and the browser.
// Times are always taken in the shop's time zone (Europe/Athens), so a
// visitor abroad sees whether Kbros is open now in Lemnos.
// Closing times earlier than the opening time mean "after midnight",
// e.g. 18:00 - 02:00.

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const DAY_NAMES = {
  el: ['Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
};

const TEXT = {
  el: {
    openNow: 'Ανοιχτά τώρα',
    closedNow: 'Κλειστά τώρα',
    closesAt: (t) => `κλείνει στις ${t}`,
    opensToday: (t) => `ανοίγει σήμερα στις ${t}`,
    opensTomorrow: (t) => `ανοίγει αύριο στις ${t}`,
    opensOn: (day, t) => `ανοίγει ${ACCUSATIVE_EL[day]} στις ${t}`
  },
  en: {
    openNow: 'Open now',
    closedNow: 'Closed now',
    closesAt: (t) => `closes at ${t}`,
    opensToday: (t) => `opens today at ${t}`,
    opensTomorrow: (t) => `opens tomorrow at ${t}`,
    opensOn: (day, t) => `opens ${DAY_NAMES.en[day]} at ${t}`
  }
};

// "ανοίγει τη Δευτέρα", "ανοίγει το Σάββατο"
const ACCUSATIVE_EL = ['τη Δευτέρα', 'την Τρίτη', 'την Τετάρτη', 'την Πέμπτη', 'την Παρασκευή', 'το Σάββατο', 'την Κυριακή'];

const WEEKDAY = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const formatters = new Map();

/** Day of week (0 = Monday) and minutes since midnight in the given zone. */
export function zonedNow(date = new Date(), timeZone = 'Europe/Athens') {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    formatters.set(timeZone, fmt);
  }
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour) % 24;
  return { day: WEEKDAY[parts.weekday], minutes: hour * 60 + Number(parts.minute) };
}

export const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};

const isOpenDay = (d) => d && !d.closed && d.open !== d.close;

/**
 * { open: true, closesAt } or { open: false, next: { inDays, day, time } | null }
 */
export function openStatus(hours, now = zonedNow()) {
  const { day, minutes } = now;
  const today = hours[DAY_KEYS[day]];
  const yesterday = hours[DAY_KEYS[(day + 6) % 7]];

  // Still open from yesterday's late shift?
  if (isOpenDay(yesterday)) {
    const o = toMinutes(yesterday.open), c = toMinutes(yesterday.close);
    if (c < o && minutes < c) return { open: true, closesAt: yesterday.close };
  }

  if (isOpenDay(today)) {
    const o = toMinutes(today.open), c = toMinutes(today.close);
    if (c > o ? minutes >= o && minutes < c : minutes >= o) return { open: true, closesAt: today.close };
    if (minutes < o) return { open: false, next: { inDays: 0, day, time: today.open } };
  }

  for (let i = 1; i <= 7; i++) {
    const d = (day + i) % 7;
    if (isOpenDay(hours[DAY_KEYS[d]])) return { open: false, next: { inDays: i, day: d, time: hours[DAY_KEYS[d]].open } };
  }
  return { open: false, next: null };
}

/** { label: 'Open now', detail: 'closes at 23:00' } in the given language. */
export function describeStatus(status, lang = 'el') {
  const t = TEXT[lang] || TEXT.el;
  if (status.open) return { label: t.openNow, detail: t.closesAt(status.closesAt) };
  if (!status.next) return { label: t.closedNow, detail: '' };
  const { inDays, day, time } = status.next;
  const detail = inDays === 0 ? t.opensToday(time) : inDays === 1 ? t.opensTomorrow(time) : t.opensOn(day, time);
  return { label: t.closedNow, detail };
}
