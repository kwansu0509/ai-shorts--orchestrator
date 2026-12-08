import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { cutAudio, probeDuration } from '../tools/audio-cut.mjs';

let dir, src;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cut-'));
  src = path.join(dir, 'sine.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=5', src]);
});

test('probeDuration reads 5 s', () => {
  assert.ok(Math.abs(probeDuration(src) - 5) < 0.05);
});

test('cut 1→3 gives 2 s wav', () => {
  const r = cutAudio(src, path.join(dir, 'out.wav'), { start: 1, end: 3 });
  assert.ok(Math.abs(r.duration_sec - 2) < 0.05, String(r.duration_sec));
  assert.ok(fs.existsSync(r.out));
});

test('end beyond recording length fails clearly', () => {
  assert.throws(() => cutAudio(src, path.join(dir, 'bad.wav'), { start: 1, end: 8 }), /녹음 길이/);
});

test('start >= end fails', () => {
  assert.throws(() => cutAudio(src, path.join(dir, 'bad2.wav'), { start: 3, end: 3 }), /start/);
});
