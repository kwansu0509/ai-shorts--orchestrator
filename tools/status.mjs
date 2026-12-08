import fs from 'node:fs';
import path from 'node:path';
import { projectDir, readJson, writeJsonAtomic, cliMain } from './lib/paths.mjs';
import { removeVideo } from './history.mjs';

export const STAGES = ['topic', 'script', 'factcheck', 'music', 'narration', 'visuals', 'edit', 'review', 'upload'];
export const STAGE_STATES = ['waiting', 'working', 'done', 'rejected', 'failed', 'discarded'];
export const PROJECT_STATES = ['running', 'awaiting_approval', 'uploading', 'uploaded', 'upload_failed', 'discarded', 'failed'];

const file = (id) => path.join(projectDir(id), 'status.json');
const now = () => new Date().toISOString();

export function initStatus(projectId, { runId = null, topic = '' } = {}) {
  const stages = {};
  for (const s of STAGES) stages[s] = { state: 'waiting', started_at: null, ended_at: null, rework_count: 0, note: '' };
  const status = { project_id: projectId, run_id: runId, topic, project_state: 'running', created_at: now(), stages, log: [] };
  writeJsonAtomic(file(projectId), status);
  return status;
}

export function readStatus(projectId) {
  const f = file(projectId);
  if (!fs.existsSync(f)) throw new Error(`status.json 없음: ${projectId}`);
  return readJson(f);
}

export function setStage(projectId, stage, state, note = '') {
  if (!STAGES.includes(stage)) throw new Error(`알 수 없는 단계: ${stage}`);
  if (!STAGE_STATES.includes(state)) throw new Error(`알 수 없는 상태: ${state}`);
  const s = readStatus(projectId);
  const st = s.stages[stage];
  st.state = state;
  st.note = note;
  if (state === 'working') { st.started_at = now(); st.ended_at = null; }
  else st.ended_at = now();
  if (state === 'rejected') st.rework_count += 1;
  s.log.push({ at: now(), stage, state, note });
  writeJsonAtomic(file(projectId), s);
  return s;
}

export function setProjectState(projectId, state, note = '') {
  if (!PROJECT_STATES.includes(state)) throw new Error(`알 수 없는 프로젝트 상태: ${state}`);
  const s = readStatus(projectId);
  s.project_state = state;
  s.log.push({ at: now(), stage: 'project', state, note });
  writeJsonAtomic(file(projectId), s);
  return s;
}

// 사람이 대시보드에서 [폐기]: 올리지 않고 끝낸다. 곡 자체는 금지하지 않는다(다른 각도로 다시 만들 수 있게).
export const DISCARDABLE = ['awaiting_approval', 'upload_failed', 'failed'];
export function discardProject(projectId, reason = '') {
  const s = readStatus(projectId);
  if (!DISCARDABLE.includes(s.project_state)) throw new Error(`폐기할 수 없는 상태: ${s.project_state}`);
  const out = setProjectState(projectId, 'discarded', `사용자 폐기${reason ? `: ${reason}` : ''}`);
  removeVideo(projectId);
  return out;
}

cliMain(import.meta.url, ({ pos, opts }) => {
  const [cmd, id, a, b] = pos;
  if (cmd === 'init') return { status: initStatus(id, { runId: opts.run ?? null, topic: opts.topic ?? '' }) };
  if (cmd === 'set') return { status: setStage(id, a, b, opts.note ?? '') };
  if (cmd === 'project') return { status: setProjectState(id, a, opts.note ?? '') };
  if (cmd === 'get') return { status: readStatus(id) };
  throw new Error('사용법: status.mjs init|set|project|get <id> ...');
});
