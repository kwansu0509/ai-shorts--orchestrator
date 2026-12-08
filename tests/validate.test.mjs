import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateArtifact, VISUAL_TYPES } from '../tools/validate.mjs';

const fx = (f) => JSON.parse(fs.readFileSync(new URL(`./fixtures/sample-project/${f}`, import.meta.url)));
const clone = (o) => structuredClone(o);

test('visual types list has 10 entries including the first-scene hook', () => {
  assert.equal(VISUAL_TYPES.length, 10);
  assert.ok(VISUAL_TYPES.includes('hook'));
});

test('all fixture artifacts validate', () => {
  const brief = fx('01_brief.json');
  const pairs = [['brief', '01_brief.json'], ['script', '02_script.json'], ['factcheck', '03_factcheck.json'],
    ['script_final', '03_script_final.json'], ['music', '04_music.json'], ['visuals', '06_visuals.json'],
    ['review', '08_review.json'], ['metadata', '09_metadata.json']];
  for (const [name, f] of pairs) {
    const r = validateArtifact(name, fx(f), { brief });
    assert.deepEqual(r.errors, [], `${name}: ${r.errors.join('; ')}`);
    assert.equal(r.ok, true);
  }
});

test('unknown visual type is reported by name', () => {
  const s = clone(fx('02_script.json'));
  s.scenes[0].visual.type = 'explosion';
  const r = validateArtifact('script', s);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('explosion')));
});

test('vocal piece with audio mode B is rejected in brief and script', () => {
  const b = clone(fx('01_brief.json'));
  b.piece.vocal = true;
  assert.ok(validateArtifact('brief', b).errors.some((e) => e.includes('성악곡')));
  const s = clone(fx('02_script.json'));
  s.piece.vocal = true;
  assert.ok(validateArtifact('script', s).errors.some((e) => e.includes('성악곡')));
});

test('music mode B rejected when brief says vocal', () => {
  const brief = clone(fx('01_brief.json'));
  brief.piece.vocal = true;
  brief.audio_mode = 'A';
  const r = validateArtifact('music', fx('04_music.json'), { brief });
  assert.ok(r.errors.some((e) => e.includes('성악곡')));
});

test('brief needs exactly 3 hooks', () => {
  const b = clone(fx('01_brief.json'));
  b.hooks = b.hooks.slice(0, 2);
  assert.equal(validateArtifact('brief', b).ok, false);
});

test('review reject without return_to is invalid', () => {
  const r = clone(fx('08_review.json'));
  r.verdict = 'reject';
  assert.equal(validateArtifact('review', r).ok, false);
  r.return_to = 'script';
  assert.equal(validateArtifact('review', r).ok, true);
});

test('unknown artifact name throws', () => {
  assert.throws(() => validateArtifact('nope', {}));
});
