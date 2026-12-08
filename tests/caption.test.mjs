// 자막: 말하는 단어를 굵게 강조해도 줄바꿈이 움직이지 않게, 단어마다 굵은 폭의 자리를 미리 잡는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { captionWordStyles, captionGroups } from '../video/src/captionWords.ts';

const P = { fg: '#fff', accent: '#fc0' };

test('the reserved slot is the same whether the word is active or not', () => {
  const on = captionWordStyles({ active: true, spoken: false }, P);
  const off = captionWordStyles({ active: false, spoken: false }, P);
  assert.deepEqual(on.box, off.box);
  assert.deepEqual(on.ghost, off.ghost);
  assert.equal(on.box.display, 'inline-grid');
  assert.equal(on.ghost.fontWeight, 700);
  assert.equal(on.ghost.visibility, 'hidden');
  assert.equal(on.ghost.gridArea, on.shown.gridArea); // 같은 칸에 겹쳐 놓는다
});

test('the visible word is still bold and accent-coloured while spoken, dimmed before', () => {
  const on = captionWordStyles({ active: true, spoken: false }, P).shown;
  const before = captionWordStyles({ active: false, spoken: false }, P).shown;
  const after = captionWordStyles({ active: false, spoken: true }, P).shown;
  assert.deepEqual([on.fontWeight, on.color, on.opacity], [700, '#fc0', 1]);
  assert.deepEqual([before.fontWeight, before.color, before.opacity], [400, '#fff', 0.75]);
  assert.deepEqual([after.fontWeight, after.color, after.opacity], [400, '#fff', 1]);
});

test('Caption.tsx uses the reserved-slot styles and no longer sets the weight on a plain inline span', () => {
  const src = fs.readFileSync(new URL('../video/src/Caption.tsx', import.meta.url), 'utf8');
  assert.match(src, /captionWordStyles/);
  assert.doesNotMatch(src, /fontWeight: active \? 700 : 400/);
});

test('captionGroups: a one-syllable word stays on the same line as the next word', () => {
  const g = (t) => captionGroups(t.split(' ')).map((idx) => idx.map((i) => t.split(' ')[i]).join(' '));
  // 도나우 장면 1: "빈"이 줄 끝에 혼자 남아 "비어 있는"으로 읽혔다
  assert.deepEqual(g("첫 가사는 '빈 사람들이여, 기뻐하라!'"), ['첫 가사는', "'빈 사람들이여,", "기뻐하라!'"]);
  assert.deepEqual(g('이 곡 어디서 들으셨나요?'), ['이 곡 어디서', '들으셨나요?']);
  assert.deepEqual(g('신나는 음악, 그 춤곡이죠.'), ['신나는', '음악,', '그 춤곡이죠.']);
  // 쉼표·마침표로 끝난 한 글자는 구절의 끝이라 뒤와 붙이지 않는다. 마지막 단어도 그대로
  assert.deepEqual(g('이번엔 미, 시. 끝'), ['이번엔', '미,', '시.', '끝']);
  // 줄이 너무 길어지지 않게 한 묶음은 세 단어까지
  assert.deepEqual(g('이 한 두 세 네 단어'), ['이 한 두', '세 네 단어']);
});

test('Caption.tsx keeps each group on one line', () => {
  const src = fs.readFileSync(new URL('../video/src/Caption.tsx', import.meta.url), 'utf8');
  assert.match(src, /captionGroups/);
  assert.match(src, /whiteSpace: 'nowrap'/);
});

test('visual designer is told to keep the main subject out of the caption band', () => {
  const src = fs.readFileSync(new URL('../.claude/agents/06-visual-designer.md', import.meta.url), 'utf8');
  assert.match(src, /자막 상자/);
  assert.match(src, /57~69%/);
});
