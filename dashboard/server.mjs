// 쇼츠 컴퍼니 대시보드 — 로컬 전용 (127.0.0.1)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { root, REPO_DIR, readJson, writeJsonAtomic, assertProjectId } from '../tools/lib/paths.mjs';
import { readStatus, setProjectState, discardProject, DISCARDABLE } from '../tools/status.mjs';
import { listRuns } from '../tools/queue.mjs';
import { addVideo, markUploaded, readHistory } from '../tools/history.mjs';
import { autoBackup } from '../tools/backup.mjs';
import { fetchMetrics, readMetrics } from '../tools/metrics.mjs';
import { listRecordings, setReview, setPerformer } from '../tools/library.mjs';
import { suggestTopics, addToWishlist } from '../tools/topic-suggest.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.mid': 'audio/midi' };

const projectsDir = () => path.join(root(), 'projects');
const tryJson = (f) => { try { return readJson(f); } catch { return null; } };

const videoUrl = (id) => (fs.existsSync(path.join(projectsDir(), id, '07_render', 'final.mp4')) ? `/files/${encodeURIComponent(id)}/07_render/final.mp4` : null);

/** 완성된 영상 목록(최신순) — 미리보기 화면용 */
function listVideos() {
  return listProjects().filter((p) => videoUrl(p.project_id)).map((p) => {
    const f = path.join(projectsDir(), p.project_id, '07_render', 'final.mp4');
    const meta = tryJson(path.join(projectsDir(), p.project_id, '09_metadata.json'));
    return { project_id: p.project_id, topic: p.topic, title: meta?.title ?? p.topic, pinned_comment: meta?.pinned_comment ?? null, project_state: p.project_state, video: videoUrl(p.project_id),
      poster: fs.existsSync(path.join(projectsDir(), p.project_id, '07_render', 'preview.jpg')) ? `/files/${encodeURIComponent(p.project_id)}/07_render/preview.jpg` : null,
      rendered_at: fs.statSync(f).mtime.toISOString() };
  }).sort((a, b) => b.rendered_at.localeCompare(a.rendered_at));
}

/** 회사 버전 = 저장소의 마지막 커밋(번호·날짜). git이 없으면 package.json 버전 */
function readVersion() {
  try {
    const [commit, iso] = execFileSync('git', ['-C', REPO_DIR, 'log', '-1', '--format=%h|%cI'], { encoding: 'utf8', windowsHide: true }).trim().split('|');
    return { commit, date: iso.slice(0, 10), label: `${iso.slice(0, 10)} · ${commit}` };
  } catch {
    const v = readJson(path.join(REPO_DIR, 'package.json')).version;
    return { commit: 'unknown', date: '', label: `v${v}` };
  }
}
const STARTED_VERSION = readVersion();

const recordingsDir = () => path.join(root(), 'assets', 'recordings');
/** 음원 라이브러리: 녹음 목록 + 재생 주소 + 검토 상태 개수 */
function libraryView() {
  const recs = listRecordings().map((r) => {
    const rel = String(r.file ?? '').replace(/\\/g, '/').replace(/^assets\/recordings\//, '');
    return { ...r, url: rel ? `/library-files/${rel.split('/').map(encodeURIComponent).join('/')}` : null };
  });
  const counts = { pending: 0, approved: 0, rejected: 0 };
  for (const r of recs) counts[r.review] = (counts[r.review] ?? 0) + 1;
  return { recordings: recs, counts };
}

function readBody(req) {
  return new Promise((resolve) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } }); });
}

const characterDir = () => path.join(root(), 'out', 'character');
function characterCandidates() {
  const m = tryJson(path.join(characterDir(), 'candidates.json')) ?? { candidates: [] };
  return { ...m, candidates: m.candidates.map((c) => ({ ...c, url: c.file ? `/character-files/${encodeURIComponent(c.file)}` : null })) };
}

function listProjects() {
  if (!fs.existsSync(projectsDir())) return [];
  return fs.readdirSync(projectsDir()).filter((id) => fs.existsSync(path.join(projectsDir(), id, 'status.json'))).map((id) => {
    const s = readStatus(id);
    return { project_id: id, run_id: s.run_id, topic: s.topic, project_state: s.project_state, created_at: s.created_at,
      stages: Object.fromEntries(Object.entries(s.stages).map(([k, v]) => [k, v.state])) };
  }).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

function listFiles(dir, base = '') {
  return fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(dir, path.join(base, e.name)) : [path.join(base, e.name)]).sort();
}

