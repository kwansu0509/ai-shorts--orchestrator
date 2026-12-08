import fs from 'node:fs';
import path from 'node:path';
import { root, readJson, writeJsonAtomic, cliMain } from './lib/paths.mjs';
import { validateArtifact } from './validate.mjs';

const catalogFile = (kind) => path.join(root(), 'assets', kind === 'score' ? 'scores' : 'recordings', 'catalog.json');
const load = (kind) => (fs.existsSync(catalogFile(kind)) ? readJson(catalogFile(kind)) : []);
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[\s\-–—_.,'’"()]+/g, '');
const matches = (e, { composer, title }) =>
  (!composer || norm(e.composer).includes(norm(composer))) && (!title || norm(e.title).includes(norm(title)));

/** 사람이 [사용]을 누른 녹음만 approved. 직접 넣은 녹음(review 없음)은 approved로 본다 */
export const reviewOf = (e) => e.review ?? (e.auto_collected ? 'pending' : 'approved');

export function findRecordings(q = {}) {
  return load('recording').filter((e) => matches(e, q) && (!q.approved || reviewOf(e) === 'approved'));
}
export function listRecordings() { return load('recording').map((e) => ({ ...e, review: reviewOf(e) })); }

export function setReview(id, decision, note = '') {
  if (!['approved', 'rejected', 'pending'].includes(decision)) throw new Error(`알 수 없는 검토 결과: ${decision}`);
  const list = load('recording');
  const e = list.find((x) => x.id === id);
  if (!e) throw new Error(`없는 녹음: ${id}`);
  e.review = decision;
  if (note) e.review_note = note;
  e.reviewed_at = new Date().toISOString();
  writeJsonAtomic(catalogFile('recording'), list);
  return e;
}
/** 설명란 음원 출처 문구: "작곡가: 곡 — 연주: 연주자, 라이선스 (출처)" */
export function creditFor(e) {
  const piece = String(e.title ?? '').split(' — ')[0];
  const where = e.source === 'commons' ? ` (Wikimedia Commons: ${e.page_url})` : e.page_url ? ` (${e.page_url})` : '';
  return `${e.composer}: ${piece} — 연주: ${e.performer || '미상'}, ${e.license}${where}`;
}

/** 대시보드에서 연주자 이름을 고친다. 출처 문구도 다시 만든다. */
export function setPerformer(id, performer) {
  const name = String(performer ?? '').trim();
  if (!name) throw new Error('연주자 이름을 입력하세요');
  const list = load('recording');
  const e = list.find((x) => x.id === id);
  if (!e) throw new Error(`없는 녹음: ${id}`);
  e.performer = name;
  e.performer_checked = true;
  e.credit_text = creditFor(e);
  writeJsonAtomic(catalogFile('recording'), list);
  return e;
}

export function findScores(q = {}) { return load('score').filter((e) => matches(e, q)); }

export function addRecording(entry) {
  const r = validateArtifact('catalog_recording', entry);
  if (!r.ok) throw new Error(`녹음 카탈로그 항목 오류: ${r.errors.join(' | ')}`);
  const list = load('recording');
  const dup = list.find((e) => (entry.page_url && e.page_url === entry.page_url) || e.file === entry.file);
  if (dup) return dup;
  list.push(entry);
  writeJsonAtomic(catalogFile('recording'), list);
  return entry;
}

export function addScore(entry) {
  for (const k of ['id', 'composer', 'title', 'file', 'license']) if (!entry[k]) throw new Error(`악보 카탈로그 항목에 ${k} 필요`);
  const list = load('score');
  if (list.some((e) => e.id === entry.id)) return entry;
  list.push({ vocal: false, source_url: '', ...entry });
  writeJsonAtomic(catalogFile('score'), list);
  return entry;
}

cliMain(import.meta.url, ({ pos, opts }) => {
  if (pos[0] === 'review') return { recording: setReview(pos[1], pos[2], opts.note) };
  if (pos[0] !== 'find') throw new Error('사용법: library.mjs find --kind recording|score --composer X --title Y [--approved] | review <id> approved|rejected');
  const q = { composer: opts.composer, title: opts.title, approved: Boolean(opts.approved) };
  const results = opts.kind === 'score' ? findScores(q) : findRecordings(q);
  return { kind: opts.kind ?? 'recording', results };
});
