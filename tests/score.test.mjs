import { fileURLToPath } from 'node:url';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderScore } from '../tools/score-render.mjs';
import { synthesize } from '../tools/synth.mjs';

const XML = fileURLToPath(new URL('../assets/scores/samples/bach-minuet-g.musicxml', import.meta.url));
let dir, r;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'score-'));
  r = await renderScore(XML, { measures: '1-4', outDir: dir });
});

test('renders 4 measures with increasing start times from 0', () => {
  assert.equal(r.measures.length, 4);
  assert.equal(r.measures[0].start_sec, 0);
  for (let i = 1; i < 4; i++) assert.ok(r.measures[i].start_sec > r.measures[i - 1].start_sec);
  assert.match(fs.readFileSync(r.svg, 'utf8'), /<svg/);
  assert.ok(fs.existsSync(r.midi));
  assert.ok(fs.existsSync(r.timemap));
});

test('3/4 at quarter=120 puts measure 2 at 1.5 s', () => {
  assert.ok(Math.abs(r.measures[1].start_sec - 1.5) < 0.05, String(r.measures[1].start_sec));
  assert.ok(Math.abs(r.measures[3].end_sec - 6) < 0.05, String(r.measures[3].end_sec));
});

test('builtin synth renders non-silent wav of matching length', async () => {
  const s = await synthesize(r.midi, path.join(dir, 'out.wav'));
  assert.equal(s.engine, 'builtin');
  assert.ok(Math.abs(s.duration_sec - r.measures[3].end_sec) < 0.3, String(s.duration_sec));
  assert.ok(s.peak > 0.1);
});
