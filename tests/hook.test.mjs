// 개선 지침 v1: 첫 프레임 훅(1번), 글자 안전 영역(4번), 실험 기록
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateArtifact } from '../tools/validate.mjs';
import { SAFE, CAPTION_BOTTOM, CHARACTER_BOTTOM, TEXT_W, W } from '../video/src/theme.ts';
import { bedVolumeAt } from '../video/src/duck.ts';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const R = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const fx = (f) => JSON.parse(R(`tests/fixtures/sample-project/${f}`));
const clone = (x) => JSON.parse(JSON.stringify(x));

test('text keeps clear of the right-hand Shorts buttons (150px) and sits 55–70% down', () => {
  assert.ok(SAFE.right >= 150, String(SAFE.right));
  assert.ok(SAFE.left >= 40, String(SAFE.left));
  assert.equal(TEXT_W, W - SAFE.left - SAFE.right);
  assert.ok(CAPTION_BOTTOM >= 1920 * 0.3, `caption bottom edge must be at or above 70% height (${CAPTION_BOTTOM})`);
  assert.ok(CAPTION_BOTTOM + 230 <= 1920 * 0.45, 'a 3-line caption box stays below 55% height');
  for (const f of fs.readdirSync(path.join(REPO, 'video/src/scenes')).filter((f) => f.endsWith('.tsx'))) {
    assert.doesNotMatch(R(`video/src/scenes/${f}`), /SAFE\.x\b/, `${f} still uses symmetric SAFE.x`);
  }
  assert.doesNotMatch(R('video/src/Caption.tsx'), /SAFE\.x\b/);
});

test('hook scene type exists and shows its text from frame 0', () => {
  assert.ok(JSON.parse(R('video/src/scenes/types.json')).includes('hook'));
  assert.match(R('video/src/scenes/index.ts'), /hook: Hook/);
  const src = R('video/src/scenes/Hook.tsx');
  assert.doesNotMatch(src, /\[0, 1\]|opacity: interpolate/, 'no fade-in from transparent on the hook text');
});

test('first visual scene must be a hook with a background image (or the staff fallback)', () => {
  const v = fx('06_visuals.json');
  assert.deepEqual(validateArtifact('visuals', v).errors, []);
  const notHook = clone(v); notHook.scenes[0].type = 'kinetic-text';
  assert.ok(validateArtifact('visuals', notHook).errors.some((e) => e.includes('첫 장면')));
  const noBg = clone(v); delete noBg.scenes[0].image_file; delete noBg.scenes[0].props.background;
  assert.ok(validateArtifact('visuals', noBg).errors.some((e) => e.includes('배경')));
  const staff = clone(noBg); staff.scenes[0].props.background = 'staff';
  assert.deepEqual(validateArtifact('visuals', staff).errors, []);
});

test('first scene screen text is a short hook: 6–22 letters, at most 2 lines', () => {
  for (const name of ['script', 'script_final']) {
    const s = fx(name === 'script' ? '02_script.json' : '03_script_final.json');
    assert.deepEqual(validateArtifact(name, s).errors, [], name);
    for (const bad of ['살금살금이', '', '이 곡은 사실 바흐가 쓴 것이 아니라 다른 사람이 쓴 곡입니다', '한 줄\n두 줄\n세 줄']) {
      const b = clone(s); b.scenes[0].on_screen_text = bad;
      assert.ok(validateArtifact(name, b).errors.some((e) => e.includes('훅')), `${name}: ${JSON.stringify(bad)}`);
    }
  }
});

test('bed music is louder under narration during the first seconds so the famous melody is heard', () => {
  const opts = { duck: 0.22, full: 0.9, ramp: 6, intro_frames: 90, intro_duck: 0.45 };
  const spans = [{ from: 0, to: 150 }];
  assert.equal(bedVolumeAt(10, spans, opts), 0.45);
  assert.equal(bedVolumeAt(120, spans, opts), 0.22);
  assert.equal(bedVolumeAt(10, spans, { duck: 0.22, full: 0.9, ramp: 6 }), 0.22, 'old specs unchanged');
});

test('brand: sting off, intro music level and template version set; edit spec carries them', async () => {
  const b = JSON.parse(R('company/brand.json'));
  assert.equal(b.opening.sting_enabled, false);
  assert.ok(b.music_bed.intro_seconds >= 2 && b.music_bed.intro_duck > b.music_bed.duck_volume);
  assert.equal(b.template_version, 'v2-hook');
});

test('channel history records the template version of each video', async () => {
  const root = tempRoot();
  const dir = path.join(root, 'projects', 'h1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '01_brief.json'), R('tests/fixtures/sample-project/01_brief.json'));
  const { addVideo } = await import('../tools/history.mjs');
  assert.equal(addVideo('h1').template_version, 'v2-hook');
});

async function visualsProject(engineConfig) {
  const root = tempRoot();
  const dir = path.join(root, 'projects', 'img1');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/imagegen.json'), JSON.stringify(engineConfig));
  const v = fx('06_visuals.json');
  v.scenes[0] = { id: 1, type: 'hook', props: { lines: ['이 곡,', '바흐가 안 썼습니다'], prompt: 'baroque harpsichord by candlelight' } };
  v.scenes = v.scenes.filter((sc) => sc.type !== 'ai-image'); // 일반 AI 그림 장면은 실패하면 그대로 오류(이 테스트는 훅만 본다)
  fs.writeFileSync(path.join(dir, '06_visuals.json'), JSON.stringify(v));
  const { generateProjectImages } = await import('../tools/imagegen.mjs');
  const r = await generateProjectImages('img1');
  return { r, v: JSON.parse(fs.readFileSync(path.join(dir, '06_visuals.json'), 'utf8')) };
}

test('imagegen draws the hook background from props.prompt', async () => {
  const { v } = await visualsProject({ engine: 'mock' });
  assert.equal(v.scenes[0].image_file, '06_images/scene-01.png');
  assert.deepEqual(validateArtifact('visuals', v).errors, []);
});

test('if the hook background image fails, the hook falls back to the staff background instead of stopping', async () => {
  const { r, v } = await visualsProject({ engine: 'codex', codex_bin: 'definitely-not-codex-xyz', timeout_sec: 5 });
  assert.equal(v.scenes[0].image_file, undefined);
  assert.equal(v.scenes[0].props.background, 'staff');
  assert.ok(r.fallbacks.some((f) => f.id === 1));
  assert.deepEqual(validateArtifact('visuals', v).errors, []);
});

test('score scene can carry an explanation line above the score and a custom measure label, inside the safe area', () => {
  const src = R('video/src/scenes/ScoreHighlight.tsx');
  assert.match(src, /\btext\b/);
  assert.match(src, /measure_label/);
  assert.doesNotMatch(src, /SAFE\.x\b/);
  assert.match(R('.claude/agents/06-visual-designer.md'), /measure_label/);
});
