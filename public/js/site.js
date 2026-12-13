// Small enhancements for the public page. The page works without them.
import { openStatus, describeStatus, zonedNow } from './hours.js';

// Keep the "Open now / Closed" line correct while the page stays open.
const status = document.querySelector('[data-status]');
if (status) {
  let hours = null;
  try { hours = JSON.parse(status.dataset.hours); } catch { hours = null; }
  const lang = status.dataset.lang === 'en' ? 'en' : 'el';
  const tz = status.dataset.tz || 'Europe/Athens';
  const label = status.querySelector('[data-status-label]');
  const detail = status.querySelector('[data-status-detail]');
  const update = () => {
    if (!hours) return;
    const s = openStatus(hours, zonedNow(new Date(), tz));
    const text = describeStatus(s, lang);
    status.classList.toggle('is-open', s.open);
    status.classList.toggle('is-closed', !s.open);
    if (label.textContent !== text.label) label.textContent = text.label;
    const d = text.detail ? ` · ${text.detail}` : '';
    if (detail.textContent !== d) detail.textContent = d;
  };
  update();
  setInterval(update, 30 * 1000);
}

// Highlight the category currently on screen in the category bar.
const links = new Map([...document.querySelectorAll('[data-cat-link]')].map((a) => [a.dataset.catLink, a]));
const sections = [...document.querySelectorAll('[data-cat]')];
if (links.size && sections.length && 'IntersectionObserver' in window) {
  const bar = document.querySelector('.cat-nav-in');
  const visible = new Set();
  let current = null;
  const setActive = (id) => {
    if (id === current) return;
    current = id;
    links.forEach((a, key) => a.classList.toggle('is-active', key === id));
    const a = links.get(id);
    if (a && bar) {
      const left = a.offsetLeft - (bar.clientWidth - a.offsetWidth) / 2;
      bar.scrollTo({ left: Math.max(0, left), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  };
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) visible.add(e.target.dataset.cat); else visible.delete(e.target.dataset.cat);
    }
    const first = sections.find((s) => visible.has(s.dataset.cat));
    if (first) setActive(first.dataset.cat);
  }, { rootMargin: '-140px 0px -55% 0px' });
  sections.forEach((s) => io.observe(s));
}
