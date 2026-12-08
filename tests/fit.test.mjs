import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitFontSize } from '../video/src/fit.ts';

test('long Korean line without spaces shrinks within bounds', () => {
  const s = fitFontSize('가'.repeat(40), { maxWidth: 960, maxLines: 2, base: 72, min: 36 });
  assert.ok(s <= 48 && s >= 36, String(s));
});

test('short text keeps base size', () => {
  assert.equal(fitFontSize('바흐', { maxWidth: 960, maxLines: 2, base: 72, min: 36 }), 72);
});

test('latin text is narrower than CJK', () => {
  const k = fitFontSize('가'.repeat(30), { maxWidth: 960, maxLines: 1, base: 72, min: 10 });
  const l = fitFontSize('a'.repeat(30), { maxWidth: 960, maxLines: 1, base: 72, min: 10 });
  assert.ok(l > k);
});

test('never below min', () => {
  assert.equal(fitFontSize('가'.repeat(500), { maxWidth: 960, maxLines: 2, base: 72, min: 36 }), 36);
});
