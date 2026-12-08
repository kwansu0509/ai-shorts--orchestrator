// 60초 꽉 채우기(48~60초)와 영상 전체에 깔리는 음악(자동 음량 조절) 테스트
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';
import { bedVolumeAt } from '../video/src/duck.ts';

const REPO = fileURLToPath(new URL('..', import.meta.url));

test('brand length rules: 55 s target, 48–60 s allowed', async () => {
  const { loadBrand, checkLength } = await import('../tools/brand.mjs');
  const L = loadBrand().length;
  assert.deepEqual([L.target_seconds, L.min_seconds, L.max_seconds], [55, 48, 60]);
  assert.equal(checkLength(54).ok, true);
  const short = checkLength(41.4);
  assert.equal(short.ok, false);
  assert.equal(short.return_to, 'script');
  assert.match(short.reason, /짧/);
  assert.match(checkLength(66).reason, /깁니다/);
});

test('music-bed tool makes a bed exactly the video length, looping a short source', async () => {
  const { makeBed } = await import('../tools/music-bed.mjs');
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'bed-'));
  const src = path.join(dir, 'short.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=330:d=12', src]);
  const r = makeBed(src, path.join(dir, 'bed.wav'), { start: 2, duration: 55 });
  assert.ok(Math.abs(r.duration_sec - 55) < 0.1, String(r.duration_sec));
  assert.equal(r.looped, true);
});

test('bed volume ducks under narration and rises in the gaps', () => {
  const spans = [{ from: 0, to: 90 }, { from: 120, to: 200 }];
  const opts = { duck: 0.22, full: 0.9, ramp: 6 };
  assert.equal(bedVolumeAt(45, spans, opts), 0.22);
  assert.equal(bedVolumeAt(105, spans, opts), 0.9);
  const mid = bedVolumeAt(93, spans, opts);
  assert.ok(mid > 0.22 && mid < 0.9, String(mid));
  assert.equal(bedVolumeAt(250, spans, opts), 0.9);
});

const S = (id, n = '설명 문장') => ({ id, narration: n, on_screen_text: '', music: { role: 'none' }, visual: { type: 'kinetic-text', description: '' }, claims: [], est_seconds: 5 });

test('edit spec with a music bed: one continuous track, narration spans, no per-scene tracks', async () => {
  const { buildEditSpec } = await import('../tools/edit.mjs');
  const script = { lang: 'ko', scenes: [S(1), { ...S(2), music: { role: 'showcase' } }] };
  const visuals = { palette: { bg: '#000', fg: '#fff', accent: '#f00' }, layout_variant: 'A', scenes: [{ id: 1, type: 'kinetic-text', props: {} }, { id: 2, type: 'score-highlight', props: { highlight: [1] } }], component_requests: [] };
  const narration = { lang: 'ko', engine: 'mock', scenes: [{ id: 1, file: 'a.wav', duration_sec: 2 }, { id: 2, file: 'b.wav', duration_sec: 1 }] };
  const music = { mode: 'B', bed: { file: '04_audio/bed.wav', duration_sec: 60 }, segments: [{ scene_id: 2, source_ref: 's', file: '04_audio/bed.wav', start_sec: 0, end_sec: 3, role: 'showcase' }] };
  const e = buildEditSpec({ script, visuals, narration, music });
  assert.equal(e.music.length, 1);
  assert.equal(e.music[0].src, '04_audio/bed.wav');
  assert.equal(e.music[0].start_frame, 0);
  assert.equal(e.music[0].duration_frames, e.total_frames);
  assert.equal(e.music[0].bed, true);
  // 장면1: 0~60f 말함, 장면2: 69f 시작, 말 30f
  assert.deepEqual(e.music[0].narration_spans, [{ from: 0, to: 60 }, { from: 69, to: 99 }]);
  // 연속 음악에서는 악보 하이라이트를 고정 강조로
  assert.equal(e.scenes[1].props.static_highlight, true);
});

test('music schema accepts a bed', async () => {
  const { validateArtifact } = await import('../tools/validate.mjs');
  const m = JSON.parse(fs.readFileSync(path.join(REPO, 'tests/fixtures/sample-project/04_music.json'), 'utf8'));
  m.bed = { file: '04_audio/bed.wav', source_ref: 'sample-bach-minuet-g', start_sec: 0, duration_sec: 56, looped: true };
  assert.equal(validateArtifact('music', m).ok, true, JSON.stringify(validateArtifact('music', m).errors));
});

test('brief target_seconds defaults are 48–60', async () => {
  const { validateArtifact } = await import('../tools/validate.mjs');
  const b = JSON.parse(fs.readFileSync(path.join(REPO, 'tests/fixtures/sample-project/01_brief.json'), 'utf8'));
  b.target_seconds = 30;
  assert.equal(validateArtifact('brief', b).ok, false);
  b.target_seconds = 55;
  assert.equal(validateArtifact('brief', b).ok, true);
});

test('edit CLI reports a length check', async () => {
  const { buildEditSpec } = await import('../tools/edit.mjs');
  const { checkLength } = await import('../tools/brand.mjs');
  const e = buildEditSpec({ script: { lang: 'ko', scenes: [S(1)] }, visuals: { palette: { bg: '#000', fg: '#fff', accent: '#f00' }, layout_variant: 'A', scenes: [{ id: 1, type: 'kinetic-text', props: {} }], component_requests: [] }, narration: { lang: 'ko', engine: 'mock', scenes: [{ id: 1, file: 'a.wav', duration_sec: 10 }] }, music: { segments: [] } });
  assert.equal(checkLength(e.total_frames / 30).ok, false);
});

test('bed ducks only while words are actually spoken (silence before/after the voice keeps the music up)', async () => {
  const { buildEditSpec } = await import('../tools/edit.mjs');
  const script = { lang: 'ko', scenes: [S(1), S(2)] };
  const visuals = { palette: { bg: '#000', fg: '#fff', accent: '#f00' }, layout_variant: 'A', scenes: [{ id: 1, type: 'kinetic-text', props: {} }, { id: 2, type: 'kinetic-text', props: {} }], component_requests: [] };
  const narration = { lang: 'ko', engine: 'qwen3', scenes: [
    { id: 1, file: 'a.wav', duration_sec: 2, words: [{ text: '첫', start: 0.3, end: 0.6 }, { text: '말', start: 0.7, end: 1.5 }] },
    { id: 2, file: 'b.wav', duration_sec: 1 },
  ] };
  const music = { mode: 'A', bed: { file: '04_audio/bed.wav', duration_sec: 60 }, segments: [] };
  const e = buildEditSpec({ script, visuals, narration, music });
  // 장면1: 0.3초(9f)~1.5초(45f)만 덕킹. 단어 정보가 없는 장면2는 기존처럼 내레이션 전체(69f~99f)
  assert.deepEqual(e.music[0].narration_spans, [{ from: 9, to: 45 }, { from: 69, to: 99 }]);
});
