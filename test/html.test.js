import { test } from 'node:test';
import assert from 'node:assert/strict';
import { html, raw, escapeHtml, safeHref, jsonForScript } from '../src/views/html.js';

test('values are escaped by default', () => {
  const evil = `"><script>alert('x')</script>&`;
  assert.equal(String(html`<p title="${evil}">${evil}</p>`),
    '<p title="&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;">&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;</p>');
  assert.equal(String(html`${['<a>', raw('<b>')]}`), '&lt;a&gt;<b>');
  assert.equal(String(html`${null}${undefined}${false}${0}`), '0');
  assert.equal(escapeHtml('`'), '&#96;');
});

test('only safe link schemes pass', () => {
  assert.equal(safeHref('javascript:alert(1)'), '#');
  assert.equal(safeHref(' javascript:alert(1)'), '#');
  assert.equal(safeHref('data:text/html,x'), '#');
  assert.equal(safeHref('//evil.example/'), '#');
  assert.equal(safeHref('/en'), '/en');
  assert.equal(safeHref('tel:+302254012345'), 'tel:+302254012345');
  assert.equal(safeHref('https://www.instagram.com/kbros/'), 'https://www.instagram.com/kbros/');
});

test('JSON in a script tag cannot close the tag', () => {
  const out = String(jsonForScript({ a: '</script><script>alert(1)</script>', b: '\u2028' }));
  assert.ok(!out.includes('</script>'));
  assert.ok(!out.includes('\u2028'));
  assert.deepEqual(JSON.parse(out), { a: '</script><script>alert(1)</script>', b: '\u2028' });
});
