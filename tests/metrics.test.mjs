// 성과 되먹임: 유튜브 숫자를 영상 이력과 맞추고, 템플릿별 평균과 상·하위 영상을 뽑는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const NOW = new Date('2026-12-10T00:00:00Z');
const put = (root, rel, data) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data)); };

const HISTORY = () => ({ discarded: [], videos: [
  { project_id: 'restored-02-mozart-rondo-alla-turca', composer: 'Wolfgang Amadeus Mozart', title: 'Rondo alla Turca', angle: '왜 하필 터키 행진곡일까', template_version: 'v2-hook', uploaded: true, url: null, restored: true },
  { project_id: 'restored-01-beethoven-fur-elise', composer: 'Ludwig van Beethoven', title: 'Für Elise', angle: null, template_version: null, uploaded: true, url: null, restored: true },
  { project_id: 'restored-03-chopin-nocturne', composer: 'Frédéric Chopin', title: 'Nocturne Op. 9 No. 2', angle: null, template_version: null, uploaded: true, url: null, restored: true },
  { project_id: 'p-bolero', composer: 'Maurice Ravel', title: 'Boléro', angle: '왜 안 지루할까', hook: '같은 멜로디만 반복?', template_version: 'v2-hook', uploaded: true, url: 'https://youtube.com/shorts/BOL' },
  { project_id: 'p-not-uploaded', composer: 'X', title: 'Y', uploaded: false, url: null },
] });
const CHANNEL = [
  { video_id: 'TUR', title: '터키 행진곡, 왜 "터키"일까? #shorts', published_at: '2026-11-29T10:00:00Z' },
  { video_id: 'WIN', title: '엘리제를 위하여, 이 곡의 진짜 주인은? #shorts', published_at: '2026-11-20T10:00:00Z' },
  { video_id: 'BOL', title: '볼레로 — 같은 멜로디만 반복?', published_at: '2026-12-05T10:00:00Z' },
  { video_id: 'NEW', title: '방금 올린 영상', published_at: '2026-12-09T12:00:00Z' },
  { video_id: 'OLD', title: '회사 이전에 올린 영상', published_at: '2026-10-01T10:00:00Z' },
];
const ROWS = [
  { video_id: 'TUR', views: 1000, engaged_views: 400, avg_view_pct: 80, avg_view_sec: 30 },
  { video_id: 'WIN', views: 2000, engaged_views: 500, avg_view_pct: 60, avg_view_sec: 25 },
  { video_id: 'BOL', views: 500, engaged_views: 150, avg_view_pct: 70, avg_view_sec: 28 },
  { video_id: 'NEW', views: 10, engaged_views: 9, avg_view_pct: 90, avg_view_sec: 35 },
  { video_id: 'OLD', views: 300, engaged_views: 30, avg_view_pct: 20, avg_view_sec: 8 },
];

test('mergeMetrics: matches by url and by restored keywords, computes stay ratio, flags the rest', async () => {
  const { mergeMetrics } = await import('../tools/metrics.mjs');
  const m = mergeMetrics({ history: HISTORY(), channel: CHANNEL, rows: ROWS, now: NOW });
  const by = Object.fromEntries(m.videos.map((v) => [v.video_id, v]));
  assert.equal(by.TUR.project_id, 'restored-02-mozart-rondo-alla-turca');
  assert.equal(by.WIN.project_id, 'restored-01-beethoven-fur-elise');
  assert.equal(by.BOL.project_id, 'p-bolero');
  assert.equal(by.OLD.project_id, null); // 이력에 없는 영상
  assert.equal(by.TUR.stay_ratio, 0.4);
  assert.equal(by.WIN.stay_ratio, 0.25);
  assert.equal(by.NEW.too_new, true); // 48시간이 안 지남
  assert.deepEqual(m.unmatched_history.map((u) => u.project_id), ['restored-03-chopin-nocturne']); // 채널에서 못 찾음
  assert.deepEqual(m.matched_urls, { 'restored-02-mozart-rondo-alla-turca': 'https://youtube.com/shorts/TUR', 'restored-01-beethoven-fur-elise': 'https://youtube.com/shorts/WIN' });
});

test('mergeMetrics: summary by template (48h+ only), baseline and target, top and bottom', async () => {
  const { mergeMetrics } = await import('../tools/metrics.mjs');
  const m = mergeMetrics({ history: HISTORY(), channel: CHANNEL, rows: ROWS, now: NOW });
  const s = m.summary;
  assert.equal(s.baseline, 0.30);
  assert.equal(s.target, 0.40);
  assert.equal(s.by_template['v2-hook'].n, 2);
  assert.equal(s.by_template['v2-hook'].stay_ratio_avg, 0.35); // (0.4 + 0.3) / 2
  assert.equal(s.by_template['이전'].n, 1);
  assert.equal(s.by_template['이전'].stay_ratio_avg, 0.25);
  assert.equal(s.top[0].video_id, 'TUR');
  assert.equal(s.bottom[0].video_id, 'WIN');
  assert.ok(!s.top.some((v) => v.video_id === 'NEW' || v.video_id === 'OLD')); // 너무 새 영상·이력 밖 영상은 순위에서 뺀다
  assert.match(s.caution, /참고/); // 영상 수가 적으면 단정하지 말라는 경고
});

