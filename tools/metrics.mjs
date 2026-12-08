// 성과 되먹임: 유튜브에서 영상별 숫자를 받아 영상 이력과 맞추고, 템플릿별 평균과 상·하위 영상을 정리한다.
//   node tools/metrics.mjs fetch     → 숫자 받기(사람이 실행하거나 대시보드 [성과 새로 받기]. 직원은 실행하지 않는다)
//   node tools/metrics.mjs summary   → 직원용 요약(잘된 영상·덜된 영상의 훅과 각도, 템플릿별 평균)
// 계속 시청 비율 = 유효 조회수(engagedViews) ÷ 조회수(views). 기준선 30%, 목표 40% (예시값 — company/improvement-guide-v1.md)
import fs from 'node:fs';
import path from 'node:path';
import { root, readJson, writeJsonAtomic, cliMain, REPO_DIR } from './lib/paths.mjs';
import { readHistory } from './history.mjs';
import { youtubeAuth, SCOPES } from './lib/youtube-auth.mjs';

export const BASELINE = 0.30; // 예시 기준선 — 자기 채널 평균으로 바꿔 쓴다
export const TARGET = 0.40;   // 예시 목표
const MIN_HOURS = 48;   // 올린 지 48시간이 안 된 영상은 평균·순위에서 뺀다
const SMALL_N = 6;      // 묶음에 영상이 이보다 적으면 "참고만" 경고
const file = () => path.join(root(), 'channel', 'metrics.json');
const round = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(d));
const squash = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
const idFromUrl = (url) => /(?:shorts\/|v=|youtu\.be\/)([\w-]+)/.exec(String(url ?? ''))?.[1] ?? null;

/** 복구한 이력(주소 없음)을 채널 영상과 맞출 한글 열쇳말: company/history-restore.json 의 ko */
function restoreKeywords() {
  try {
    const seed = readJson(path.join(REPO_DIR, 'company', 'history-restore.json'));
    return Object.fromEntries(seed.videos.map((v, i) => [`restored-${String(i + 1).padStart(2, '0')}-${v.slug}`, v.ko ?? []]));
  } catch { return {}; }
}

/**
 * 순수 함수: 이력 + 채널 영상 목록 + 숫자 → 영상별 성과와 요약.
 * 맞추는 순서: (1) 이력의 주소 (2) 복구한 이력은 제목 속 열쇳말 — 딱 하나만 맞을 때만. 애매하면 맞추지 않는다.
 */
