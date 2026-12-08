import { fileURLToPath } from 'node:url';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempRoot } from './helpers.mjs';
import { createRun, nextTopic, markTopic, readRun } from '../tools/queue.mjs';
import { addVideo, markUploaded, addDiscarded, isDiscarded, readHistory, recentLayouts } from '../tools/history.mjs';

let root;
beforeEach(() => { root = tempRoot(); });

test('createRun splits on comma and newline, drops empties', () => {
  const r = createRun('모차르트, 푸치니 토스카,\n베토벤 운명, ');
  assert.deepEqual(r.topics.map((t) => t.topic), ['모차르트', '푸치니 토스카', '베토벤 운명']);
  assert.match(r.run_id, /^\d{8}-\d{4}/);
  assert.equal(r.topics[0].state, 'pending');
});

test('nextTopic skips done/skipped/failed and returns null at the end', () => {
  const r = createRun('a, b, c');
  markTopic(r.run_id, 0, 'done', { projectId: 'p0' });
  markTopic(r.run_id, 1, 'skipped', { note: '녹음 없음' });
  assert.equal(nextTopic(r.run_id).topic, 'c');
  markTopic(r.run_id, 2, 'failed');
  assert.equal(nextTopic(r.run_id), null);
  assert.equal(readRun(r.run_id).topics[1].note, '녹음 없음');
});

test('invalid topic state throws', () => {
  const r = createRun('a');
  assert.throws(() => markTopic(r.run_id, 0, 'maybe'));
});

test('discarded pieces are remembered case-insensitively', () => {
  addDiscarded({ composer: 'Puccini', title: 'E lucevan le stelle', reason: '녹음 없음' });
  assert.equal(isDiscarded({ composer: 'puccini', title: 'e lucevan le stelle' }), true);
  assert.equal(isDiscarded({ composer: 'puccini', title: 'nessun dorma' }), false);
});

test('addVideo reads brief/metadata/visuals and markUploaded flips the flag', () => {
  const dir = path.join(root, 'projects', 'v1');
  fs.cpSync(fileURLToPath(new URL('./fixtures/sample-project', import.meta.url)), dir, { recursive: true });
  addVideo('v1');
  addVideo('v1');
  let h = readHistory();
  assert.equal(h.videos.length, 1);
  assert.equal(h.videos[0].uploaded, false);
  assert.equal(h.videos[0].layout_variant, 'A');
  assert.equal(h.videos[0].hook, '이 곡, 바흐가 안 썼습니다');
  markUploaded('v1', 'https://youtube.com/shorts/x');
  h = readHistory();
  assert.equal(h.videos[0].uploaded, true);
  assert.deepEqual(recentLayouts(3), ['A']);
});
