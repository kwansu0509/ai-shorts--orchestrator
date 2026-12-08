// Whisper 정렬: 들은 단어의 실제 시각으로 자막 단어 시간을 맞추고, 끝말이 들렸는지 따로 확인한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempRoot, prepareSampleProject } from './helpers.mjs';

const FAKE = fileURLToPath(new URL('./fixtures/fake-whisper.mjs', import.meta.url));
const W = () => import('../tools/whisper.mjs');
const rec = (...w) => w.map(([text, start, end]) => ({ text, start, end }));

test('alignWords: same words → the heard times are used as they are', async () => {
  const { alignWords } = await W();
  const r = alignWords('운명은 이렇게 문을 두드린다.', rec(['운명은', 0.2, 0.6], ['이렇게', 0.7, 1.1], ['문을', 1.5, 1.8], ['두드린다', 1.8, 2.5]), 3);
  assert.deepEqual(r.words, [
    { text: '운명은', start: 0.2, end: 0.6 }, { text: '이렇게', start: 0.7, end: 1.1 },
    { text: '문을', start: 1.5, end: 1.8 }, { text: '두드린다.', start: 1.8, end: 2.5 }]);
  assert.equal(r.matched_ratio, 1);
});

test('alignWords: different spacing and digits read aloud still line up in order', async () => {
  const { alignWords } = await W();
  const a = alignWords('이렇게 문을 두드린다', rec(['이렇', 0, 0.4], ['게문을', 0.4, 1.0], ['두드', 1.0, 1.4], ['린다', 1.4, 1.8]), 2);
  assert.deepEqual(a.words.map((w) => w.text), ['이렇게', '문을', '두드린다']);
  assert.ok(Math.abs(a.words[1].start - 0.6) < 0.01, JSON.stringify(a.words));
  assert.equal(a.words[2].end, 1.8);
  const b = alignWords('교향곡 5번 1악장', rec(['교향곡', 0.1, 0.7], ['오번', 0.8, 1.2], ['일악장', 1.3, 2.0]), 2.2);
  assert.equal(b.words.length, 3);
  assert.equal(b.words[0].start, 0.1);
  assert.equal(b.words[2].end, 2);
  for (let i = 1; i < 3; i++) assert.ok(b.words[i].start >= b.words[i - 1].end - 1e-9, JSON.stringify(b.words));
  assert.ok(b.matched_ratio >= 0.5 && b.matched_ratio < 1);
  assert.ok(Math.abs(b.words[1].start - 0.8) < 0.11, JSON.stringify(b.words));
});

test('alignWords: when what was heard is too different (or nothing), it gives null so the old way is used', async () => {
  const { alignWords } = await W();
  assert.equal(alignWords('운명은 이렇게 문을 두드린다', rec(['전혀', 0, 1], ['다른말', 1, 2]), 3), null);
  assert.equal(alignWords('운명은 이렇게', [], 3), null);
});

test('tailCheck: last syllables heard / cut off / bait leaked', async () => {
  const { tailCheck } = await W();
  assert.deepEqual(tailCheck('문을 두드린다.', '문을 두드린다'), { tail_ok: true, bait_leak: false });
  assert.equal(tailCheck('문을 두드립니다.', '문을 두드립니다 ').tail_ok, true);
  assert.equal(tailCheck('운명은 이렇게 문을 두드린다.', '운명은 이렇게 문을 두드').tail_ok, false);
  assert.equal(tailCheck('운명은 이렇게 문을 두드린다.', '운명은 이렇게').tail_ok, false);
  assert.deepEqual(tailCheck('문을 두드린다.', '문을 두드린다 감사합니다'), { tail_ok: true, bait_leak: true });
  assert.equal(tailCheck('정말 감사합니다.', '정말 감사합니다').bait_leak, false); // 대본이 원래 그 말로 끝나면 샌 게 아니다
  assert.equal(tailCheck('교향곡 오번', '교향곡 5번').tail_ok, true); // 숫자로 받아 적어도 끝 글자가 맞으면 통과
});

test('transcribeFiles: one run for all files, noise lines ignored, retries on cpu when the gpu run dies', async () => {
  const { transcribeFiles } = await W();
  const cfg = { engine: 'whisper', python: process.execPath, script: FAKE, model: 'large-v3', device: 'auto' };
  process.env.FAKE_WHISPER_TEXT = JSON.stringify({ a: '첫 문장', b: '둘째 문장' });
  const r = await transcribeFiles(['/x/a.wav', '/x/b.wav'], cfg);
  assert.equal(r.device, 'cuda');
  assert.deepEqual(r.files.map((f) => f.text), ['첫 문장', '둘째 문장']);
  process.env.FAKE_WHISPER_GPU_CRASH = '1';
  try {
    const c = await transcribeFiles(['/x/a.wav'], cfg);
    assert.equal(c.device, 'cpu');
    assert.match(c.note, /cpu/i);
    await assert.rejects(transcribeFiles(['/x/a.wav'], { ...cfg, device: 'cuda' }), /cudnn/);
  } finally { delete process.env.FAKE_WHISPER_GPU_CRASH; delete process.env.FAKE_WHISPER_TEXT; }
  await assert.rejects(transcribeFiles(['/x/a.wav'], { ...cfg, python: 'no-such-python-xyz' }), /실행하지 못/);
});