export function mergeMetrics({ history, channel, rows, now = new Date() }) {
  const rowBy = Object.fromEntries(rows.map((r) => [r.video_id, r]));
  const uploaded = history.videos.filter((v) => v.uploaded);
  const owner = {}; // video_id → 이력 항목
  const matched_urls = {};
  const unmatched_history = [];
  for (const h of uploaded) { const id = idFromUrl(h.url); if (id) owner[id] = h; }
  const kw = restoreKeywords();
  for (const h of uploaded) {
    if (idFromUrl(h.url)) continue;
    const words = (kw[h.project_id] ?? []).map(squash).filter(Boolean);
    if (!words.length) { unmatched_history.push({ project_id: h.project_id, title: h.title, reason: '주소가 없고 맞춰 볼 열쇳말도 없음' }); continue; }
    const cands = channel.filter((c) => !owner[c.video_id] && words.some((w) => squash(c.title).includes(w)));
    if (cands.length === 1) { owner[cands[0].video_id] = h; matched_urls[h.project_id] = `https://youtube.com/shorts/${cands[0].video_id}`; }
    else unmatched_history.push({ project_id: h.project_id, title: h.title, reason: cands.length ? `제목이 맞는 영상이 ${cands.length}개라 고르지 않음` : '채널에서 제목이 맞는 영상을 못 찾음' });
  }
  const videos = channel.map((c) => {
    const r = rowBy[c.video_id] ?? {};
    const h = owner[c.video_id] ?? null;
    const hours = (now.getTime() - new Date(c.published_at).getTime()) / 3600000;
    const stay = r.views > 0 && r.engaged_views != null ? r.engaged_views / r.views : null;
    return {
      video_id: c.video_id, url: `https://youtube.com/shorts/${c.video_id}`, video_title: c.title, published_at: c.published_at,
      hours_since_publish: Math.round(hours), too_new: hours < MIN_HOURS,
      project_id: h?.project_id ?? null, composer: h?.composer ?? null, title: h?.title ?? null, angle: h?.angle ?? null, hook: h?.hook ?? null,
      template_version: h ? (h.template_version ?? null) : undefined,
      views: r.views ?? null, engaged_views: r.engaged_views ?? null, stay_ratio: round(stay),
      avg_view_pct: r.avg_view_pct ?? null, avg_view_sec: r.avg_view_sec ?? null,
    };
  }).sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));

  const eligible = videos.filter((v) => v.project_id && !v.too_new && v.views > 0);
  const rank_by = eligible.some((v) => v.stay_ratio != null) ? 'stay_ratio' : 'avg_view_pct';
  const ranked = eligible.filter((v) => v[rank_by] != null).sort((a, b) => b[rank_by] - a[rank_by]);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const by_template = {};
  for (const v of eligible) (by_template[v.template_version ?? '이전'] ??= []).push(v);
  for (const k of Object.keys(by_template)) {
    const g = by_template[k];
    by_template[k] = { n: g.length, stay_ratio_avg: round(mean(g.map((v) => v.stay_ratio).filter((x) => x != null))), avg_view_pct_avg: round(mean(g.map((v) => v.avg_view_pct).filter((x) => x != null)), 1), views_avg: Math.round(mean(g.map((v) => v.views))) };
  }
  const brief = (v) => ({ video_id: v.video_id, composer: v.composer, title: v.title, angle: v.angle, hook: v.hook, video_title: v.video_title, template_version: v.template_version, views: v.views, stay_ratio: v.stay_ratio, avg_view_pct: v.avg_view_pct });
  // 위·아래가 겹치지 않게: 위는 앞쪽 절반(최대 3편), 아래는 뒤쪽 절반(최대 3편, 가장 낮은 것부터)
  const top = ranked.slice(0, Math.min(3, Math.ceil(ranked.length / 2)));
  const nBottom = Math.min(3, Math.floor(ranked.length / 2));
  const bottom = nBottom ? ranked.slice(-nBottom).reverse() : [];
  const small = eligible.length < SMALL_N || Object.values(by_template).some((g) => g.n < SMALL_N);
  return {
    videos, unmatched_history, matched_urls,
    summary: {
      baseline: BASELINE, target: TARGET, rank_by, counted: eligible.length, min_hours: MIN_HOURS,
      by_template, top: top.map(brief), bottom: bottom.map(brief),
      caution: small ? `영상 수가 적습니다(묶음당 ${SMALL_N}편 미만 포함). 숫자는 참고만 하고 규칙처럼 단정하지 마세요.` : '',
    },
  };
}

