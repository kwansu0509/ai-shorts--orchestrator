// 음원 라이브러리: 자동 수집 → 검토 대기 → 사람이 [사용]/[제외] → [사용]만 영상에
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));

function fakeCommons(titleSuffix = '') {
  const ogg = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ogg-')), 'a.ogg');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-c:a', 'libvorbis', ogg]);
  const audio = fs.readFileSync(ogg);
  const queries = [];
  const fetch = async (url) => {
    if (url.startsWith('https://commons')) {
      const q = new URL(url).searchParams.get('gsrsearch');
      queries.push(q);
      const name = `File:${q.replace(/\W+/g, '_')}${titleSuffix}.ogg`;
      return { ok: true, json: async () => ({ query: { pages: { 1: { title: name, imageinfo: [{ url: `https://upload.wikimedia.org/x/${encodeURIComponent(name.slice(5))}`, descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(name)}`, mime: 'application/ogg', extmetadata: { LicenseShortName: { value: 'Public domain' }, Artist: { value: 'Orchestra' } } }] } } } }) };
    }
    return { ok: true, arrayBuffer: async () => audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.length) };
  };
  return { fetch, queries };
}

test('auto-collected recordings start as pending review', async () => {
  tempRoot();
  const { collect } = await import('../tools/collect-commons.mjs');
  const { findRecordings } = await import('../tools/library.mjs');
  const { fetch } = fakeCommons();
  await collect({ composer: 'Ludwig van Beethoven', title: 'Für Elise', query: 'Beethoven Für Elise', fetch });
  const r = findRecordings({ composer: 'beethoven' });
  assert.equal(r.length, 1);
  assert.equal(r[0].review, 'pending');
});

test('setReview approves/rejects and find can filter approved only', async () => {
  tempRoot();
  const { collect } = await import('../tools/collect-commons.mjs');
  const { findRecordings, setReview } = await import('../tools/library.mjs');
  const { fetch } = fakeCommons();
  await collect({ composer: 'Ludwig van Beethoven', title: 'Für Elise', query: 'Beethoven Für Elise', fetch });
  const id = findRecordings({})[0].id;
  assert.equal(findRecordings({ approved: true }).length, 0);
  setReview(id, 'approved');
  assert.equal(findRecordings({ approved: true }).length, 1);
  setReview(id, 'rejected');
  assert.equal(findRecordings({ approved: true }).length, 0);
  assert.throws(() => setReview(id, 'maybe'));
  assert.throws(() => setReview('nope', 'approved'), /없는 녹음/);
});

test('user-added recordings without a review field count as approved', async () => {
  const root = tempRoot();
  const { findRecordings } = await import('../tools/library.mjs');
  fs.mkdirSync(path.join(root, 'assets/recordings'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets/recordings/catalog.json'), JSON.stringify([{ id: 'mine', composer: 'Mozart', title: 'Lacrimosa', performer: 'x', source: 'user', page_url: '', license: 'Public domain', credit_text: 'x', vocal: true, file: 'assets/recordings/m.wav', duration_sec: 10, auto_collected: false }]));
  assert.equal(findRecordings({ approved: true }).length, 1);
});

test('library-fill collects every wishlist piece with its English search query', async () => {
  tempRoot();
  const { fillLibrary, loadWishlist } = await import('../tools/library-fill.mjs');
  const wish = loadWishlist();
  assert.ok(wish.length >= 6);
  for (const w of wish) { assert.ok(w.composer && w.title && w.query && w.ko); }
  const { fetch, queries } = fakeCommons();
  const r = await fillLibrary({ items: wish.slice(0, 2), fetch, minSec: 0 });
  assert.equal(r.pieces.length, 2);
  assert.equal(queries.length, 2);
  assert.ok(r.pieces.every((p) => p.accepted >= 1));
});

test('library-fill picks wishlist entries by Korean name', async () => {
  tempRoot();
  const { fillLibrary } = await import('../tools/library-fill.mjs');
  const { fetch, queries } = fakeCommons();
  const r = await fillLibrary({ names: '엘리제, 캐논', fetch });
  assert.equal(r.pieces.length, 2);
  assert.ok(queries.some((q) => /Elise/.test(q)));
  assert.ok(queries.some((q) => /Canon/.test(q)));
});

test('music using a recording that is not approved fails validation', async () => {
  const root = tempRoot();
  const { validateArtifact } = await import('../tools/validate.mjs');
  fs.mkdirSync(path.join(root, 'assets/recordings'), { recursive: true });
  const entry = (review) => ({ id: 'r1', composer: 'Haydn', title: 'Surprise', performer: 'x', source: 'commons', page_url: 'u', license: 'Public domain', credit_text: 'c', vocal: false, file: 'f.ogg', duration_sec: 100, auto_collected: true, review });
  const music = { mode: 'A', segments: [{ scene_id: 1, source_ref: 'r1', file: '04_audio/a.wav', start_sec: 0, end_sec: 3, role: 'showcase' }], credits: ['c'], content_id_risk: 'x', auto_collected: true };
  fs.writeFileSync(path.join(root, 'assets/recordings/catalog.json'), JSON.stringify([entry('pending')]));
  const bad = validateArtifact('music', music);
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => /검토/.test(e)));
  fs.writeFileSync(path.join(root, 'assets/recordings/catalog.json'), JSON.stringify([entry('approved')]));
  assert.equal(validateArtifact('music', music).ok, true);
});

test('library-fill skips excerpts shorter than a minute unless the piece says otherwise (min_sec)', async () => {
  tempRoot();
  const { fillLibrary } = await import('../tools/library-fill.mjs');
  const item = { ko: '시험 곡', composer: 'Ludwig van Beethoven', title: 'Für Elise', query: 'Beethoven Für Elise', vocal: false };
  const a = await fillLibrary({ items: [item], fetch: fakeCommons().fetch }); // 가짜 녹음은 몇 초짜리
  assert.equal(a.pieces[0].accepted, 0);
  assert.ok(a.pieces[0].too_short >= 1);
  assert.match(a.pieces[0].reasons.join(' '), /너무 짧/);
  const b = await fillLibrary({ items: [{ ...item, min_sec: 1 }], fetch: fakeCommons().fetch });
  assert.ok(b.pieces[0].accepted >= 1);
});
