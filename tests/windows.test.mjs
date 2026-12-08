import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { synthesizeSpeech } from '../tools/tts.mjs';
import { generateImage } from '../tools/imagegen.mjs';
import { writeJsonAtomic, readJson } from '../tools/lib/paths.mjs';

const FAKE = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));

test('TTS command engine works when temp paths contain spaces', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'with space '));
  const wav = path.join(dir, 'src one.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1', wav]);
  const script = path.join(dir, 'fake tts.mjs');
  fs.writeFileSync(script, `import fs from 'node:fs'; fs.copyFileSync(${JSON.stringify(wav)}, process.argv[3]);`);
  const old = process.env.TMPDIR; const oldT = process.env.TEMP; const oldTT = process.env.TMP;
  process.env.TMPDIR = dir; process.env.TEMP = dir; process.env.TMP = dir;
  try {
    const r = await synthesizeSpeech('안녕', path.join(dir, 'out.wav'), { engine: 'command', timeout_sec: 20, command: { cmd: `node "${script}" {textfile} {outfile}` } });
    assert.ok(fs.existsSync(r.file));
  } finally {
    const restore = (k, v) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
    restore('TMPDIR', old); restore('TEMP', oldT); restore('TMP', oldTT);
  }
});

test('codex_bin may be a path with spaces and a prompt with quotes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex dir '));
  let bin;
  if (process.platform === 'win32') {
    bin = path.join(dir, 'codex.cmd');
    fs.writeFileSync(bin, `@node "${FAKE}" %*\r\n`);
  } else {
    bin = path.join(dir, 'codex');
    fs.writeFileSync(bin, `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
    fs.chmodSync(bin, 0o755);
  }
  const r = await generateImage('a "quoted" 50% violin & bow', path.join(dir, 'o.png'), { engine: 'codex', codex_bin: bin, timeout_sec: 30 });
  assert.ok(fs.existsSync(r.file));
});

test('writeJsonAtomic overwrites repeatedly while the file is being read', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atomic-'));
  const f = path.join(dir, 's.json');
  for (let i = 0; i < 50; i++) { writeJsonAtomic(f, { i }); assert.equal(readJson(f).i, i); }
});
