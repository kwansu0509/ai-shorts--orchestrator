// 오프닝·마무리 문구·단어 자막·음량·캐릭터 후보 기능 테스트
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));

// ---------- 1. 오프닝 ----------
test('brand config has opening phrase, sting and ending pool', async () => {
  const { loadBrand } = await import('../tools/brand.mjs');
  const b = loadBrand();
  assert.equal(b.opening.text, 'Classic Shorts Demo');
  assert.ok(b.opening.duration_sec > 0 && b.opening.duration_sec <= 1.5);
  assert.ok(fs.existsSync(path.join(REPO, b.opening.sting)), 'sting wav committed');
  assert.ok(b.endings.length >= 5);
  for (const e of b.endings) { assert.ok(e.id); assert.ok(e.text); }
});

test('edit spec overlays the opening on scene 1 without lengthening the video', async () => {
  const { buildEditSpec } = await import('../tools/edit.mjs');
  const script = { lang: 'ko', scenes: [{ id: 1, narration: '안녕 바흐', on_screen_text: '', music: { role: 'none' }, visual: { type: 'kinetic-text', description: '' }, claims: [], est_seconds: 2 }] };
  const visuals = { palette: { bg: '#000', fg: '#fff', accent: '#f00' }, layout_variant: 'A', scenes: [{ id: 1, type: 'kinetic-text', props: { lines: ['x'] } }], component_requests: [] };
  const narration = { lang: 'ko', engine: 'mock', scenes: [{ id: 1, file: 'n.wav', duration_sec: 1.7 }] };
  const opening = { text: 'Classic Shorts Demo', duration_sec: 1.0, sting: '07_brand/sting.wav', sting_volume: 0.6 };
  const e = buildEditSpec({ script, visuals, narration, music: { segments: [] }, opening });
  assert.equal(e.total_frames, 60);
  assert.deepEqual(e.opening, { text: 'Classic Shorts Demo', start_frame: 0, duration_frames: 30, sting: '07_brand/sting.wav', sting_volume: 0.6 });
});

// ---------- 3. 마무리 문구 ----------
test('pickEnding avoids the endings used in the last 3 videos', async () => {
  tempRoot();
  const { pickEnding, loadBrand } = await import('../tools/brand.mjs');
  const ids = loadBrand().endings.map((e) => e.id);
  const recent = ids.slice(0, 3);
  for (let i = 0; i < 20; i++) assert.ok(!recent.includes(pickEnding(recent).id));
});

test('history remembers ending_id from the final script', async () => {
  const root = tempRoot();
  const { addVideo, readHistory } = await import('../tools/history.mjs');
  const dir = path.join(root, 'projects', 'e1');
  fs.cpSync(path.join(REPO, 'tests/fixtures/sample-project'), dir, { recursive: true });
  const s = JSON.parse(fs.readFileSync(path.join(dir, '03_script_final.json'), 'utf8'));
  s.ending_id = 'next-request';
  fs.writeFileSync(path.join(dir, '03_script_final.json'), JSON.stringify(s));
  addVideo('e1');
  assert.equal(readHistory().videos.at(-1).ending_id, 'next-request');
});

// ---------- 4-1. 단어 단위 자막 ----------
test('word timings follow pauses detected in the narration audio', async () => {
  const { wordTimings } = await import('../tools/align.mjs');
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'al-'));
  const wav = path.join(dir, 'n.wav');
  // 1.0초 소리 → 0.8초 침묵 → 1.0초 소리
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=300:d=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.8', '-f', 'lavfi', '-i', 'sine=f=300:d=1',
    '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1', '-ar', '44100', '-ac', '1', wav]);
  const words = wordTimings('첫 문장입니다. 두번째 문장이에요.', wav);
  assert.deepEqual(words.map((w) => w.text), ['첫', '문장입니다.', '두번째', '문장이에요.']);
  assert.ok(words[1].end <= 1.1, `first phrase ends by the pause: ${words[1].end}`);
  assert.ok(words[2].start >= 1.7, `second phrase starts after the pause: ${words[2].start}`);
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].start);
});

test('word timings fall back to proportional spread for silent mock audio', async () => {
  const { wordTimings } = await import('../tools/align.mjs');
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'al2-'));
  const wav = path.join(dir, 's.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '2', wav]);
  const words = wordTimings('가나 다라마', wav);
  assert.equal(words.length, 2);
  assert.equal(words[0].start, 0);
  assert.ok(Math.abs(words[1].end - 2) < 0.05);
  assert.ok(words[0].end < words[1].end);
});

test('edit spec passes word timings to captions', async () => {
  const { buildEditSpec } = await import('../tools/edit.mjs');
  const script = { lang: 'ko', scenes: [{ id: 1, narration: '안녕 바흐', on_screen_text: '', music: { role: 'none' }, visual: { type: 'kinetic-text', description: '' }, claims: [], est_seconds: 2 }] };
  const visuals = { palette: { bg: '#000', fg: '#fff', accent: '#f00' }, layout_variant: 'A', scenes: [{ id: 1, type: 'kinetic-text', props: {} }], component_requests: [] };
  const words = [{ text: '안녕', start: 0, end: 0.5 }, { text: '바흐', start: 0.5, end: 1 }];
  const narration = { lang: 'ko', engine: 'mock', scenes: [{ id: 1, file: 'n.wav', duration_sec: 1, words }] };
  const e = buildEditSpec({ script, visuals, narration, music: { segments: [] } });
  assert.deepEqual(e.scenes[0].words, words);
});

// ---------- 4-2. 음량 ----------
test('normalizeLoudness brings a quiet video to about -14 LUFS', { timeout: 120000 }, async () => {
  const { normalizeLoudness, measureLoudness } = await import('../tools/loudness.mjs');
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'ld-'));
  const src = path.join(dir, 'q.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x568:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4',
    '-filter:a', 'volume=0.02', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', src]);
  assert.ok(measureLoudness(src).integrated < -25);
  const out = path.join(dir, 'n.mp4');
  const r = normalizeLoudness(src, out);
  const m = measureLoudness(out);
  assert.ok(Math.abs(m.integrated - -14) <= 1.5, `integrated ${m.integrated}`);
  assert.ok(m.true_peak <= -0.5, `true peak ${m.true_peak}`);
  assert.equal(r.target, -14);
});

// ---------- 2. 캐릭터 후보 ----------
test('character candidates are generated into out/character with a manifest', async () => {
  const root = tempRoot();
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/imagegen.json'), JSON.stringify({ engine: 'mock' }));
  const { generateCandidates, CHARACTER_IDEAS } = await import('../tools/character-candidates.mjs');
  assert.ok(CHARACTER_IDEAS.length >= 4);
  const r = await generateCandidates({ count: 4 });
  assert.equal(r.candidates.length, 4);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'out/character/candidates.json'), 'utf8'));
  assert.equal(manifest.candidates.length, 4);
  for (const c of manifest.candidates) {
    assert.ok(fs.existsSync(path.join(root, 'out/character', c.file)));
    assert.ok(c.name && c.prompt);
  }
});
