import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { tempRoot } from './helpers.mjs';

let st;
beforeEach(async () => {
  tempRoot();
  st = await import('../tools/status.mjs');
});

test('init creates 9 waiting stages and running state', () => {
  const s = st.initStatus('p1', { runId: 'r1', topic: '바흐' });
  assert.equal(Object.keys(s.stages).length, 9);
  for (const k of st.STAGES) assert.equal(s.stages[k].state, 'waiting');
  assert.equal(s.project_state, 'running');
  assert.equal(st.readStatus('p1').topic, '바흐');
});

test('working sets started_at, done sets ended_at', () => {
  st.initStatus('p1', { runId: 'r1', topic: 't' });
  let s = st.setStage('p1', 'script', 'working');
  assert.ok(s.stages.script.started_at);
  s = st.setStage('p1', 'script', 'done');
  assert.ok(s.stages.script.ended_at);
});

test('rejected twice increments rework_count to 2', () => {
  st.initStatus('p1', { runId: 'r1', topic: 't' });
  st.setStage('p1', 'script', 'rejected');
  const s = st.setStage('p1', 'script', 'rejected');
  assert.equal(s.stages.script.rework_count, 2);
});

test('unknown stage or state throws', () => {
  st.initStatus('p1', { runId: 'r1', topic: 't' });
  assert.throws(() => st.setStage('p1', 'foo', 'done'));
  assert.throws(() => st.setStage('p1', 'script', 'maybe'));
});

test('every set appends to log', () => {
  st.initStatus('p1', { runId: 'r1', topic: 't' });
  st.setStage('p1', 'topic', 'working', '시작');
  const s = st.setStage('p1', 'topic', 'done');
  assert.equal(s.log.length, 2);
  assert.equal(s.log[0].note, '시작');
});

test('project state can be set and invalid value throws', () => {
  st.initStatus('p1', { runId: 'r1', topic: 't' });
  assert.equal(st.setProjectState('p1', 'awaiting_approval').project_state, 'awaiting_approval');
  assert.throws(() => st.setProjectState('p1', 'party'));
});
