import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { synthesizeSpeech } from '../tools/tts.mjs';

let dir, wav, server, port;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));
  wav = path.join(dir, 'one.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=300:d=1', wav]);
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/audio') { res.setHeader('Content-Type', 'audio/wav'); res.end(fs.readFileSync(wav)); }
      else if (req.url === '/b64') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ audio: fs.readFileSync(wav).toString('base64') })); }
      else if (req.url === '/path') { res.end(JSON.stringify({ path: wav })); }
      else if (req.url === '/echo') { res.end(JSON.stringify({ got: JSON.parse(body) })); }
      else if (req.url === '/hang') { /* never respond */ }
      else { res.statusCode = 500; res.end('boom'); }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); });

const httpCfg = (p, response = 'audio', extra = {}) => ({ engine: 'http', timeout_sec: 5, voices: { ko: 'v1' }, http: { url: `http://127.0.0.1:${port}${p}`, body: { text: '{text}', voice: '{voice}' }, response, json_field: 'audio' }, ...extra });

test('mock: 10 chars → 1.8 s silent wav', async () => {
  const r = await synthesizeSpeech('가나다라마바사아자차', path.join(dir, 'm.wav'), { engine: 'mock' });
  assert.ok(Math.abs(r.duration_sec - 1.8) < 0.02, String(r.duration_sec));
});

test('mock: minimum 1 s', async () => {
  const r = await synthesizeSpeech('네', path.join(dir, 'm2.wav'), { engine: 'mock' });
  assert.ok(Math.abs(r.duration_sec - 1.0) < 0.02);
});

test('http audio response', async () => {
  const r = await synthesizeSpeech('안녕', path.join(dir, 'h1.wav'), httpCfg('/audio'));
  assert.ok(Math.abs(r.duration_sec - 1) < 0.05);
});

test('http json-base64 response', async () => {
  const r = await synthesizeSpeech('안녕', path.join(dir, 'h2.wav'), httpCfg('/b64', 'json-base64'));
  assert.ok(Math.abs(r.duration_sec - 1) < 0.05);
});

test('http json-path response', async () => {
  const cfg = httpCfg('/path', 'json-path');
  cfg.http.json_field = 'path';
  const r = await synthesizeSpeech('안녕', path.join(dir, 'h3.wav'), cfg);
  assert.ok(Math.abs(r.duration_sec - 1) < 0.05);
});

test('command engine substitutes textfile/outfile', async () => {
  const script = path.join(dir, 'fake-tts.mjs');
  fs.writeFileSync(script, `import fs from 'node:fs'; const a=process.argv; const t=fs.readFileSync(a[2],'utf8'); if(!t.includes('안녕')) process.exit(3); fs.copyFileSync(${JSON.stringify(wav)}, a[3]);`);
  const r = await synthesizeSpeech('안녕', path.join(dir, 'c.wav'), { engine: 'command', timeout_sec: 10, command: { cmd: `node ${script} {textfile} {outfile}` } });
  assert.ok(fs.existsSync(r.file));
});

test('hanging server times out', async () => {
  const t0 = Date.now();
  await assert.rejects(synthesizeSpeech('안녕', path.join(dir, 't.wav'), httpCfg('/hang', 'audio', { timeout_sec: 1 })), /시간 초과/);
  assert.ok(Date.now() - t0 < 3000);
});

test('HTTP 500 is an error', async () => {
  await assert.rejects(synthesizeSpeech('안녕', path.join(dir, 'e.wav'), httpCfg('/err')), /500/);
});