/** 실제 유튜브 API. listVideos: 내 채널 업로드 목록 / report: 영상별 숫자(유효 조회수를 못 받으면 engaged:false) */
export async function youtubeApi() {
  const { google, auth } = await youtubeAuth({ need: SCOPES.slice(1) });
  const yt = google.youtube({ version: 'v3', auth });
  const ya = google.youtubeAnalytics({ version: 'v2', auth });
  let earliest = null;
  return {
    async listVideos() {
      const ch = await yt.channels.list({ part: ['contentDetails'], mine: true });
      const uploads = ch.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (!uploads) throw new Error('내 채널의 업로드 목록을 찾지 못했습니다(채널이 있는 계정으로 로그인했는지 확인)');
      const out = [];
      let pageToken;
      do {
        const r = await yt.playlistItems.list({ part: ['snippet', 'contentDetails'], playlistId: uploads, maxResults: 50, pageToken });
        for (const it of r.data.items ?? []) out.push({ video_id: it.contentDetails.videoId, title: it.snippet.title, published_at: it.contentDetails.videoPublishedAt ?? it.snippet.publishedAt });
        pageToken = r.data.nextPageToken;
      } while (pageToken && out.length < 500);
      earliest = out.map((v) => v.published_at).filter(Boolean).sort()[0] ?? null;
      return out;
    },
    async report() {
      const base = { ids: 'channel==MINE', startDate: (earliest ?? '2020-01-01').slice(0, 10), endDate: new Date().toISOString().slice(0, 10), dimensions: 'video', sort: '-views', maxResults: 200 };
      const run = async (metrics) => {
        const r = await ya.reports.query({ ...base, metrics: metrics.join(',') });
        const cols = (r.data.columnHeaders ?? []).map((c) => c.name);
        return (r.data.rows ?? []).map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]])));
      };
      const shape = (x) => ({ video_id: x.video, views: x.views, engaged_views: x.engagedViews ?? null, avg_view_pct: x.averageViewPercentage ?? null, avg_view_sec: x.averageViewDuration ?? null });
      try { return { rows: (await run(['views', 'engagedViews', 'averageViewDuration', 'averageViewPercentage'])).map(shape), engaged: true }; }
      catch (e) {
        // 이 보고서가 engagedViews를 받지 않으면 그 숫자 없이 다시 — 그 밖의 오류(권한·API 꺼짐)는 그대로 알린다
        if (!/engagedViews|metric|not supported|invalid/i.test(String(e.message))) throw e;
        return { rows: (await run(['views', 'averageViewDuration', 'averageViewPercentage'])).map(shape), engaged: false };
      }
    },
  };
}

const hintFor = (msg) => (/has not been used|is disabled|accessNotConfigured/i.test(msg) ? ' — Google Cloud 콘솔에서 "YouTube Analytics API"(와 "YouTube Data API v3")를 사용 설정하세요'
  : /insufficient|scope|invalid_grant|unauthorized/i.test(msg) ? ' — npm run auth:youtube 를 다시 실행하세요' : '');

export async function fetchMetrics({ api = null, now = new Date() } = {}) {
  let channel, rep;
  try {
    api ??= await youtubeApi();
    channel = await api.listVideos();
    rep = await api.report();
  } catch (e) { const m = String(e.message ?? e); throw new Error(`유튜브 숫자를 받지 못했습니다: ${m}${hintFor(m)}`); }
  const history = readHistory();
  const m = mergeMetrics({ history, channel, rows: rep.rows, now });
  // 복구한 이력에 주소 채우기(딱 하나만 맞은 것만)
  if (Object.keys(m.matched_urls).length) {
    for (const v of history.videos) if (m.matched_urls[v.project_id] && !v.url) v.url = m.matched_urls[v.project_id];
    writeJsonAtomic(path.join(root(), 'channel', 'history.json'), history);
  }
  const out = { fetched_at: now.toISOString(), engaged_views_available: rep.engaged !== false, videos: m.videos, unmatched_history: m.unmatched_history, summary: m.summary };
  writeJsonAtomic(file(), out);
  return { videos: m.videos.length, matched: m.videos.filter((v) => v.project_id).length, unmatched_history: m.unmatched_history, summary: m.summary };
}

export function readMetrics() {
  return fs.existsSync(file()) ? readJson(file()) : { fetched_at: null, videos: [], unmatched_history: [], summary: null };
}

/** 직원용 요약: 영상 목록은 빼고 요약만 */
export function metricsSummary() {
  const m = readMetrics();
  if (!m.fetched_at || !m.summary) return { available: false, hint: '성과 숫자를 아직 받지 않았습니다. 대시보드 "성과" 탭의 [성과 새로 받기]로 받을 수 있습니다(직원은 받지 않는다). 숫자 없이 진행하세요.' };
  return { available: true, fetched_at: m.fetched_at, ...m.summary };
}

cliMain(import.meta.url, async ({ pos }) => {
  if (pos[0] === 'fetch') return fetchMetrics();
  if (pos[0] === 'summary') return metricsSummary();
  throw new Error('사용법: metrics.mjs fetch | summary');
});
