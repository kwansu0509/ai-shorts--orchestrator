import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEditSpec } from '../tools/edit.mjs';

const script = (scenes) => ({ lang: 'ko', scenes: scenes.map((s) => ({ id: s.id, narration: `문장 ${s.id}`, on_screen_text: '', music: s.music ?? { role: 'none' }, visual: { type: 'kinetic-text', description: '' }, claims: [], est_seconds: 3 })) });
const visuals = (ids) => ({ palette: { bg: '#000', fg: '#fff', accent: '#f00' }, layout_variant: 'B', scenes: ids.map((id) => ({ id, type: 'kinetic-text', props: { lines: ['x'] } })), component_requests: [] });
const narration = (durs) => ({ lang: 'ko', engine: 'mock', scenes: durs.map((d, i) => ({ id: i + 1, file: `05_narration/scene-0${i + 1}.wav`, duration_sec: d })) });

test('frames from narration + 0.3 s pad, sequential starts', () => {
  const e = buildEditSpec({ script: script([{ id: 1 }, { id: 2 }]), visuals: visuals([1, 2]), narration: narration([1.8, 2.0]), music: { mode: 'none', segments: [] } });
  assert.deepEqual(e.scenes.map((s) => s.duration_frames), [63, 69]);
  assert.deepEqual(e.scenes.map((s) => s.start_frame), [0, 63]);
  assert.equal(e.total_frames, 132);
  assert.equal(e.scenes[0].caption, '문장 1');
  assert.equal(e.width, 1080);
  assert.equal(e.height, 1920);
  assert.equal(e.layout_variant, 'B');
});

test('showcase music plays after narration: 1.0 + 4.0 + 0.3 s', () => {
  const music = { mode: 'B', segments: [{ scene_id: 1, source_ref: 's', file: '04_audio/a.wav', start_sec: 2, end_sec: 6, role: 'showcase' }] };
  const e = buildEditSpec({ script: script([{ id: 1, music: { role: 'showcase' } }]), visuals: visuals([1]), narration: narration([1.0]), music });
  assert.equal(e.scenes[0].duration_frames, 159);
  assert.equal(e.music[0].start_frame, 30);
  assert.equal(e.music[0].duration_frames, 120);
  assert.equal(e.music[0].trim_start_sec, 2);
  assert.equal(e.music[0].volume, 1.0);
  assert.equal(e.scenes[0].music_offset_frames, 30);
});

test('bed music is ducked to 0.25 and clipped to scene length', () => {
  const music = { mode: 'B', segments: [{ scene_id: 1, source_ref: 's', file: '04_audio/a.wav', start_sec: 0, end_sec: 10, role: 'bed' }] };
  const e = buildEditSpec({ script: script([{ id: 1, music: { role: 'bed' } }]), visuals: visuals([1]), narration: narration([2.0]), music });
  assert.equal(e.music[0].volume, 0.25);
  assert.equal(e.music[0].start_frame, 0);
  assert.equal(e.music[0].duration_frames, 69);
});

test('missing visual for a scene is an error', () => {
  assert.throws(() => buildEditSpec({ script: script([{ id: 1 }, { id: 2 }]), visuals: visuals([1]), narration: narration([1, 1]), music: { segments: [] } }), /장면 2/);
});