function projectDetail(id) {
  const dir = path.join(projectsDir(), id);
  const status = readStatus(id);
  const music = tryJson(path.join(dir, '04_music.json'));
  const narration = tryJson(path.join(dir, '05_narration.json'));
  const visuals = tryJson(path.join(dir, '06_visuals.json'));
  const review = tryJson(path.join(dir, '08_review.json'));
  const recordings = tryJson(path.join(root(), 'assets/recordings/catalog.json')) ?? [];
  const used = new Set((music?.segments ?? []).map((s) => s.source_ref));
  const licenses = recordings.filter((r) => used.has(r.id)).map((r) => ({ id: r.id, license: r.license, page_url: r.page_url, auto_collected: r.auto_collected }));
  return {
    status, artifacts: listFiles(dir),
    badges: {
      auto_collected: Boolean(music?.auto_collected), licenses, content_id_risk: music?.content_id_risk ?? '',
      mock_tts: narration?.engine === 'mock', mock_images: visuals?.image_engine === 'mock',
      component_requests: visuals?.component_requests ?? [],
    },
    can_approve: ['awaiting_approval', 'upload_failed'].includes(status.project_state) && review?.verdict === 'pass',
    can_discard: DISCARDABLE.includes(status.project_state),
    video: videoUrl(id),
  };
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function serveFile(res, file, req) {
  const stat = fs.statSync(file);
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : stat.size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(file).pipe(res);
}

const uploading = new Set();
function approve(id) {
  try { assertProjectId(id); } catch { return { code: 400, body: { ok: false, error: '잘못된 프로젝트 ID' } }; }
  const d = projectDetail(id);
  if (!d.can_approve || uploading.has(id)) return { code: 409, body: { ok: false, error: `승인할 수 없는 상태: ${d.status.project_state}` } };
  uploading.add(id);
  setProjectState(id, 'uploading', '사용자 승인');
  writeJsonAtomic(path.join(projectsDir(), id, 'approval.json'), { approved_at: new Date().toISOString() });
  const opts = { cwd: REPO_DIR, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true };
  const p = process.env.SHORTS_UPLOAD_CMD
    ? spawn(`${process.env.SHORTS_UPLOAD_CMD} ${id}`, { ...opts, shell: true })
    : spawn(process.execPath, [path.join(REPO_DIR, 'tools/upload.mjs'), id], opts);
  let out = '';
  p.stdout.on('data', (c) => (out += c));
  p.stderr.on('data', (c) => (out += c));
  p.on('error', (e) => { uploading.delete(id); setProjectState(id, 'upload_failed', String(e.message)); });
  p.on('close', (code) => {
    uploading.delete(id);
    try {
      if (code === 0) {
        const up = tryJson(path.join(projectsDir(), id, '09_upload.json'));
        if (!readHistory().videos.some((v) => v.project_id === id)) addVideo(id);
        markUploaded(id, up?.url ?? null);
        // 깃에 없는 파일(녹음·이력·템포·목소리·설정) 자동 백업 — config/backup.local.json 에 dest가 있을 때만
        let bk = '';
        try { const b = autoBackup(); if (b) bk = ` · 백업 ${b.copied}개 복사`; } catch (e) { bk = ` · 백업 실패: ${String(e.message).slice(0, 120)}`; }
        setProjectState(id, 'uploaded', `${up?.note ?? '업로드 완료'}${bk}`);
      } else {
        let msg = out.trim().split('\n').pop() ?? '';
        try { msg = JSON.parse(msg).error ?? msg; } catch {}
        setProjectState(id, 'upload_failed', msg.slice(-400));
      }
    } catch (e) { setProjectState(id, 'upload_failed', String(e.message)); }
  });
  return { code: 202, body: { ok: true, state: 'uploading' } };
}

export function createDashboardServer({ metricsApi = null } = {}) {
  let metricsBusy = false;
  const clients = new Set();
  let watcher = null;
  const startWatch = () => {
    if (watcher || !fs.existsSync(projectsDir())) return;
    let timer = null;
    const pending = new Set();
    watcher = fs.watch(projectsDir(), { recursive: true }, (_e, f) => {
      if (!f) return;
      pending.add(String(f).split(/[\\/]/)[0]);
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const pid of pending) for (const c of clients) c.write(`data: ${JSON.stringify({ project_id: pid })}\n\n`);
        pending.clear();
      }, 200);
    });
  };

  // 대시보드를 끄고 켜는 사이 '업로드 중'에 멈춘 프로젝트는 실패로 돌려 다시 승인할 수 있게
  for (const p of listProjects()) if (p.project_state === 'uploading') setProjectState(p.project_id, 'upload_failed', '대시보드 재시작으로 업로드가 중단됨 — 다시 승인하세요');

  const server = http.createServer(async (req, res) => {
    try {
      // 다른 웹사이트가 이 로컬 서버를 조작하지 못하게(DNS 리바인딩·CSRF 방지)
      const port = server.address()?.port;
      const okHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
      if (!okHosts.includes(req.headers.host)) return send(res, 403, { ok: false, error: '허용되지 않은 Host' });
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (req.headers['x-shorts'] !== '1' || (origin && !okHosts.map((h) => `http://${h}`).includes(origin))) return send(res, 403, { ok: false, error: '허용되지 않은 요청' });
      }
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      if (req.method === 'GET' && (p === '/' || p === '/index.html')) return serveFile(res, path.join(PUBLIC, 'index.html'), req);
      if (req.method === 'GET' && /^\/(app\.js|util\.js|style\.css)$/.test(p)) return serveFile(res, path.join(PUBLIC, p.slice(1)), req);
      if (req.method === 'GET' && p === '/api/projects') return send(res, 200, listProjects());
      if (req.method === 'GET' && p === '/api/runs') return send(res, 200, listRuns());
      if (req.method === 'GET' && p === '/api/history') return send(res, 200, readHistory());
      if (req.method === 'GET' && p === '/api/videos') return send(res, 200, listVideos());
      if (req.method === 'GET' && p === '/api/metrics') return send(res, 200, readMetrics());
      if (req.method === 'POST' && p === '/api/metrics/refresh') {
        // 유튜브에서 영상별 숫자 받기(읽기 전용). 사람이 버튼을 눌렀을 때만 돈다
        if (metricsBusy) return send(res, 409, { ok: false, error: '이미 받는 중입니다' });
        metricsBusy = true;
        try { return send(res, 200, { ok: true, ...(await fetchMetrics({ api: metricsApi })) }); }
        catch (e) { return send(res, 502, { ok: false, error: String(e.message) }); }
        finally { metricsBusy = false; }
      }
      if (req.method === 'GET' && p === '/api/topic-suggestions') return send(res, 200, suggestTopics());
      if (req.method === 'POST' && p === '/api/wishlist') {
        // 곡 목록에 추가(내 PC의 channel/wishlist-extra.json). 녹음 받기는 사람이 library-fill로 따로 한다
        const body = await readBody(req);
        try { return send(res, 200, { ok: true, ...addToWishlist(body) }); }
        catch (e) { return send(res, 400, { ok: false, error: String(e.message) }); }
      }
      if (req.method === 'GET' && p === '/api/character-candidates') return send(res, 200, characterCandidates());
      if (req.method === 'GET' && p === '/api/library') return send(res, 200, libraryView());
      if (req.method === 'GET' && p === '/api/version') {
        // 실행 중인 버전과 디스크의 최신 버전이 다르면 git pull 후 재시작이 안 된 것
        const now = readVersion();
        return send(res, 200, { ...STARTED_VERSION, on_disk: now, restart_needed: now.commit !== STARTED_VERSION.commit });
      }
      let lm;
      if (req.method === 'POST' && (lm = /^\/api\/library\/([^/]+)\/review$/.exec(p))) {
        const body = await readBody(req);
        try { return send(res, 200, { ok: true, recording: setReview(decodeURIComponent(lm[1]), body.decision, body.note ?? '') }); }
        catch (e) { return send(res, 400, { ok: false, error: String(e.message) }); }
      }
      if (req.method === 'POST' && (lm = /^\/api\/library\/([^/]+)\/performer$/.exec(p))) {
        const body = await readBody(req);
        try { return send(res, 200, { ok: true, recording: setPerformer(decodeURIComponent(lm[1]), body.performer) }); }
        catch (e) { return send(res, 400, { ok: false, error: String(e.message) }); }
      }
      if (req.method === 'GET' && (lm = /^\/library-files\/(.+)$/.exec(p))) {
        const base = path.resolve(recordingsDir());
        const file = path.resolve(base, decodeURIComponent(lm[1]));
        if (!file.startsWith(base + path.sep)) return send(res, 403, { ok: false, error: '접근 거부' });
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { ok: false, error: '파일 없음' });
        return serveFile(res, file, req);
      }
      let cm;
      if (req.method === 'GET' && (cm = /^\/character-files\/(.+)$/.exec(p))) {
        const base = path.resolve(characterDir());
        const file = path.resolve(base, decodeURIComponent(cm[1]));
        if (!file.startsWith(base + path.sep)) return send(res, 403, { ok: false, error: '접근 거부' });
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { ok: false, error: '파일 없음' });
        return serveFile(res, file, req);
      }
      let m;
      if (req.method === 'GET' && (m = /^\/api\/projects\/([^/]+)$/.exec(p))) {
        const id = decodeURIComponent(m[1]);
        try { assertProjectId(id); } catch { return send(res, 400, { ok: false, error: '잘못된 프로젝트 ID' }); }
        if (!fs.existsSync(path.join(projectsDir(), id, 'status.json'))) return send(res, 404, { ok: false, error: '프로젝트 없음' });
        return send(res, 200, projectDetail(id));
      }
      if (req.method === 'POST' && (m = /^\/api\/projects\/([^/]+)\/approve$/.exec(p))) {
        const id = decodeURIComponent(m[1]);
        try { assertProjectId(id); } catch { return send(res, 400, { ok: false, error: '잘못된 프로젝트 ID' }); }
        if (!fs.existsSync(path.join(projectsDir(), id, 'status.json'))) return send(res, 404, { ok: false, error: '프로젝트 없음' });
        const r = approve(id);
        return send(res, r.code, r.body);
      }
      if (req.method === 'POST' && (m = /^\/api\/projects\/([^/]+)\/discard$/.exec(p))) {
        const id = decodeURIComponent(m[1]);
        try { assertProjectId(id); } catch { return send(res, 400, { ok: false, error: '잘못된 프로젝트 ID' }); }
        if (!fs.existsSync(path.join(projectsDir(), id, 'status.json'))) return send(res, 404, { ok: false, error: '프로젝트 없음' });
        if (uploading.has(id)) return send(res, 409, { ok: false, error: '업로드 중에는 폐기할 수 없습니다' });
        const body = await readBody(req);
        try { return send(res, 200, { ok: true, status: discardProject(id, String(body.reason ?? '').slice(0, 300)) }); }
        catch (e) { return send(res, 409, { ok: false, error: String(e.message) }); }
      }
      if (req.method === 'GET' && (m = /^\/files\/([^/]+)\/(.+)$/.exec(p))) {
        const base = path.resolve(projectsDir(), decodeURIComponent(m[1]));
        const file = path.resolve(base, decodeURIComponent(m[2]));
        if (!base.startsWith(path.resolve(projectsDir()) + path.sep) || !file.startsWith(base + path.sep)) return send(res, 403, { ok: false, error: '접근 거부' });
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { ok: false, error: '파일 없음' });
        return serveFile(res, file, req);
      }
      if (req.method === 'GET' && p === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write(': connected\n\n');
        clients.add(res);
        startWatch();
        req.on('close', () => clients.delete(res));
        return;
      }
      send(res, 404, { ok: false, error: '없는 주소' });
    } catch (e) {
      send(res, 500, { ok: false, error: String(e.message) });
    }
  });
  server.on('close', () => watcher?.close());
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4300);
  fs.mkdirSync(projectsDir(), { recursive: true });
  createDashboardServer().listen(port, '127.0.0.1', () => console.log(`쇼츠 컴퍼니 대시보드: http://127.0.0.1:${port}`));
}
