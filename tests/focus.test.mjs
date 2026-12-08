// 주제 하나로 모으기(thesis·single_focus)와 대시보드 [폐기]
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';
import { validateArtifact } from '../tools/validate.mjs';

const fx = (f) => JSON.parse(fs.readFileSync(fileURLToPath(new URL(`./fixtures/sample-project/${f}`, import.meta.url)), 'utf8'));

test('brief needs a one-sentence thesis: one question and its answer', () => {
  const b = fx('01_brief.json');
  assert.deepEqual(validateArtifact('brief', b).errors, []);
  const { thesis, ...noThesis } = b;
  assert.equal(validateArtifact('brief', noThesis).ok, false);
  assert.equal(validateArtifact('brief', { ...b, thesis: { question: '누구?', answer: '' } }).ok, false);
});

test('a passing review must have checked single_focus', () => {
  const r = fx('08_review.json');
  assert.deepEqual(validateArtifact('review', r).errors, []);
  const { single_focus, ...rest } = r.checks;
  const missing = validateArtifact('review', { ...r, checks: rest });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.includes('single_focus')));
  assert.equal(validateArtifact('review', { ...r, verdict: 'reject', return_to: 'script', checks: { ...r.checks, single_focus: false } }).ok, true);
});

function project(root, id, state) {
  const dir = path.join(root, 'projects', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ project_id: id, topic: 't', project_state: state, stages: {}, log: [] }));
  fs.writeFileSync(path.join(dir, '01_brief.json'), JSON.stringify(fx('01_brief.json')));
}

test('discarding removes the video from channel history so it does not count for originality', async () => {
  const root = tempRoot();
  project(root, 'p1', 'awaiting_approval');
  project(root, 'p2', 'awaiting_approval');
  const { addVideo, readHistory } = await import('../tools/history.mjs');
  const { discardProject } = await import('../tools/status.mjs');
  addVideo('p1'); addVideo('p2');
  const s = discardProject('p1', '주제가 뒤죽박죽');
  assert.equal(s.project_state, 'discarded');
  assert.match(s.log.at(-1).note, /뒤죽박죽/);
  assert.deepEqual(readHistory().videos.map((v) => v.project_id), ['p2']);
  assert.equal(readHistory().discarded.length, 0, '곡 자체를 금지 목록에 넣지 않는다(다른 각도로 다시 만들 수 있게)');
});

test('running, uploading and uploaded projects cannot be discarded', async () => {
  const root = tempRoot();
  const { discardProject } = await import('../tools/status.mjs');
  for (const st of ['running', 'uploading', 'uploaded']) {
    project(root, `x-${st}`, st);
    assert.throws(() => discardProject(`x-${st}`, 'r'), /폐기할 수 없는 상태/);
  }
  project(root, 'x-failed', 'upload_failed');
  assert.equal(discardProject('x-failed', '').project_state, 'discarded');
});
