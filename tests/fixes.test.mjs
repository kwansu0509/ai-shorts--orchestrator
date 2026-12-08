import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateArtifact } from '../tools/validate.mjs';
import { buildEditSpec } from '../tools/edit.mjs';
import { safeUrl } from '../dashboard/public/util.js';

const REPO = fileURLToPath(new URL('..', import.meta.url));

test('TTS command timeout ends the whole process tree (compound command)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttsk-'));
  const script = `import { synthesizeSpeech } from ${JSON.stringify(pathToFileURL(path.join(REPO, 'tools/tts.mjs')).href)};
    synthesizeSpeech('안녕', ${JSON.stringify(path.join(dir, 'o.wav'))}, { engine: 'command', timeout_sec: 1, command: { cmd: 'node -e "setTimeout(()=>{},6000)" && node -e ""' } })
      .then(() => process.exit(0), (e) => { console.log(e.message); process.exit(2); });`;
  const f = path.join(dir, 's.mjs');
  fs.writeFileSync(f, script);
  const t0 = Date.now();
  const r = spawnSync('node', [f], { encoding: 'utf8' });
  assert.equal(r.status, 2, `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
  assert.match(r.stdout, /시간 초과/);
  assert.ok(Date.now() - t0 < 4000, `took ${Date.now() - t0} ms`);
});

test('review pass requires every check true', () => {
  const r = validateArtifact('review', { verdict: 'pass', reasons: ['ok'], checks: { render_ok: false, duration_ok: true } });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('render_ok')));
});

test('settings deny agents from running upload/auth tools', () => {
  const s = JSON.parse(fs.readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8'));
  assert.ok(s.permissions.deny.includes('Bash(node tools/upload-youtube.mjs*)'));
  assert.ok(s.permissions.deny.includes('Bash(node tools/auth-youtube.mjs*)'));
});

test('settings deny every upload/auth tool, ./ path form and npm scripts', () => {
  const s = JSON.parse(fs.readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8'));
  const deny = s.permissions.deny;
  const tools = fs.readdirSync(path.join(REPO, 'tools')).filter((f) => /^(upload|auth)[-.]/.test(f));
  assert.ok(tools.length >= 5, `found ${tools}`);
  for (const f of tools) {
    assert.ok(deny.includes(`Bash(node tools/${f}*)`), `missing deny for tools/${f}`);
    assert.ok(deny.includes(`Bash(node ./tools/${f}*)`), `missing deny for ./tools/${f}`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  for (const [name, cmd] of Object.entries(pkg.scripts)) {
    if (/tools\/(upload|auth)[-.]/.test(cmd)) assert.ok(deny.includes(`Bash(npm run ${name}*)`), `missing deny for npm run ${name}`);
  }
});

test('safeUrl only allows http(s)', () => {
  assert.equal(safeUrl('https://a.b/c'), 'https://a.b/c');
  assert.equal(safeUrl('http://a.b'), 'http://a.b');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl(' JavaScript:alert(1)'), null);
  assert.equal(safeUrl(undefined), null);
});

const base = () => ({
  script: { lang: 'ko', scenes: [{ id: 1, narration: 'a', on_screen_text: '', music: { role: 'showcase' }, visual: { type: 'score-highlight', description: '' }, claims: [], est_seconds: 3 }] },
  visuals: { palette: { bg: '#000', fg: '#fff', accent: '#f00' }, layout_variant: 'A', scenes: [{ id: 1, type: 'score-highlight', props: { highlight: [1, 2], timemap: 't.json' }, score_svg: 's.svg' }], component_requests: [] },
  narration: { lang: 'ko', engine: 'mock', scenes: [{ id: 1, file: 'n.wav', duration_sec: 1 }] },
  timemaps: { 't.json': { measures: [{ n: 1, id: 'm1', start_sec: 0, end_sec: 1.5 }, { n: 2, id: 'm2', start_sec: 1.5, end_sec: 3 }] } },
});

test('score highlight is static for real recordings (mode A)', () => {
  const b = base();
  const e = buildEditSpec({ ...b, music: { mode: 'A', segments: [{ scene_id: 1, source_ref: 'rec', file: '04_audio/scene-01.wav', start_sec: 0, end_sec: 3, role: 'showcase' }] } });
  assert.equal(e.scenes[0].props.static_highlight, true);
});

test('score highlight follows synth timing for mode B', () => {
  const b = base();
  const e = buildEditSpec({ ...b, music: { mode: 'B', segments: [{ scene_id: 1, source_ref: 's', file: '04_audio/music.wav', start_sec: 0, end_sec: 3, role: 'showcase' }] } });
  assert.notEqual(e.scenes[0].props.static_highlight, true);
  assert.equal(e.scenes[0].props.measures.length, 2);
});

test('visual designer prompt no longer allows copying the music-range timemap', () => {
  const t = fs.readFileSync(path.join(REPO, '.claude/agents/06-visual-designer.md'), 'utf8');
  assert.doesNotMatch(t, /복사해도 된다/);
});
