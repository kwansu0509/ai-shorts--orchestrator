// 우리 분야(클래식 쇼츠)에서 "평소보다 훨씬 잘 된" 영상 찾기
// youtube-agent-skill 의 yt-viral 방식: 조회수 ÷ 그 채널의 평소(중앙값) 조회수. 언어와 무관.
//   node tools/niche-watch.mjs            (7일 안에 조사한 결과가 있으면 그대로 사용)
//   node tools/niche-watch.mjs --refresh  (새로 조사)
//   --per-channel 2  한 채널에서 상위에 넣을 최대 개수(기본 2)
// 필요: yt-dlp (winget install --id yt-dlp.yt-dlp). 공개된 쇼츠 목록만 읽고 로그인하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { root, REPO_DIR, readJson, writeJsonAtomic, cliMain } from './lib/paths.mjs';

const outFile = () => path.join(root(), 'channel', 'niche-outliers.json');

export const shortsUrl = (handle) => `https://www.youtube.com/@${encodeURIComponent(String(handle).replace(/^@/, ''))}/shorts`;

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function readNiche() {
  return fs.existsSync(outFile()) ? readJson(outFile()) : null;
}

// lang=ko 로 요청하면 한글 제목은 오지만 조회수가 빠진다(실측 2026-11-25). 그래서 두 번 부른다:
// 기본 요청 → 조회수, lang=ko 요청 → 한글 제목. 영상 ID로 합친다.
function listShorts(ytdlp, handle, { ko = false } = {}) {
  const [bin, ...pre] = ytdlp;
  const lang = ko ? ['--extractor-args', 'youtube:lang=ko'] : [];
  const r = spawnSync(bin, [...pre, '--flat-playlist', '-J', '--playlist-end', '60', ...lang, shortsUrl(handle)], { encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  if (r.error?.code === 'ENOENT') {
    throw Object.assign(new Error('yt-dlp 를 찾을 수 없습니다 — PowerShell에서 winget install --id yt-dlp.yt-dlp 로 설치한 뒤 창을 새로 여세요'), { fatal: true });
  }
  if (r.status !== 0) throw new Error(`yt-dlp 실패: ${String(r.stderr || r.error?.message || '').trim().split('\n').pop()?.slice(0, 200)}`);
  return JSON.parse(r.stdout).entries ?? [];
}

export async function watchNiche({ channels, ytdlp, min = 2, maxAgeDays = 0, perChannel = 2 } = {}) {
  if (maxAgeDays > 0) {
    const saved = readNiche();
    if (saved && Date.now() - new Date(saved.updated_at).getTime() < maxAgeDays * 86400e3) return { ...saved, cached: true };
  }
  channels ??= readJson(path.join(REPO_DIR, 'company/niche-channels.json'));
  ytdlp ??= [process.env.SHORTS_YTDLP || 'yt-dlp'];
  const all = [];
  const skipped = [];
  const titleFallback = [];
  for (const c of channels) {
    let entries;
    try { entries = listShorts(ytdlp, c.handle); }
    catch (e) { if (e.fatal) throw e; skipped.push({ channel: c.name, reason: e.message }); continue; }
    let koTitles = new Map();
    try { koTitles = new Map(listShorts(ytdlp, c.handle, { ko: true }).filter((e) => e.id && e.title).map((e) => [e.id, e.title])); }
    catch (e) { if (e.fatal) throw e; }
    if (!koTitles.size) titleFallback.push(c.name);
    const vids = entries.filter((e) => Number.isFinite(e.view_count)).map((e) => {
      const ko = koTitles.get(e.id);
      return { title: ko ?? e.title, ...(ko && ko !== e.title ? { title_original: e.title } : {}), views: e.view_count, url: e.url ?? (e.id ? `https://www.youtube.com/shorts/${e.id}` : null) };
    });
    if (vids.length < 4) { skipped.push({ channel: c.name, reason: `조회수가 있는 쇼츠가 4개 미만(${vids.length}개)이라 평소 조회수를 알 수 없음` }); continue; }
    const med = median(vids.map((v) => v.views));
    for (const v of vids) all.push({ channel: c.name, handle: c.handle, ...v, median: med, multiple: med > 0 ? +(v.views / med).toFixed(2) : 0 });
  }
  // 채널마다 평소 조회수가 달라 배수가 큰 채널이 목록을 독차지하지 않도록 채널당 perChannel 개까지만
  const perCount = new Map();
  const outliers = all.filter((v) => v.multiple >= min).sort((a, b) => b.multiple - a.multiple)
    .filter((v) => { const n = (perCount.get(v.channel) ?? 0) + 1; perCount.set(v.channel, n); return n <= perChannel; })
    .slice(0, 25);
  const result = { updated_at: new Date().toISOString(), min, per_channel: perChannel, channels_checked: channels.length - skipped.length, outliers, skipped, title_fallback: titleFallback };
  writeJsonAtomic(outFile(), result);
  return result;
}

cliMain(import.meta.url, async ({ opts }) => {
  const r = await watchNiche({ min: Number(opts.min ?? 2), perChannel: Number(opts['per-channel'] ?? 2), maxAgeDays: opts.refresh ? 0 : 7 });
  return { cached: Boolean(r.cached), updated_at: r.updated_at, top: r.outliers.slice(0, 10).map((o) => `${o.multiple}x ${o.channel} · ${o.title}`), skipped: r.skipped, ...(r.title_fallback?.length ? { title_fallback: r.title_fallback.map((n) => `${n}: 한글 제목 못 가져옴(원래 제목 사용)`) } : {}), saved: 'channel/niche-outliers.json' };
});
