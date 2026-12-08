import { fileURLToPath } from 'node:url';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempRoot } from './helpers.mjs';

let root, server, base, mark;
const FIX = fileURLToPath(new URL('./fixtures/sample-project', import.meta.url));

before(async () => {
  root = tempRoot();
  mark = path.join(root, 'upload-count.txt');
  process.env.SHORTS_UPLOAD_CMD = `node -e "require('fs').appendFileSync(process.env.MARK,'x')"`;
  process.env.MARK = mark;
  const st = await import('../tools/status.mjs');
  for (const id of ['running1', 'ready1']) {
    fs.cpSync(FIX, path.join(root, 'projects', id), { recursive: true });
    st.initStatus(id, { runId: 'r1', topic: '바흐' });
  }
  st.setProjectState('ready1', 'awaiting_approval');
  const { createDashboardServer } = await import('../dashboard/server.mjs');
  server = createDashboardServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

const waitFor = async (fn, ms = 5000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); }
  return false;
};

test('lists projects with state', async () => {
  const list = await (await fetch(`${base}/api/projects`)).json();
  assert.deepEqual(list.map((p) => p.project_id).sort(), ['ready1', 'running1']);
  assert.ok(list.find((p) => p.project_id === 'ready1').project_state === 'awaiting_approval');
});

test('project detail includes artifacts and badges', async () => {
  const d = await (await fetch(`${base}/api/projects/ready1`)).json();
  assert.ok(d.artifacts.includes('02_script.json'));
  assert.equal(d.badges.auto_collected, false);
  assert.equal(typeof d.badges.content_id_risk, 'string');
});

test('serves project files but refuses path traversal', async () => {
  const ok = await fetch(`${base}/files/ready1/02_script.json`);
  assert.equal(ok.status, 200);
  const bad = await fetch(`${base}/files/ready1/..%2F..%2Fupload-count.txt`);
  assert.equal(bad.status, 403);
});

test('approve refuses a project that is not awaiting approval', async () => {
  const r = await fetch(`${base}/api/projects/running1/approve`, { method: 'POST', headers: { 'X-Shorts': '1' } });
  assert.equal(r.status, 409);
});

test('approve uploads once, second approve is refused; backs up afterwards when configured', async () => {
  const bk = path.join(root, '..', `dash-bk-${path.basename(root)}`);
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/backup.local.json'), JSON.stringify({ dest: bk }));
  const r = await fetch(`${base}/api/projects/ready1/approve`, { method: 'POST', headers: { 'X-Shorts': '1' } });
  assert.equal(r.status, 202);
  const r2 = await fetch(`${base}/api/projects/ready1/approve`, { method: 'POST', headers: { 'X-Shorts': '1' } });
  assert.equal(r2.status, 409);
  const done = await waitFor(async () => (await (await fetch(`${base}/api/projects/ready1`)).json()).status.project_state === 'uploaded');
  assert.ok(done, 'state should become uploaded');
  assert.equal(fs.readFileSync(mark, 'utf8'), 'x');
  assert.ok(fs.existsSync(path.join(root, 'projects/ready1/approval.json')));
  assert.ok(await waitFor(() => fs.existsSync(path.join(bk, 'Kwansu-backup/channel/history.json'))), 'history backed up after upload');
  fs.rmSync(path.join(root, 'config/backup.local.json'));
});

test('index page is served', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /쇼츠 컴퍼니/);
});

test('cross-site POST (foreign Origin) is refused', async () => {
  const r = await fetch(`${base}/api/projects/running1/approve`, { method: 'POST', headers: { Origin: 'http://evil.example', 'X-Shorts': '1' } });
  assert.equal(r.status, 403);
});

test('POST without X-Shorts header is refused', async () => {
  const r = await fetch(`${base}/api/projects/running1/approve`, { method: 'POST' });
  assert.equal(r.status, 403);
});

test('wrong Host header is refused', async () => {
  const http = await import('node:http');
  const status = await new Promise((res) => {
    const u = new URL(base);
    http.get({ host: u.hostname, port: u.port, path: '/api/projects', headers: { Host: 'evil.example' } }, (r) => { r.resume(); res(r.statusCode); });
  });
  assert.equal(status, 403);
});

test('upload_failed project can be approved again', async () => {
  const st = await import('../tools/status.mjs');
  fs.cpSync(FIX, path.join(root, 'projects', 'failed1'), { recursive: true });
  st.initStatus('failed1', { runId: 'r1', topic: '바흐' });
  st.setProjectState('failed1', 'upload_failed', '인증 없음');
  const r = await fetch(`${base}/api/projects/failed1/approve`, { method: 'POST', headers: { 'X-Shorts': '1' } });
  assert.equal(r.status, 202);
});

test('stale uploading state is reset on server start', async () => {
  const st = await import('../tools/status.mjs');
  fs.cpSync(FIX, path.join(root, 'projects', 'stale1'), { recursive: true });
  st.initStatus('stale1', { runId: 'r1', topic: '바흐' });
  st.setProjectState('stale1', 'uploading');
  const { createDashboardServer } = await import('../dashboard/server.mjs');
  const s2 = createDashboardServer();
  assert.equal(st.readStatus('stale1').project_state, 'upload_failed');
  s2.close();
});