test('narrateProject: off by default; with whisper the words carry heard times and tail results are only recorded', async () => {
  const { dir, id, rootDir } = await prepareSampleProject('wh1');
  const before = JSON.parse(fs.readFileSync(path.join(dir, '05_narration.json'), 'utf8'));
  assert.equal(before.whisper, undefined);
  const script = JSON.parse(fs.readFileSync(path.join(dir, '03_script_final.json'), 'utf8'));
  const first = script.scenes[0];
  const heard = first.narration.replace(/[.,!?]/g, '');
  const cut = script.scenes[1].narration.replace(/[.,!?]/g, '').split(/\s+/).slice(0, -1).join(' '); // 끝 단어가 안 들린 장면
  process.env.FAKE_WHISPER_TEXT = JSON.stringify({ [`scene-${String(first.id).padStart(2, '0')}`]: heard, [`scene-${String(script.scenes[1].id).padStart(2, '0')}`]: cut });
  fs.writeFileSync(path.join(rootDir, 'config/align.local.json'), JSON.stringify({ engine: 'whisper', python: process.execPath, script: FAKE, model: 'm', device: 'cpu' }));
  const { narrateProject } = await import('../tools/tts.mjs');
  try {
    const out = await narrateProject(id);
    const s0 = out.scenes[0];
    assert.equal(s0.align, 'whisper');
    assert.equal(s0.words[0].start, 0.2);
    assert.equal(s0.words.length, first.narration.trim().split(/\s+/).length);
    assert.equal(s0.whisper.tail_ok, true);
    assert.equal(out.scenes[1].whisper.tail_ok, false);
    assert.equal(out.scenes[2].align, 'silence'); // "가짜 문장"은 대본과 달라 예전 방식으로
    assert.ok(out.scenes[2].words.length > 0);
    assert.equal(out.whisper.device, 'cpu');
    assert.ok(out.whisper.tail_flags.includes(out.scenes[1].id));
    // 실행 파일이 없어도 제작은 멈추지 않는다
    fs.writeFileSync(path.join(rootDir, 'config/align.local.json'), JSON.stringify({ engine: 'whisper', python: 'no-such-python-xyz', script: FAKE }));
    const out2 = await narrateProject(id);
    assert.match(out2.whisper.error, /실행하지 못/);
    assert.ok(out2.scenes.every((s) => s.align === 'silence' && s.words.length));
  } finally { delete process.env.FAKE_WHISPER_TEXT; }
});

test('snapWordsToSpeech: a pause Whisper glued onto a word is cut off (word starts when the sound starts)', async () => {
  const { snapWordsToSpeech } = await W();
  const w = (text, start, end) => ({ text, start, end });
  // 캉캉 장면 3: "오르페." 뒤 0.97초 쉼이 "신화를"에 붙어 1초 일찍 켜졌다
  const words = [w('1858년', 0, 1.16), w('오르페.', 3.16, 3.72), w('신화를', 3.72, 5.16), w('비튼', 5.16, 5.64)];
  const silences = [{ start: 0, end: 0.15 }, { start: 3.8, end: 4.75 }, { start: 5.7, end: Infinity }];
  const r = snapWordsToSpeech(words, silences);
  assert.equal(r[0].start, 0.15);            // 첫 단어: 앞 무음 뒤에서 시작
  assert.deepEqual([r[1].start, r[1].end], [3.16, 3.72]);
  assert.equal(r[2].start, 4.75);            // 쉼이 끝난 뒤에 켜진다
  assert.equal(r[2].end, 5.16);
  assert.deepEqual(r[3], words[3]);
  // 쉼이 단어 뒤쪽에 붙은 경우: 말이 끝난 곳에서 강조를 끈다
  assert.deepEqual(snapWordsToSpeech([w('장면,', 1.0, 2.0)], [{ start: 1.3, end: 1.9 }]), [w('장면,', 1.0, 1.3)]);
  // 너무 짧아지면(0.08초 미만) 건드리지 않는다. 무음 정보가 없으면 그대로
  assert.deepEqual(snapWordsToSpeech([w('이', 0, 0.2)], [{ start: 0, end: 0.18 }]), [w('이', 0, 0.2)]);
  assert.deepEqual(snapWordsToSpeech(words, []), words);
  assert.notEqual(r[0], words[0]); // 원본은 바꾸지 않는다
  assert.equal(words[0].start, 0);
});
