import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';
import { synthesizeSpeech } from '../tools/tts.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
let server, port, lastBody;
before(async () => {
  server = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      lastBody = b ? JSON.parse(b) : null;
      res.statusCode = 400; res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ message: 'text_lang: ko is not supported in version v1' }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); });

test('server error message is shown in the TTS error', async () => {
  const root = tempRoot();
  await assert.rejects(
    synthesizeSpeech('안녕', path.join(root, 'x.wav'), { engine: 'http', timeout_sec: 5, http: { url: `http://127.0.0.1:${port}/tts`, body: { text: '{text}' }, response: 'audio' } }),
    /400.*text_lang: ko is not supported/s,
  );
});

test('GPT-SoVITS example config sends Korean fields and the reference audio', async () => {
  const ex = JSON.parse(fs.readFileSync(path.join(REPO, 'config/tts.gpt-sovits.example.json'), 'utf8'));
  assert.equal(ex.engine, 'http');
  assert.equal(ex.http.response, 'audio');
  assert.equal(ex.http.body.text_lang, 'ko');
  assert.equal(ex.http.body.prompt_lang, 'ko');
  assert.ok('ref_audio_path' in ex.http.body);
  assert.ok('prompt_text' in ex.http.body);
  ex.http.url = `http://127.0.0.1:${port}/tts`;
  ex.timeout_sec = 5;
  await assert.rejects(synthesizeSpeech('안녕하세요', path.join(tempRoot(), 'y.wav'), ex));
  assert.equal(lastBody.text, '안녕하세요');
  assert.equal(lastBody.media_type, 'wav');
});

test('tts.mjs --test writes out/tts-test.wav with the configured engine', () => {
  const root = tempRoot();
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/tts.json'), JSON.stringify({ engine: 'mock' }));
  const r = spawnSync(process.execPath, [path.join(REPO, 'tools/tts.mjs'), '--test', '안녕하세요 테스트입니다'], { env: { ...process.env, SHORTS_ROOT: root }, encoding: 'utf8' });
  const j = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(j.ok, true, r.stdout + r.stderr);
  assert.equal(j.engine, 'mock');
  assert.ok(fs.existsSync(path.join(root, 'out/tts-test.wav')));
  assert.ok(j.duration_sec > 1);
});
