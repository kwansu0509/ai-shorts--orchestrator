import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { generateImage } from '../tools/imagegen.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'img-'));
const FAKE = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));
const size = (f) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim();

test('mock makes a 1080x1920 png', async () => {
  const r = await generateImage('harpsichord', path.join(dir, 'm.png'), { engine: 'mock' });
  assert.equal(r.engine, 'mock');
  assert.equal(size(r.file), '1080,1920');
});

test('codex engine copies the produced png', async () => {
  const r = await generateImage('harpsichord', path.join(dir, 'c.png'), { engine: 'codex', codex_bin: process.execPath, codex_args_prefix: [FAKE], timeout_sec: 30 });
  assert.equal(r.engine, 'codex');
  assert.equal(size(r.file), '1080,1920');
});

test('codex producing nothing is an error', async () => {
  process.env.FAKE_CODEX_MODE = 'nothing';
  try {
    await assert.rejects(generateImage('x', path.join(dir, 'n.png'), { engine: 'codex', codex_bin: process.execPath, codex_args_prefix: [FAKE], timeout_sec: 30 }), /이미지가 생성되지 않음/);
  } finally { delete process.env.FAKE_CODEX_MODE; }
});

test('codex image saved under CODEX_HOME/generated_images is picked up', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexhome-'));
  // 오래된 이미지가 있어도 새로 만든 것만 집어야 한다
  fs.mkdirSync(path.join(home, 'generated_images', 'old'), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64', '-frames:v', '1', path.join(home, 'generated_images', 'old', 'x.png')]);
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(home, 'generated_images', 'old', 'x.png'), past, past);
  process.env.CODEX_HOME = home;
  try {
    const FAKE_HOME = fileURLToPath(new URL('./fixtures/fake-codex-home.mjs', import.meta.url));
    const r = await generateImage('violin', path.join(dir, 'h.png'), { engine: 'codex', codex_bin: process.execPath, codex_args_prefix: [FAKE_HOME], timeout_sec: 30 });
    assert.equal(size(r.file), '1080,1920');
  } finally { delete process.env.CODEX_HOME; }
});
