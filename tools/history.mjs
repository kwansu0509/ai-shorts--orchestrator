// 채널 이력: 검수 통과한 영상과 폐기된 곡을 기록해 반복을 막는다
import fs from 'node:fs';
import path from 'node:path';
import { root, projectDir, readJson, writeJsonAtomic, cliMain, REPO_DIR } from './lib/paths.mjs';

const file = () => path.join(root(), 'channel', 'history.json');
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim();

export function readHistory() {
  return fs.existsSync(file()) ? readJson(file()) : { videos: [], discarded: [] };
}

export function addVideo(projectId) {
  const dir = projectDir(projectId);
  const r = (f) => (fs.existsSync(path.join(dir, f)) ? readJson(path.join(dir, f)) : null);
  const brief = r('01_brief.json');
  const script = r('03_script_final.json') ?? r('02_script.json');
  const visuals = r('06_visuals.json');
  const meta = r('09_metadata.json');
  if (!brief) throw new Error('01_brief.json 없음');
  const h = readHistory();
  const entry = {
    project_id: projectId, composer: brief.piece.composer, title: brief.piece.title, angle: brief.angle,
    hook: script?.hook ?? brief.hooks[0], video_title: meta?.title ?? '', layout_variant: visuals?.layout_variant ?? null,
    template_version: (() => { try { return readJson(path.join(REPO_DIR, 'company/brand.json')).template_version ?? null; } catch { return null; } })(),
    scene_types: visuals?.scenes.map((s) => s.type) ?? [], ending_id: script?.ending_id ?? null, uploaded: false, url: null, added_at: new Date().toISOString(),
  };
  const i = h.videos.findIndex((v) => v.project_id === projectId);
  if (i >= 0) h.videos[i] = { ...h.videos[i], ...entry, uploaded: h.videos[i].uploaded, url: h.videos[i].url };
  else h.videos.push(entry);
  writeJsonAtomic(file(), h);
  return entry;
}

/** 폐기한(올리지 않은) 영상은 이력에서 뺀다 — 독창성 검사(최근 N편)에 잡히지 않게 */
export function removeVideo(projectId) {
  const h = readHistory();
  const before = h.videos.length;
  h.videos = h.videos.filter((v) => v.project_id !== projectId || v.uploaded);
  if (h.videos.length !== before) writeJsonAtomic(file(), h);
  return before - h.videos.length;
}

export function markUploaded(projectId, url) {
  const h = readHistory();
  const v = h.videos.find((x) => x.project_id === projectId);
  if (!v) throw new Error(`이력에 없는 프로젝트: ${projectId}`);
  v.uploaded = true;
  v.url = url;
  v.uploaded_at = new Date().toISOString();
  writeJsonAtomic(file(), h);
  return v;
}

export function addDiscarded({ composer, title, reason }) {
  const h = readHistory();
  h.discarded.push({ composer, title, reason, at: new Date().toISOString() });
  writeJsonAtomic(file(), h);
}

export function isDiscarded({ composer, title }) {
  return readHistory().discarded.some((d) => norm(d.composer) === norm(composer) && norm(d.title) === norm(title));
}

/**
 * 잃어버린 이력 되살리기: company/history-restore.json(올린 순서)의 영상을 이력 맨 앞에 넣는다.
 * 이미 들어간 것(project_id 같음)은 건너뛴다 — 여러 번 실행해도 같다. 모르는 값(레이아웃·URL)은 비워 둔다.
 */
export function restoreHistory(seedFile = path.join(REPO_DIR, 'company', 'history-restore.json')) {
  const seed = readJson(seedFile);
  const h = readHistory();
  const have = new Set(h.videos.map((v) => v.project_id));
  const add = seed.videos.map((v, i) => ({
    project_id: `restored-${String(i + 1).padStart(2, '0')}-${v.slug}`, composer: v.composer, title: v.title,
    angle: v.angle ?? null, angle_confidence: v.angle ? '추정' : null, hook: null, video_title: '', layout_variant: null,
    template_version: v.template_version ?? null, scene_types: [], ending_id: null,
    uploaded: true, url: null, restored: true, added_at: new Date().toISOString(),
  })).filter((v) => !have.has(v.project_id));
  // 복구분은 옛 영상: 이미 복구된 것들 바로 뒤(없으면 맨 앞)에 넣고, 새로 만든 영상보다는 앞에 둔다
  const at = h.videos.reduce((last, v, i) => (v.restored ? i + 1 : last), 0);
  h.videos = [...h.videos.slice(0, at), ...add, ...h.videos.slice(at)];
  if (add.length) writeJsonAtomic(file(), h);
  return { added: add.length, total: h.videos.length, note: seed.note };
}

export function recentLayouts(n = 3) {
  return readHistory().videos.slice(-n).map((v) => v.layout_variant).filter(Boolean);
}

cliMain(import.meta.url, ({ pos, opts }) => {
  const [cmd, id] = pos;
  if (cmd === 'add') return { video: addVideo(id) };
  if (cmd === 'discard') { addDiscarded({ composer: opts.composer, title: opts.title, reason: opts.reason ?? '' }); return {}; }
  if (cmd === 'is-discarded') return { discarded: isDiscarded({ composer: opts.composer, title: opts.title }) };
  if (cmd === 'restore') return restoreHistory();
  if (cmd === 'list') { const h = readHistory(); return { videos: h.videos.slice(-20), discarded: h.discarded.slice(-20), recent_layouts: recentLayouts(3) }; }
  throw new Error('사용법: history.mjs add <id> | discard --composer X --title Y --reason R | is-discarded --composer X --title Y | list | restore');
});
