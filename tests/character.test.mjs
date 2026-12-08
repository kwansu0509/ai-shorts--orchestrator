// 캐릭터(템포) 포즈 세트와 영상 배치 테스트
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const FAKE = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));

test('codex gets the prompt first and the reference image with -i last', async () => {
  const { generateImage } = await import('../tools/imagegen.mjs');
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'ref-'));
  const ref = path.join(dir, 'base.png');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64', '-frames:v', '1', ref]);
  const argsOut = path.join(dir, 'args.json');
  process.env.FAKE_CODEX_ARGS_OUT = argsOut;
  try {
    await generateImage('same fox, pointing', path.join(dir, 'o.png'), { engine: 'codex', codex_bin: process.execPath, codex_args_prefix: [FAKE], timeout_sec: 30 }, { refImages: [ref] });
  } finally { delete process.env.FAKE_CODEX_ARGS_OUT; }
  const args = JSON.parse(fs.readFileSync(argsOut, 'utf8'));
  const i = args.indexOf('-i');
  assert.ok(i >= 0, args.join(' '));
  assert.equal(args[i + 1], ref);
  // -i 는 뒤의 값을 모두 그림으로 받으므로 프롬프트는 반드시 -i 앞에 와야 한다
  const p = args.findIndex((x) => x.includes('Prompt:'));
  assert.ok(p >= 0 && p < i, `prompt must come before -i: ${args.join(' | ')}`);
  assert.equal(args.length, i + 2, 'nothing after the image path');
  assert.match(args[p], /reference image/i);
});

function setupPicked(root) {
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/imagegen.json'), JSON.stringify({ engine: 'mock' }));
  const cdir = path.join(root, 'out', 'character');
  fs.mkdirSync(cdir, { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=orange:s=1080x1920', '-frames:v', '1', path.join(cdir, 'tempo-fox.png')]);
  fs.writeFileSync(path.join(cdir, 'candidates.json'), JSON.stringify({ candidates: [{ id: 'tempo-fox', name: '템포 (여우)', file: 'tempo-fox.png', prompt: 'fox' }] }));
}

test('character-poses builds a 5-pose set for the picked candidate', async () => {
  const root = tempRoot();
  setupPicked(root);
  const { makePoses, POSES } = await import('../tools/character-poses.mjs');
  assert.deepEqual(POSES.map((p) => p.id), ['explain', 'point', 'surprised', 'think', 'happy']);
  const r = await makePoses({ pick: 'tempo-fox', name: '템포' });
  assert.equal(r.made.length, 5);
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'assets/character/character.json'), 'utf8'));
  assert.equal(meta.name, '템포');
  assert.ok(fs.existsSync(path.join(root, 'assets/character', meta.base)));
  for (const p of POSES) assert.ok(fs.existsSync(path.join(root, 'assets/character', meta.poses[p.id])), p.id);
});

test('character-poses --only regenerates just one pose', async () => {
  const root = tempRoot();
  setupPicked(root);
  const { makePoses } = await import('../tools/character-poses.mjs');
  await makePoses({ pick: 'tempo-fox', name: '템포' });
  const f = path.join(root, 'assets/character/point.png');
  const before = fs.statSync(f).mtimeMs;
  const keep = fs.statSync(path.join(root, 'assets/character/explain.png')).mtimeMs;
  await new Promise((r) => setTimeout(r, 20));
  const r = await makePoses({ only: 'point' });
  assert.deepEqual(r.made, ['point']);
  assert.ok(fs.statSync(f).mtimeMs > before);
  assert.equal(fs.statSync(path.join(root, 'assets/character/explain.png')).mtimeMs, keep);
});

const S = (id) => ({ id, narration: '문장', on_screen_text: '', music: { role: 'none' }, visual: { type: 'kinetic-text', description: '' }, claims: [], est_seconds: 3 });

test('edit spec places the character per scene with talk frames; pose none hides it', async () => {
  const { buildEditSpec } = await import('../tools/edit.mjs');
  const visuals = { palette: { bg: '#000', fg: '#fff', accent: '#f00' }, layout_variant: 'A', component_requests: [],
    scenes: [{ id: 1, type: 'kinetic-text', props: {}, character_pose: 'point' }, { id: 2, type: 'score-highlight', props: {}, character_pose: 'none' }, { id: 3, type: 'quote', props: {} }] };
  const narration = { lang: 'ko', engine: 'mock', scenes: [1, 2, 3].map((id) => ({ id, file: `${id}.wav`, duration_sec: 2 })) };
  const character = { name: '템포', size: 300, position: 'bottom-left', poses: { explain: '07_brand/character/explain.png', point: '07_brand/character/point.png' } };
  const e = buildEditSpec({ script: { lang: 'ko', scenes: [S(1), S(2), S(3)] }, visuals, narration, music: { segments: [] }, character });
  assert.deepEqual(e.character, { name: '템포', size: 300, position: 'bottom-left' });
  assert.deepEqual(e.scenes[0].character, { image: '07_brand/character/point.png', pose: 'point', talk_frames: 60 });
  assert.equal(e.scenes[1].character, undefined);
  assert.equal(e.scenes[2].character.pose, 'explain'); // 기본 포즈
});

test('visuals schema accepts character_pose', async () => {
  const { validateArtifact } = await import('../tools/validate.mjs');
  const v = JSON.parse(fs.readFileSync(path.join(REPO, 'tests/fixtures/sample-project/06_visuals.json'), 'utf8'));
  v.scenes[0].character_pose = 'surprised';
  v.scenes[1].character_pose = 'none';
  assert.equal(validateArtifact('visuals', v).ok, true);
  v.scenes[0].character_pose = 'dance';
  assert.equal(validateArtifact('visuals', v).ok, false);
});

test('brand config enables the character Tempo', async () => {
  const { loadBrand } = await import('../tools/brand.mjs');
  const c = loadBrand().character;
  assert.equal(c.name, '템포');
  assert.equal(c.enabled, true);
});
