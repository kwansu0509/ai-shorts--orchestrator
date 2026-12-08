// 쇼츠 하단(제목·설명·버튼)과 겹치지 않는 배치
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SAFE, CAPTION_BOTTOM, CHARACTER_BOTTOM } from '../video/src/theme.ts';

const R = (p) => fs.readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

test('captions sit above the Shorts title/description area', () => {
  assert.ok(CAPTION_BOTTOM >= 520, String(CAPTION_BOTTOM));
});

test('character sits above a 3-line caption, content stays above the character', () => {
  assert.ok(CHARACTER_BOTTOM - CAPTION_BOTTOM >= 235, `${CHARACTER_BOTTOM} - ${CAPTION_BOTTOM}`);
  assert.ok(SAFE.bottom >= CHARACTER_BOTTOM, `${SAFE.bottom} >= ${CHARACTER_BOTTOM}`);
});

test('caption and character use the layout constants', () => {
  assert.match(R('video/src/Caption.tsx'), /bottom: CAPTION_BOTTOM/);
  assert.match(R('video/src/Character.tsx'), /bottom: CHARACTER_BOTTOM/);
  assert.ok(JSON.parse(R('company/brand.json')).character.size <= 240);
});

test('layout D is left-aligned and top-anchored, and allowed by the visuals schema', async () => {
  const { layoutBox, align } = await import('../video/src/theme.ts');
  assert.equal(align('D'), 'left');
  assert.equal(layoutBox('D').justifyContent, 'flex-start');
  assert.equal(layoutBox('A').justifyContent, 'center');
  assert.ok(JSON.parse(R('company/schemas/visuals.json')).properties.layout_variant.enum.includes('D'));
});
