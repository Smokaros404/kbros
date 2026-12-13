import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../src/validate.js';
import { defaultSettings } from '../src/store.js';
import { checkPasswordRules, hashPassword, verifyPassword } from '../src/security/password.js';
import { clientKey, createLimiter } from '../src/security/rateLimit.js';
import { parseCookies } from '../src/security/sessions.js';

test('prices are parsed exactly into cents', () => {
  const p = (x) => v.price({ price: x });
  assert.equal(p('4,50'), 450);
  assert.equal(p('4.5'), 450);
  assert.equal(p('4'), 400);
  assert.equal(p('€ 3,80'), 380);
  assert.equal(p(4.5), 450);
  assert.equal(p(0.1 + 0.2), 30);
  assert.equal(p('0'), 0);
  assert.equal(p('9999.99'), 999999);
  for (const bad of ['-1', '1e3', '12345', 'abc', '4.555', '', '4,5,0', null, undefined, {}, [], NaN, Infinity]) {
    assert.throws(() => p(bad), v.ValidationError, String(bad));
  }
});

test('text is cleaned and length-checked', () => {
  const t = (s, o = {}) => v.text({ a: s }, 'a', { max: 10, ...o });
  assert.equal(t('  hi  '), 'hi');
  assert.equal(t('a\u0000b\u202Ec\u200Bd'), 'abcd');
  assert.equal(t('a\nb'), 'a b');
  assert.equal(t('a\r\n\r\n\r\n\r\nb', { multiline: true }), 'a\n\nb');
  assert.equal(t('ααααααααα'), 'ααααααααα'); // 9 Greek letters fit in 10
  assert.throws(() => t('12345678901'), /at most 10/);
  assert.throws(() => t('', { required: true }), /required/);
  assert.throws(() => t({}), /must be text/);
  assert.equal(t(undefined), '');
});

test('links must be https and on the right site', () => {
  const fb = (u) => v.httpsUrl({ u }, 'u', { hosts: ['facebook.com', 'fb.com'] });
  assert.equal(fb('https://www.facebook.com/kbros'), 'https://www.facebook.com/kbros');
  assert.equal(fb('https://m.facebook.com/kbros'), 'https://m.facebook.com/kbros');
  assert.equal(fb(''), '');
  for (const bad of ['javascript:alert(1)', 'http://facebook.com/x', 'https://evilfacebook.com/x', 'https://facebook.com.evil.io/',
    'https://user:pass@facebook.com/', 'data:text/html,hi', '//facebook.com/x', 'facebook.com/kbros']) {
    assert.throws(() => fb(bad), v.ValidationError, bad);
  }
});

const goodSettings = () => ({ ...defaultSettings(), name: 'Kbros' });

test('settings: instagram, coordinates and hours', () => {
  const s = (patch) => v.settings({ ...goodSettings(), ...patch });
  assert.equal(s({ instagram: '@kbros.lemnos' }).instagram, 'kbros.lemnos');
  assert.equal(s({ instagram: 'https://www.instagram.com/kbros.lemnos/?hl=el' }).instagram, 'kbros.lemnos');
  assert.throws(() => s({ instagram: 'kbros<script>' }), /Instagram/);
  assert.deepEqual([s({ lat: '39,8759', lng: '25.0623' }).lat, s({ lat: '39,8759', lng: '25.0623' }).lng], [39.8759, 25.0623]);
  assert.throws(() => s({ lat: '39.8', lng: '' }), /both/);
  assert.throws(() => s({ lat: '91', lng: '25' }), /Latitude/);
  assert.throws(() => s({ email: 'not an email' }), /Email/);
  assert.throws(() => s({ phone: '<b>123</b>' }), /Phone/);
  assert.throws(() => s({ name: '' }), /required/);
  const hours = goodSettings().hours;
  assert.throws(() => s({ hours: { ...hours, mon: { closed: false, open: '10:00', close: '10:00' } } }), /same/);
  assert.doesNotThrow(() => s({ hours: { ...hours, mon: { closed: true, open: '10:00', close: '10:00' } } }));
  assert.throws(() => s({ hours: { ...hours, tue: { closed: false, open: '24:00', close: '10:00' } } }), /time/);
  assert.throws(() => s({ hours: { ...hours, wed: undefined } }), v.ValidationError);
  assert.throws(() => s({ hours: { ...hours, thu: { closed: 'no', open: '10:00', close: '11:00' } } }), v.ValidationError);
  assert.throws(() => v.settings(null), v.ValidationError);
  assert.throws(() => v.settings([]), v.ValidationError);
});

test('products: full and partial', () => {
  const full = v.product({ category_id: 1, name: 'Τοστ', price: '2,50' });
  assert.deepEqual(full, { category_id: 1, name: 'Τοστ', name_en: '', description: '', description_en: '', price_cents: 250, available: 1, visible: 1, featured: 0 });
  assert.deepEqual(v.product({ available: false }, { partial: true }), { available: 0 });
  assert.throws(() => v.product({ available: 'yes' }, { partial: true }), v.ValidationError);
  assert.throws(() => v.product({ hacker: 1 }, { partial: true }), /Nothing to update/);
  assert.throws(() => v.product({ category_id: '1 OR 1=1', name: 'x', price: '1' }), v.ValidationError);
  assert.throws(() => v.product({ category_id: 1, name: '   ', price: '1' }), /required/);
});

test('ids', () => {
  assert.equal(v.id('12'), 12);
  for (const bad of ['0', '-1', '1.5', 'abc', '12345678901', '', null, 1.5, -3]) assert.throws(() => v.id(bad), v.ValidationError, String(bad));
  assert.throws(() => v.idList({ ids: [1, 1] }, 'ids'), v.ValidationError);
});

test('password rules and hashing', async () => {
  assert.match(checkPasswordRules('short'), /at least 10/);
  assert.match(checkPasswordRules('owner12345', 'OWNER12345'), /same as the username/);
  assert.match(checkPasswordRules('aaaaaaaaaaaa'), /repeated/);
  assert.equal(checkPasswordRules('three random words'), null);
  const hash = await hashPassword('three random words');
  assert.match(hash, /^scrypt\$32768\$8\$1\$/);
  assert.equal(await verifyPassword('three random words', hash), true);
  assert.equal(await verifyPassword('three random word', hash), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
  assert.equal(await verifyPassword('x', 'scrypt$1024$8$1$AAAA$AAAA'), false); // weak params refused
  assert.notEqual(await hashPassword('same'), await hashPassword('same')); // salted
});

test('rate limiter and client keys', () => {
  const l = createLimiter({ windowMs: 60000, max: 2 });
  assert.equal(l.hit('a'), 0);
  assert.equal(l.hit('a'), 0);
  assert.ok(l.hit('a') > 0);
  assert.ok(l.blocked('a') > 0);
  assert.equal(l.blocked('b'), 0);
  l.reset('a');
  assert.equal(l.blocked('a'), 0);
  l.stop();
  assert.equal(clientKey('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(clientKey('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(clientKey(undefined), 'unknown');
});

test('cookie parsing', () => {
  assert.deepEqual({ ...parseCookies('a=1; b=two%20words; a=ignored; bad; =x') }, { a: '1', b: 'two words' });
  assert.deepEqual({ ...parseCookies('c=%E0%A4%A') }, { c: '%E0%A4%A' });
  assert.deepEqual({ ...parseCookies(undefined) }, {});
  assert.equal(parseCookies('__proto__=1').__proto__, '1'); // no prototype pollution
  assert.equal({}.polluted, undefined);
});
