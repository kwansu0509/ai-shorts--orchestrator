// 발음 사전: TTS가 읽기 전에 숫자·작품번호·조성·사전 낱말을 한국어 읽기로 바꾼다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempRoot } from './helpers.mjs';

const P = () => import('../tools/pronounce.mjs');

test('sino / native numbers', async () => {
  const { sino, native } = await P();
  assert.deepEqual([0, 5, 10, 15, 100, 110, 1725, 1808, 10000, 20000, 12345].map(sino),
    ['영', '오', '십', '십오', '백', '백십', '천칠백이십오', '천팔백팔', '만', '이만', '만이천삼백사십오']);
  assert.deepEqual([1, 2, 3, 4, 10, 12, 20, 21, 34, 99].map(native), ['한', '두', '세', '네', '열', '열두', '스무', '스물한', '서른네', '아흔아홉']);
});

test('applyPronunciation: years, movements, piece numbers, catalogue numbers, keys, counters', async () => {
  tempRoot();
  const { applyPronunciation } = await P();
  const say = (t) => applyPronunciation(t).text;
  assert.equal(say('1808년에 나온 교향곡 5번 1악장'), '천팔백팔년에 나온 교향곡 오번 일악장');
  assert.equal(say('BWV 565와 K.626, K. 331'), '비 더블유 브이 오백육십오와 케이 육백이십육, 케이 삼백삼십일');
  assert.equal(say('녹턴 Op. 9 No. 2'), '녹턴 작품번호 구 이번');
  assert.equal(say('d단조에서 E♭장조, F#단조로'), '디단조에서 이 플랫 장조, 에프 샤프 단조로');
  assert.equal(say('3개의 음, 2배 빠르게, 20살, 3번째 마디'), '세 개의 음, 두 배 빠르게, 스무 살, 세 번째 마디');
  assert.equal(say('1번째'), '첫 번째');
  assert.equal(say('3.5%'), '삼 점 오 퍼센트');
  assert.equal(say('16마디, 19세기, 4분의 3박자'), '십육마디, 십구세기, 사분의 삼박자');
  assert.equal(say('2/4박자와 6/8 박자'), '사분의 이박자와 팔분의 육박자');
  assert.equal(say('G선상의 아리아'), '지선상의 아리아');
  assert.equal(say('이미 한글인 문장은 그대로.'), '이미 한글인 문장은 그대로.');
});

test('ambiguous or unknown things are left alone and reported', async () => {
  tempRoot();
  const { applyPronunciation } = await P();
  const r = applyPronunciation('같은 음을 3번 치는 Lacrimosa, 169 그리고 교향곡 5번');
  assert.equal(r.text, '같은 음을 3번 치는 Lacrimosa, 169 그리고 교향곡 오번');
  assert.deepEqual(r.leftover, ['3번', 'Lacrimosa', '169']);
  assert.ok(r.changed);
  assert.deepEqual(applyPronunciation('그대로').leftover, []);
  assert.equal(applyPronunciation('그대로').changed, false);
});

test('local dictionary (config/pronunciation.local.json) adds and overrides words', async () => {
  const root = tempRoot();
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/pronunciation.local.json'), JSON.stringify({ words: [{ from: 'Lacrimosa', to: '라크리모사' }, { from: 'G선상', to: '쥐선상' }] }));
  const { applyPronunciation } = await P();
  const r = applyPronunciation('Lacrimosa와 G선상');
  assert.equal(r.text, '라크리모사와 쥐선상');
  assert.deepEqual(r.leftover, []);
});

test('narrateProject speaks the converted text and records what was left', async () => {
  const { prepareSampleProject } = await import('./helpers.mjs');
  const { dir, id } = await prepareSampleProject('pron1');
  const f = path.join(dir, '03_script_final.json');
  const script = JSON.parse(fs.readFileSync(f, 'utf8'));
  script.scenes[0].tts_text = '1725년의 Minuet';
  fs.writeFileSync(f, JSON.stringify(script));
  const { narrateProject } = await import('../tools/tts.mjs');
  const out = await narrateProject(id);
  assert.equal(out.scenes[0].spoken_text, '천칠백이십오년의 Minuet');
  assert.deepEqual(out.scenes[0].pronunciation_leftover, ['Minuet']);
  assert.deepEqual(out.pronunciation_warnings, [{ scene_id: out.scenes[0].id, leftover: ['Minuet'] }]);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).scenes[0].tts_text, '1725년의 Minuet');
});
