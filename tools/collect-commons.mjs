// 위키미디어 커먼즈에서 라이선스가 허용되는 녹음을 찾아 내려받고 카탈로그에 등록한다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { root, cliMain } from './lib/paths.mjs';
import { addRecording, creditFor } from './library.mjs';

const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'shorts-company/0.1 (classical music shorts tool)';
const AUDIO_MIME = /^(audio\/|application\/ogg)/;
// MIDI 는 연주 녹음이 아니라 악보 데이터(audio/midi 로 표시돼도 제외)
const isMidi = (it) => /midi/i.test(it.mime) || /\.midi?$/i.test(String(it.url ?? it.title ?? ''));
// 위키미디어는 연달아 받으면 HTTP 429(요청 과다)로 잠시 막는다 → 받을 때마다 쉬고, 429면 기다렸다 다시
const PAUSE_MS = 1500;
const BACKOFF_MS = [15000, 30000, 60000];
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(url, { fetch, sleep }) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.status !== 429) return res;
    if (attempt >= BACKOFF_MS.length) return res;
    const ra = Number(res.headers?.get?.('retry-after'));
    await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : BACKOFF_MS[attempt]);
  }
}

/** 허용: Public domain, CC0, CC BY(버전 무관). SA/NC/ND/기타는 거부. */
export function isAllowedLicense(shortName) {
  const s = String(shortName ?? '').trim().toLowerCase().replace(/-/g, ' ');
  if (!s) return false;
  if (/^public domain$/.test(s) || /^pd( |$)/.test(s) || /^cc0/.test(s)) return true;
  if (/^cc by( \d(\.\d)?)?$/.test(s)) return true;
  return false;
}

const stripHtml = (s) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

export async function searchCommons(query, { fetch = globalThis.fetch } = {}) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6',
    gsrsearch: `${query} filetype:audio`, gsrlimit: '20', prop: 'imageinfo', iiprop: 'url|mime|extmetadata',
  });
  const url = `${API}?${params}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`커먼즈 검색 실패: HTTP ${res.status}`);
  const data = await res.json();
  const pages = Object.values(data?.query?.pages ?? {});
  return pages.map((p) => {
    const ii = p.imageinfo?.[0] ?? {};
    const m = ii.extmetadata ?? {};
    return {
      title: p.title, url: ii.url, mime: ii.mime ?? '', page_url: ii.descriptionurl,
      license: stripHtml(m.LicenseShortName?.value), license_url: stripHtml(m.LicenseUrl?.value),
      artist: stripHtml(m.Artist?.value), date: stripHtml(m.DateTimeOriginal?.value), description: stripHtml(m.ImageDescription?.value),
    };
  });
}

// 커먼즈 "작성자" 칸에 작곡가 이름을 적어 둔 파일이 많다(예: 리스트 라 캄파넬라 → "Franz Liszt").
// 작곡가와 성이 같으면 연주자가 아니므로 "미상"으로 두고, 사람이 대시보드에서 고친다.
const lastName = (s) => String(s ?? '').replace(/\([^)]*\)/g, '').trim().split(/\s+/).pop()?.toLowerCase() ?? '';
export function performerFrom(artist, composer) {
  const a = String(artist ?? '').trim();
  if (!a || lastName(a) === lastName(composer)) return '미상';
  return a;
}

function probe(file) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
}

/** minSec: 이보다 짧은 녹음은 발췌본으로 보고 건너뛴다(0이면 길이를 따지지 않음) */
export async function collect({ composer, title, query, vocal = false, max = 3, minSec = 0, fetch = globalThis.fetch, sleep = realSleep }) {
  const items = await searchCommons(query ?? `${composer} ${title}`, { fetch });
  const accepted = [];
  const rejected = [];
  let downloaded = 0;
  for (const it of items) {
    if (accepted.length >= max) break;
    if (!AUDIO_MIME.test(it.mime)) { rejected.push({ title: it.title, reason: `오디오 아님 (${it.mime})` }); continue; }
    if (isMidi(it)) { rejected.push({ title: it.title, reason: 'MIDI(악보 데이터, 실제 연주 녹음 아님)라 제외' }); continue; }
    if (!isAllowedLicense(it.license)) { rejected.push({ title: it.title, reason: `허용되지 않는 라이선스: ${it.license || '없음'}` }); continue; }
    const name = decodeURIComponent(path.basename(new URL(it.url).pathname)).replace(/[^\w.\-]+/g, '_');
    const rel = path.join('assets', 'recordings', 'auto', name);
    const abs = path.join(root(), rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    if (downloaded++) await sleep(PAUSE_MS);
    const res = await download(it.url, { fetch, sleep });
    if (res.status === 429) { rejected.push({ title: it.title, reason: '다운로드 실패 HTTP 429(위키미디어가 요청이 많다고 잠시 막음) — 잠시 후 다시 실행하세요' }); break; }
    if (!res.ok) { rejected.push({ title: it.title, reason: `다운로드 실패 HTTP ${res.status}` }); continue; }
    fs.writeFileSync(abs, Buffer.from(await res.arrayBuffer()));
    let duration = 0;
    try { duration = probe(abs); } catch { rejected.push({ title: it.title, reason: '손상된 파일(길이 측정 실패)' }); fs.rmSync(abs); continue; }
    if (minSec > 0 && duration < minSec) {
      rejected.push({ title: it.title, reason: `너무 짧음 (${Math.round(duration)}초 < ${minSec}초) — 발췌본으로 보고 건너뜀`, too_short: true });
      fs.rmSync(abs);
      continue;
    }
    const rec = {
      id: `commons-${name.replace(/\.[^.]+$/, '')}`, composer, title: `${title} — ${it.title.replace(/^File:/, '')}`,
      performer: performerFrom(it.artist, composer), source: 'commons', page_url: it.page_url, license: it.license, license_url: it.license_url,
      vocal: Boolean(vocal), file: rel, duration_sec: duration, auto_collected: true, review: 'pending', fetched_at: new Date().toISOString(),
      ...(it.description ? { description: it.description.slice(0, 500) } : {}),
    };
    const entry = addRecording({ ...rec, credit_text: creditFor(rec) });
    accepted.push(entry);
  }
  return { accepted, rejected };
}

cliMain(import.meta.url, async ({ opts }) => {
  if (!opts.composer || !opts.title) throw new Error('사용법: collect-commons.mjs --composer X --title Y [--vocal true|false] [--max 3] [--min-sec 60]');
  return collect({ composer: opts.composer, title: opts.title, query: opts.query, vocal: opts.vocal === 'true', max: Number(opts.max ?? 3), minSec: Number(opts['min-sec'] ?? 60) });
});
