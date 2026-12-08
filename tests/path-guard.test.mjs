// 경로 탐색 막기: 프로젝트 ID와 큐 ID는 projects/·queue/ 바로 아래 하나의 이름만 허용한다
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const FIX = fileURLToPath(new URL('./fixtures/sample-project', import.meta.url));

test('assertProjectId / projectDir reject ., .., slashes and empty; accept normal ids', async () => {
  const root = tempRoot();
  const { assertProjectId, projectDir } = await import('../tools/lib/paths.mjs');
  for (const bad of ['..', '.', '../x', 'a/b', '', 'a\\b', undefined, 3]) {
    assert.throws(() => assertProjectId(bad), /잘못된 프로젝트 ID/, String(bad));
    assert.throws(() => projectDir(bad), /잘못된 프로젝트 ID/, String(bad));
  }
  for (const ok of ['2026-11-29-test', '영상-01', 'a.b-c', '...']) {
    assert.equal(projectDir(ok), path.join(path.resolve(root), 'projects', ok));
  }
});

test('queue file() accepts only YYYYMMDD-HHMM[-n] run ids', async () => {
  tempRoot();
  const q = await import('../tools/queue.mjs');
  for (const bad of ['..', '../..', 'a/b', '', 'r1', '20261129-1200-', '20261129-1200/../x'])
    assert.throws(() => q.readRun(bad), /잘못된 큐 ID/, bad);
  assert.throws(() => q.markTopic('../..', 0, 'done'), /잘못된 큐 ID/);
  assert.throws(() => q.nextTopic('../..'), /잘못된 큐 ID/);
  for (const ok of ['20261129-1200', '20261129-1200-2']) assert.throws(() => q.readRun(ok), /큐 없음/); // 형식은 통과, 파일만 없음
  const r = q.createRun('a, b');
  assert.match(r.run_id, /^\d{8}-\d{4}(-\d+)?$/);
  assert.equal(q.nextTopic(r.run_id).topic, 'a');
  q.markTopic(r.run_id, 0, 'done');
  assert.equal(q.readRun(r.run_id).topics[0].state, 'done');
});

let server, port, root;
before(async () => {
  root = tempRoot();
  const st = await import('../tools/status.mjs');
  fs.cpSync(FIX, path.join(root, 'projects', 'ok1'), { recursive: true });
  st.initStatus('ok1', { runId: 'r1', topic: '바흐' });
  // 저장소 루트에 status.json이 있어도(.. 로 닿는 곳) 프로젝트로 취급하면 안 된다
  fs.writeFileSync(path.join(root, 'status.json'), JSON.stringify({ project_id: '..', project_state: 'awaiting_approval', stages: {}, log: [] }));
  const { createDashboardServer } = await import('../dashboard/server.mjs');
  server = createDashboardServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); });

// fetch는 /.. 를 정규화해 버리므로 날것의 경로로 보낸다
const raw = (method, p) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'X-Shorts': '1', Host: `127.0.0.1:${port}` } }, (s) => { s.resume(); s.on('end', () => res(s.statusCode)); });
  r.on('error', rej);
  r.end();
});

test('dashboard: encoded traversal ids reach the routes and get 400 on detail, approve and discard', async () => {
  process.env.SHORTS_ROOT = root; // 앞 테스트가 바꾼 임시 루트를 되돌린다
  assert.equal(await raw('GET', '/api/projects/..%2F..'), 400);
  assert.equal(await raw('GET', '/api/projects/..%2Fx'), 400);
  assert.equal(await raw('POST', '/api/projects/..%2F..%2Fx/approve'), 400);
  assert.equal(await raw('POST', '/api/projects/a%2Fb/approve'), 400);
  assert.equal(await raw('POST', '/api/projects/..%2Fx/discard'), 400);
});

test('dashboard: plain . / .. segments are resolved away by the URL parser and never reach a project route', async () => {
  process.env.SHORTS_ROOT = root;
  // new URL()이 /api/projects/.. → /api/ 로 정리하므로 프로젝트 라우트에 닿지 않는다(404). 루트의 status.json도 쓰이지 않는다
  for (const [m, u] of [['GET', '/api/projects/..'], ['GET', '/api/projects/.'], ['GET', '/api/projects/%2e%2e'], ['POST', '/api/projects/../approve'], ['POST', '/api/projects/../discard']])
    assert.equal(await raw(m, u), 404, u);
  assert.equal(fs.existsSync(path.join(root, 'approval.json')), false);
});

test('dashboard: normal project still works; unknown valid id is 404', async () => {
  process.env.SHORTS_ROOT = root;
  assert.equal(await raw('GET', '/api/projects/ok1'), 200);
  assert.equal(await raw('GET', '/api/projects/nope-1'), 404);
});