test('mergeMetrics: ambiguous keyword match is left unmatched, never guessed', async () => {
  const { mergeMetrics } = await import('../tools/metrics.mjs');
  const channel = [...CHANNEL, { video_id: 'WIN2', title: '겨울 2악장', published_at: '2026-11-21T10:00:00Z' }];
  const m = mergeMetrics({ history: HISTORY(), channel, rows: ROWS, now: NOW });
  assert.ok(m.unmatched_history.some((u) => u.project_id === 'restored-01-vivaldi-winter' && /2개/.test(u.reason)));
  assert.equal(m.videos.find((v) => v.video_id === 'WIN').project_id, null);
});

test('mergeMetrics: without engaged views it ranks by average view percentage and says so', async () => {
  const { mergeMetrics } = await import('../tools/metrics.mjs');
  const rows = ROWS.map(({ engaged_views, ...r }) => r);
  const m = mergeMetrics({ history: HISTORY(), channel: CHANNEL, rows, now: NOW });
  assert.equal(m.videos.find((v) => v.video_id === 'TUR').stay_ratio, null);
  assert.equal(m.summary.rank_by, 'avg_view_pct');
  assert.equal(m.summary.top[0].video_id, 'TUR');
});

test('assertScopes: old upload-only token gets a clear re-login message', async () => {
  const { assertScopes, SCOPES } = await import('../tools/lib/youtube-auth.mjs');
  assert.equal(SCOPES.length, 3);
  assert.throws(() => assertScopes({ scope: 'https://www.googleapis.com/auth/youtube.upload' }), /npm run auth:youtube/);
  assert.doesNotThrow(() => assertScopes({ scope: SCOPES.join(' ') }));
});

test('fetchMetrics: writes channel/metrics.json and fills restored urls in history', async () => {
  const root = tempRoot();
  put(root, 'channel/history.json', HISTORY());
  const { fetchMetrics, readMetrics, metricsSummary } = await import('../tools/metrics.mjs');
  const api = { listVideos: async () => CHANNEL, report: async () => ({ rows: ROWS, engaged: true }) };
  const r = await fetchMetrics({ api, now: NOW });
  assert.equal(r.videos, 5);
  assert.equal(r.matched, 3);
  const saved = readMetrics();
  assert.equal(saved.videos.length, 5);
  assert.equal(saved.fetched_at, NOW.toISOString());
  const h = JSON.parse(fs.readFileSync(path.join(root, 'channel/history.json'), 'utf8'));
  assert.equal(h.videos.find((v) => v.project_id === 'restored-01-vivaldi-winter').url, 'https://youtube.com/shorts/WIN');
  assert.equal(h.videos.find((v) => v.project_id === 'p-bolero').url, 'https://youtube.com/shorts/BOL');
  const s = metricsSummary();
  assert.equal(s.available, true);
  assert.equal(s.top[0].angle, '왜 터키 행진곡일까');
  assert.ok(!('videos' in s)); // 직원에게는 요약만
});

test('metricsSummary: no data yet → available false with how to get it', async () => {
  tempRoot();
  const { metricsSummary } = await import('../tools/metrics.mjs');
  const s = metricsSummary();
  assert.equal(s.available, false);
  assert.match(s.hint, /성과/);
});

test('dashboard: GET /api/metrics and POST /api/metrics/refresh (injected api); errors are reported', async () => {
  const root = tempRoot();
  put(root, 'channel/history.json', HISTORY());
  const { createDashboardServer } = await import('../dashboard/server.mjs');
  let fail = false;
  const api = { listVideos: async () => { if (fail) throw new Error('권한 부족'); return CHANNEL; }, report: async () => ({ rows: ROWS, engaged: true }) };
  const server = createDashboardServer({ metricsApi: api });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.deepEqual((await (await fetch(`${base}/api/metrics`)).json()).videos, []);
    const r = await fetch(`${base}/api/metrics/refresh`, { method: 'POST', headers: { 'X-Shorts': '1' } });
    assert.equal(r.status, 200);
    assert.equal((await (await fetch(`${base}/api/metrics`)).json()).videos.length, 5);
    fail = true;
    const r2 = await fetch(`${base}/api/metrics/refresh`, { method: 'POST', headers: { 'X-Shorts': '1' } });
    assert.equal(r2.status, 502);
    assert.match((await r2.json()).error, /권한 부족/);
  } finally { server.closeAllConnections(); server.close(); }
});

test('agents may read the summary but not fetch; planner and writer are told to use it', () => {
  const s = JSON.parse(fs.readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8'));
  for (const d of ['Bash(node tools/metrics.mjs fetch*)', 'Bash(node ./tools/metrics.mjs fetch*)']) assert.ok(s.permissions.deny.includes(d), d);
  for (const f of ['01-topic-planner.md', '02-script-writer.md'])
    assert.match(fs.readFileSync(path.join(REPO, '.claude/agents', f), 'utf8'), /metrics\.mjs summary/, f);
});
