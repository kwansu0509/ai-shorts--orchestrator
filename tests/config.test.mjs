// 개인 설정(config/*.local.json)은 깃이 건드리지 않고, 실제 제작에서 mock이면 멈춘다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));

test('config/<name>.local.json wins over the tracked config/<name>.json', async () => {
  const root = tempRoot();
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/tts.json'), JSON.stringify({ engine: 'mock' }));
  const { loadConfig } = await import('../tools/lib/paths.mjs');
  assert.equal(loadConfig('tts').engine, 'mock');
  fs.writeFileSync(path.join(root, 'config/tts.local.json'), JSON.stringify({ engine: 'http' }));
  assert.equal(loadConfig('tts').engine, 'http');
});

test('personal config files are git-ignored and examples exist for Qwen3 and Codex', () => {
  const gi = fs.readFileSync(path.join(REPO, '.gitignore'), 'utf8');
  assert.match(gi, /^config\/\*\.local\.json$/m);
  const codex = JSON.parse(fs.readFileSync(path.join(REPO, 'config/imagegen.codex.example.json'), 'utf8'));
  assert.equal(codex.engine, 'codex');
  for (const f of ['tools/tts.mjs', 'tools/imagegen.mjs', 'tools/character-candidates.mjs', 'tools/character-poses.mjs', 'tools/upload.mjs', 'tools/upload-youtube.mjs', 'tools/upload-instagram.mjs']) {
    assert.doesNotMatch(fs.readFileSync(path.join(REPO, f), 'utf8'), /config\/(tts|imagegen|upload)\.json'\)\)/, `${f} reads the tracked config directly`);
  }
});

test('real production stops when TTS is mock (silent voice), unless explicitly allowed', async () => {
  const root = tempRoot();
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/tts.json'), JSON.stringify({ engine: 'mock', voices: { ko: '' } }));
  const dir = path.join(root, 'projects', 'm1');
  fs.cpSync(path.join(REPO, 'tests/fixtures/sample-project'), dir, { recursive: true });
  const { narrateProject } = await import('../tools/tts.mjs');
  const saved = process.env.SHORTS_ALLOW_MOCK;
  delete process.env.SHORTS_ALLOW_MOCK;
  try {
    await assert.rejects(narrateProject('m1'), /mock.*tts\.local\.json/s);
  } finally { if (saved !== undefined) process.env.SHORTS_ALLOW_MOCK = saved; }
});

test('real production stops when images are mock (gray), unless explicitly allowed', async () => {
  const root = tempRoot();
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/imagegen.json'), JSON.stringify({ engine: 'mock' }));
  const dir = path.join(root, 'projects', 'm2');
  fs.cpSync(path.join(REPO, 'tests/fixtures/sample-project'), dir, { recursive: true });
  const { generateProjectImages } = await import('../tools/imagegen.mjs');
  const saved = process.env.SHORTS_ALLOW_MOCK;
  delete process.env.SHORTS_ALLOW_MOCK;
  try {
    await assert.rejects(generateProjectImages('m2'), /mock.*imagegen\.local\.json/s);
  } finally { if (saved !== undefined) process.env.SHORTS_ALLOW_MOCK = saved; }
});

test('instagram auth writes the personal upload config, not the tracked one', () => {
  const src = fs.readFileSync(path.join(REPO, 'tools/auth-instagram.mjs'), 'utf8');
  assert.match(src, /writeLocalConfig\('upload'/);
});
