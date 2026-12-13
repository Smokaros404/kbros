import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedNow, openStatus, describeStatus } from '../public/js/hours.js';

const week = (open = '10:00', close = '23:00') =>
  Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, { closed: false, open, close }]));
const at = (day, hhmm) => ({ day, minutes: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) });

test('zonedNow uses Greek time, not the visitor clock', () => {
  // 21:30 UTC on Wed 1 July 2026 is 00:30 on Thursday in Athens (UTC+3).
  assert.deepEqual(zonedNow(new Date('2026-07-01T21:30:00Z'), 'Europe/Athens'), { day: 3, minutes: 30 });
  // Winter time (UTC+2): 22:15 UTC on Sun 13 Dec 2026 is 00:15 Monday.
  assert.deepEqual(zonedNow(new Date('2026-12-13T22:15:00Z'), 'Europe/Athens'), { day: 0, minutes: 15 });
  // Midnight is hour 0, never 24.
  assert.deepEqual(zonedNow(new Date('2026-12-13T22:00:00Z'), 'Europe/Athens'), { day: 0, minutes: 0 });
});

test('normal day: open between opening and closing', () => {
  const h = week();
  assert.deepEqual(openStatus(h, at(2, '09:59')), { open: false, next: { inDays: 0, day: 2, time: '10:00' } });
  assert.deepEqual(openStatus(h, at(2, '10:00')), { open: true, closesAt: '23:00' });
  assert.deepEqual(openStatus(h, at(2, '22:59')), { open: true, closesAt: '23:00' });
  assert.deepEqual(openStatus(h, at(2, '23:00')), { open: false, next: { inDays: 1, day: 3, time: '10:00' } });
});

test('late shift past midnight (18:00 - 02:00)', () => {
  const h = week('18:00', '02:00');
  assert.equal(openStatus(h, at(5, '17:59')).open, false);
  assert.deepEqual(openStatus(h, at(5, '23:30')), { open: true, closesAt: '02:00' });
  // 01:00 on Sunday still belongs to Saturday's shift.
  assert.deepEqual(openStatus(h, at(6, '01:00')), { open: true, closesAt: '02:00' });
  assert.deepEqual(openStatus(h, at(6, '02:00')), { open: false, next: { inDays: 0, day: 6, time: '18:00' } });
});

test('late shift of a closed day does not spill over', () => {
  const h = week('18:00', '02:00');
  h.sat.closed = true;
  assert.equal(openStatus(h, at(6, '01:00')).open, false);
  // Friday's shift still spills into Saturday morning.
  assert.equal(openStatus(h, at(5, '01:00')).open, true);
});

test('closed days are skipped when looking for the next opening', () => {
  const h = week();
  h.mon.closed = true;
  h.tue.closed = true;
  assert.deepEqual(openStatus(h, at(6, '23:30')).next, { inDays: 3, day: 2, time: '10:00' });
});

test('only today open and already closed: next opening is in a week', () => {
  const h = week();
  for (const d of ['tue', 'wed', 'thu', 'fri', 'sat', 'sun']) h[d].closed = true;
  assert.deepEqual(openStatus(h, at(0, '23:30')).next, { inDays: 7, day: 0, time: '10:00' });
});

test('closed every day', () => {
  const h = week();
  for (const d of Object.keys(h)) h[d].closed = true;
  assert.deepEqual(openStatus(h, at(3, '12:00')), { open: false, next: null });
  assert.deepEqual(describeStatus({ open: false, next: null }, 'en'), { label: 'Closed now', detail: '' });
});

test('status text in Greek and English', () => {
  assert.deepEqual(describeStatus({ open: true, closesAt: '23:00' }, 'el'), { label: 'Ανοιχτά τώρα', detail: 'κλείνει στις 23:00' });
  assert.equal(describeStatus({ open: false, next: { inDays: 1, day: 1, time: '10:00' } }, 'en').detail, 'opens tomorrow at 10:00');
  assert.equal(describeStatus({ open: false, next: { inDays: 3, day: 5, time: '09:00' } }, 'el').detail, 'ανοίγει το Σάββατο στις 09:00');
  assert.equal(describeStatus({ open: false, next: { inDays: 0, day: 5, time: '09:00' } }, 'en').detail, 'opens today at 09:00');
});