test('videos list shows finished videos for preview', async () => {
  const dir = path.join(root, 'projects', 'ready1', '07_render');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'final.mp4'), 'x');
  fs.writeFileSync(path.join(root, 'projects', 'ready1', '09_metadata.json'), JSON.stringify({ title: 'T', pinned_comment: '이 곡 처음 들었을 때 어떠셨나요?' }));
  const list = await (await fetch(`${base}/api/videos`)).json();
  const v = list.find((x) => x.project_id === 'ready1');
  assert.ok(v);
  assert.equal(v.pinned_comment, '이 곡 처음 들었을 때 어떠셨나요?');
  assert.equal(v.video, '/files/ready1/07_render/final.mp4');
  const d = await (await fetch(`${base}/api/projects/ready1`)).json();
  assert.equal(d.video, '/files/ready1/07_render/final.mp4');
});

test('character candidates are listed for the picker page', async () => {
  const cdir = path.join(root, 'out', 'character');
  fs.mkdirSync(cdir, { recursive: true });
  fs.writeFileSync(path.join(cdir, 'c1.png'), 'x');
  fs.writeFileSync(path.join(cdir, 'candidates.json'), JSON.stringify({ candidates: [{ id: 'c1', name: '알레', file: 'c1.png', prompt: 'owl' }] }));
  const r = await (await fetch(`${base}/api/character-candidates`)).json();
  assert.equal(r.candidates[0].url, '/character-files/c1.png');
  const img = await fetch(`${base}/character-files/c1.png`);
  assert.equal(img.status, 200);
  const bad = await fetch(`${base}/character-files/..%2F..%2Fpackage.json`);
  assert.equal(bad.status, 403);
});

test('library tab lists recordings and accepts review decisions', async () => {
  const rdir = path.join(root, 'assets', 'recordings');
  fs.mkdirSync(path.join(rdir, 'auto'), { recursive: true });
  fs.writeFileSync(path.join(rdir, 'auto', 'a.ogg'), 'x');
  fs.writeFileSync(path.join(rdir, 'catalog.json'), JSON.stringify([{ id: 'rec1', composer: 'Haydn', title: 'Surprise', performer: 'O', source: 'commons', page_url: 'https://commons.wikimedia.org/wiki/File:a.ogg', license: 'Public domain', credit_text: 'c', vocal: false, file: 'assets/recordings/auto/a.ogg', duration_sec: 90, auto_collected: true, review: 'pending' }]));
  const lib = await (await fetch(`${base}/api/library`)).json();
  assert.equal(lib.recordings[0].url, '/library-files/auto/a.ogg');
  assert.equal(lib.counts.pending, 1);
  assert.equal((await fetch(`${base}/library-files/auto/a.ogg`)).status, 200);
  assert.equal((await fetch(`${base}/library-files/..%2F..%2Fpackage.json`)).status, 403);
  const no = await fetch(`${base}/api/library/rec1/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: 'approved' }) });
  assert.equal(no.status, 403);
  const ok = await fetch(`${base}/api/library/rec1/review`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shorts': '1' }, body: JSON.stringify({ decision: 'approved' }) });
  assert.equal(ok.status, 200);
  const after = await (await fetch(`${base}/api/library`)).json();
  assert.equal(after.recordings[0].review, 'approved');
  const pNo = await fetch(`${base}/api/library/rec1/performer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ performer: 'X' }) });
  assert.equal(pNo.status, 403); await pNo.text();
  const pOk = await fetch(`${base}/api/library/rec1/performer`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shorts': '1' }, body: JSON.stringify({ performer: 'Romuald Greiss' }) });
  assert.equal(pOk.status, 200); await pOk.text();
  const after2 = await (await fetch(`${base}/api/library`)).json();
  assert.equal(after2.recordings[0].performer, 'Romuald Greiss');
  assert.match(after2.recordings[0].credit_text, /연주: Romuald Greiss/);
});

test('library handles Windows-style backslash file paths', async () => {
  const rdir = path.join(root, 'assets', 'recordings');
  fs.mkdirSync(path.join(rdir, 'auto'), { recursive: true });
  fs.writeFileSync(path.join(rdir, 'auto', 'b.ogg'), 'x');
  fs.writeFileSync(path.join(rdir, 'catalog.json'), JSON.stringify([{ id: 'rec2', composer: 'Haydn', title: 'Menuetto', performer: 'O', source: 'commons', page_url: 'p', license: 'Public domain', credit_text: 'c', vocal: false, file: 'assets\\recordings\\auto\\b.ogg', duration_sec: 90, auto_collected: true }]));
  const lib = await (await fetch(`${base}/api/library`)).json();
  assert.equal(lib.recordings[0].url, '/library-files/auto/b.ogg');
  assert.equal(lib.recordings[0].review, 'pending');
});

test('dashboard reports the running company version', async () => {
  const v = await (await fetch(`${base}/api/version`)).json();
  assert.match(v.commit, /^[0-9a-f]{7}$/);
  assert.match(v.date, /^\d{4}-\d{2}-\d{2}/);
  assert.ok(v.label.includes(v.commit));
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /id="version"/);
});

test('discard button endpoint discards an awaiting project and refuses without the header', async () => {
  const dir = path.join(root, 'projects', 'todiscard');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ project_id: 'todiscard', topic: 't', project_state: 'awaiting_approval', stages: {}, log: [] }));
  const no = await fetch(`${base}/api/projects/todiscard/discard`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'x' }) });
  assert.equal(no.status, 403); await no.text();
  const ok = await fetch(`${base}/api/projects/todiscard/discard`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shorts': '1' }, body: JSON.stringify({ reason: '주제가 뒤죽박죽' }) });
  assert.equal(ok.status, 200); await ok.text();
  const d = await (await fetch(`${base}/api/projects/todiscard`)).json();
  assert.equal(d.status.project_state, 'discarded');
  assert.equal(d.can_discard, false);
  const again = await fetch(`${base}/api/projects/todiscard/discard`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shorts': '1' }, body: '{}' });
  assert.equal(again.status, 409); await again.text();
});
