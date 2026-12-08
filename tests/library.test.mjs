import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { tempRoot } from './helpers.mjs';
import { addRecording, findRecordings, findScores, addScore } from '../tools/library.mjs';

const entry = (over = {}) => ({
  id: 'r1', composer: 'Wolfgang Amadeus Mozart', title: 'Requiem – Lacrimosa', performer: 'Choir', source: 'commons',
  page_url: 'https://commons.wikimedia.org/wiki/File:A.ogg', license: 'Public domain', license_url: '', credit_text: 'x',
  vocal: true, file: 'assets/recordings/auto/A.ogg', duration_sec: 180, auto_collected: true, ...over,
});

beforeEach(() => tempRoot());

test('addRecording dedupes by page_url', () => {
  addRecording(entry());
  addRecording(entry({ id: 'r2' }));
  assert.equal(findRecordings({}).length, 1);
});

test('findRecordings matches case- and space-insensitive substrings', () => {
  addRecording(entry());
  assert.equal(findRecordings({ composer: 'mozart', title: 'lacrimosa' }).length, 1);
  assert.equal(findRecordings({ composer: 'amadeus mozart', title: 'LACRIMOSA' }).length, 1);
  assert.equal(findRecordings({ composer: 'bach' }).length, 0);
});

test('addRecording rejects entries missing license', () => {
  const e = entry();
  delete e.license;
  assert.throws(() => addRecording(e), /license/);
});

test('scores catalog find', () => {
  addScore({ id: 's1', composer: 'Christian Petzold', title: 'Minuet in G major', file: 'assets/scores/x.musicxml', source_url: '', license: 'Public domain', vocal: false });
  assert.equal(findScores({ title: 'minuet in g' }).length, 1);
});
