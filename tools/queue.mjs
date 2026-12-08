// 주제 큐: /shorts 한 번에 들어온 주제들을 순서대로 처리한다
import fs from 'node:fs';
import path from 'node:path';
import { root, readJson, writeJsonAtomic, cliMain } from './lib/paths.mjs';

export const TOPIC_STATES = ['pending', 'in_progress', 'done', 'skipped', 'failed'];
// 큐 ID는 newRunId() 형식(YYYYMMDD-HHMM, 겹치면 -2, -3 …)만 허용하고, queue/ 바로 아래인지 다시 확인한다
const file = (runId) => {
  if (typeof runId !== 'string' || !/^\d{8}-\d{4}(-\d+)?$/.test(runId)) throw new Error(`잘못된 큐 ID: ${runId}`);
  const base = path.resolve(root(), 'queue');
  const f = path.resolve(base, `${runId}.json`);
  if (!f.startsWith(base + path.sep)) throw new Error(`잘못된 큐 ID: ${runId}`);
  return f;
};
const pad = (n) => String(n).padStart(2, '0');

function newRunId() {
  const d = new Date();
  const base = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  let id = base;
  for (let i = 2; fs.existsSync(file(id)); i++) id = `${base}-${i}`;
  return id;
}

export function createRun(topicsString) {
  const topics = String(topicsString).split(/[,\n]/).map((t) => t.trim()).filter(Boolean)
    .map((topic, index) => ({ index, topic, state: 'pending', project_id: null, note: '' }));
  if (!topics.length) throw new Error('주제가 비어 있습니다');
  const run = { run_id: newRunId(), created_at: new Date().toISOString(), topics };
  writeJsonAtomic(file(run.run_id), run);
  return run;
}

export function readRun(runId) {
  if (!fs.existsSync(file(runId))) throw new Error(`큐 없음: ${runId}`);
  return readJson(file(runId));
}

export function nextTopic(runId) {
  return readRun(runId).topics.find((t) => t.state === 'pending' || t.state === 'in_progress') ?? null;
}

export function markTopic(runId, index, state, { projectId, note } = {}) {
  if (!TOPIC_STATES.includes(state)) throw new Error(`알 수 없는 주제 상태: ${state}`);
  const run = readRun(runId);
  const t = run.topics[Number(index)];
  if (!t) throw new Error(`주제 번호 없음: ${index}`);
  t.state = state;
  if (projectId) t.project_id = projectId;
  if (note !== undefined) t.note = note;
  t.updated_at = new Date().toISOString();
  writeJsonAtomic(file(runId), run);
  return t;
}

export function listRuns() {
  const dir = path.join(root(), 'queue');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse().map((f) => readJson(path.join(dir, f)));
}

cliMain(import.meta.url, ({ pos, opts }) => {
  const [cmd, a, b, c] = pos;
  if (cmd === 'create') return createRun(a);
  if (cmd === 'next') return { run_id: a, next: nextTopic(a) };
  if (cmd === 'mark') return { topic: markTopic(a, b, c, { projectId: opts.project, note: opts.note }) };
  if (cmd === 'get') return readRun(a);
  throw new Error('사용법: queue.mjs create "<주제들>" | next <runId> | mark <runId> <i> <state> [--project id] [--note ..] | get <runId>');
});
