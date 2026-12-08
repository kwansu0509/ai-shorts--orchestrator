// Qwen3-TTS 연결 서버를 가짜 모델(--fake)로 띄워 회사 TTS 도구와 실제로 주고받는지 확인
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';
import { synthesizeSpeech } from '../tools/tts.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SERVER = path.join(REPO, 'tts-servers/qwen3/server.py');
const PY = ['python3', 'python'].find((p) => spawnSync(p, ['--version']).status === 0);
let proc, port;

const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

before(async () => {
  if (!PY) return;
  port = await freePort();
  const refDir = fs.mkdtempSync(path.join(tempRoot(), 'qref-'));
  const refWav = path.join(refDir, 'ref.wav');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=2', refWav]);
  proc = spawn(PY, [SERVER, '--fake', '--port', String(port), '--ref-audio', refWav, '--ref-text', '참조 문장'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'cp1252' } });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/health`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`qwen3 server did not start (python: ${PY}):\n${log.slice(-1500)}`);
});
after(() => proc?.kill());

test('health reports model and reference', { skip: !PY }, async () => {
  const h = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  assert.equal(h.ok, true);
  assert.equal(h.fake, true);
  assert.equal(h.ref_text, '참조 문장');
});

test('company TTS tool gets a wav from the Qwen3 server (example config)', { skip: !PY }, async () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, 'config/tts.qwen3.example.json'), 'utf8'));
  cfg.http.url = `http://127.0.0.1:${port}/tts`;
  const root = tempRoot();
  const r = await synthesizeSpeech('안녕하세요 바흐입니다', path.join(root, 'q.wav'), cfg);
  assert.ok(r.duration_sec > 0.5, String(r.duration_sec));
});

test('empty text returns a JSON error that the tool shows', { skip: !PY }, async () => {
  const res = await fetch(`http://127.0.0.1:${port}/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '' }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).message, /text/);
});

test('missing reference audio fails fast with a clear Korean message', { skip: !PY }, () => {
  const r = spawnSync(PY, [SERVER, '--fake', '--port', '1', '--ref-audio', 'no/such/ref.wav', '--ref-text', 'x'], { encoding: 'utf8', timeout: 15000, env: { ...process.env, PYTHONIOENCODING: 'cp1252' } });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /참조 음성 파일을 찾을 수 없습니다/);
});

test('non-wav reference (m4a renamed to .wav) is converted with ffmpeg', { skip: !PY }, async () => {
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'ref-'));
  const fake = path.join(dir, 'ref.wav');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=2', '-c:a', 'aac', '-f', 'mp4', fake]);
  const p2 = await freePort();
  const pr = spawn(PY, [SERVER, '--fake', '--port', String(p2), '--ref-audio', fake, '--ref-text', 'x'], { stdio: 'ignore', env: { ...process.env, PYTHONIOENCODING: 'cp1252' } });
  try {
    let h;
    for (let i = 0; i < 200 && !h; i++) { try { h = await (await fetch(`http://127.0.0.1:${p2}/health`)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.ok(h, 'server should start');
    assert.notEqual(h.ref_audio_used, fake);
    assert.match(h.ref_audio_used, /\.wav$/);
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', h.ref_audio_used], { encoding: 'utf8' });
    assert.match(probe.stdout, /pcm_s16le/);
  } finally { pr.kill(); }
});

test('opening / or /tts in a browser shows a usage hint instead of 404', { skip: !PY }, async () => {
  for (const p of ['/', '/tts']) {
    const r = await fetch(`http://127.0.0.1:${port}${p}`);
    const t = await r.text();
    assert.equal(r.status, 200, p);
    assert.match(t, /POST/);
    assert.match(t, /health/);
  }
});

test('language is matched case-insensitively (Auto, Korean, korean)', { skip: !PY }, async () => {
  for (const language of ['Auto', 'Korean', 'korean', 'KOREAN']) {
    const r = await fetch(`http://127.0.0.1:${port}/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '안녕', language }) });
    const body = Buffer.from(await r.arrayBuffer()); // 응답을 끝까지 읽는다(안 읽으면 윈도우에서 연결 처리 중 오류)
    assert.equal(r.status, 200, `${language}: ${r.status} ${r.status !== 200 ? body.toString() : ''}`);
  }
  const bad = await fetch(`http://127.0.0.1:${port}/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '안녕', language: 'klingon' }) });
  await bad.arrayBuffer();
  assert.equal(bad.status, 400);
});

test('example config asks for Korean', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, 'config/tts.qwen3.example.json'), 'utf8'));
  assert.equal(cfg.http.body.language, 'korean');
});

test('--ref-text-file reads the reference sentence from a UTF-8 file (BOM ok)', { skip: !PY }, async () => {
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'rtf-'));
  const wav = path.join(dir, 'ref.wav');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=2', wav]);
  const txt = path.join(dir, 'ref.txt');
  fs.writeFileSync(txt, '﻿오늘은 바흐의 미뉴에트를 들어 보겠습니다.\r\n');
  const p2 = await freePort();
  const pr = spawn(PY, [SERVER, '--fake', '--port', String(p2), '--ref-audio', wav, '--ref-text-file', txt], { stdio: 'ignore', env: { ...process.env, PYTHONIOENCODING: 'cp1252' } });
  try {
    let h;
    for (let i = 0; i < 200 && !h; i++) { try { h = await (await fetch(`http://127.0.0.1:${p2}/health`)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.equal(h.ref_text, '오늘은 바흐의 미뉴에트를 들어 보겠습니다.');
  } finally { pr.kill(); }
});

test('empty --ref-text-file fails with a clear message', { skip: !PY }, () => {
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'rtf2-'));
  const wav = path.join(dir, 'ref.wav');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=2', wav]);
  const txt = path.join(dir, 'ref.txt');
  fs.writeFileSync(txt, '   \n');
  const r = spawnSync(PY, [SERVER, '--fake', '--port', '1', '--ref-audio', wav, '--ref-text-file', txt], { encoding: 'utf8', timeout: 15000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /ref\.txt.*비어/s);
});
