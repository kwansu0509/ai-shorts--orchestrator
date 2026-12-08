// start-qwen3.bat: 윈도우에서만 실제로 실행해 본다(가짜 모델, 임시 voice 폴더)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const BAT = path.join(REPO, 'start-qwen3.bat');
const isWin = process.platform === 'win32';
const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

test('start-qwen3.bat exists with CRLF line endings and uses voice/ref.txt', () => {
  const raw = fs.readFileSync(BAT);
  const text = raw.toString('utf8');
  assert.match(text, /--ref-text-file/);
  assert.match(text, /ref\.txt/);
  for (const ext of ['ref.wav', 'ref.m4a', 'ref.mp3', 'ref.wav.m4a']) assert.ok(text.includes(ext), ext);
  assert.match(text, /qwen3-tts\\python\.exe/);
  const lf = (text.match(/\n/g) || []).length;
  const crlf = (text.match(/\r\n/g) || []).length;
  // 저장소에서는 LF로 받을 수도 있으나 .gitattributes가 윈도우 체크아웃에서 CRLF로 바꾼다
  assert.ok(lf > 5 && (crlf === 0 || crlf === lf));
  assert.match(fs.readFileSync(path.join(REPO, '.gitattributes'), 'utf8'), /\*\.bat text eol=crlf/);
});

test('start-qwen3.bat starts the server on Windows (fake model)', { skip: !isWin, timeout: 60000 }, async () => {
  const voice = fs.mkdtempSync(path.join(tempRoot(), 'voice-'));
  // 윈도우가 확장자를 숨겨 생기는 이름(ref.wav.m4a), 실제 형식은 m4a
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=2', '-c:a', 'aac', '-f', 'mp4', path.join(voice, 'ref.wav.m4a')]);
  fs.writeFileSync(path.join(voice, 'ref.txt'), '참조 문장입니다.');
  const port = await freePort();
  const py = ['python', 'python3'].find((p) => spawnSync(p, ['--version']).status === 0);
  const env = { ...process.env, PY: py, VOICE_DIR: voice, QWEN3_ARGS: `--fake --port ${port}`, QWEN3_NOPAUSE: '1' };
  const p = spawn('cmd.exe', ['/d', '/c', BAT], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', (d) => (log += d)); p.stderr.on('data', (d) => (log += d));
  try {
    let h;
    for (let i = 0; i < 300 && !h; i++) { try { h = await (await fetch(`http://127.0.0.1:${port}/health`)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.ok(h, `server did not start:\n${log.slice(-1500)}`);
    assert.equal(h.ref_text, '참조 문장입니다.');
    assert.match(h.ref_audio, /ref\.wav\.m4a$/);
  } finally { spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F']); }
});
