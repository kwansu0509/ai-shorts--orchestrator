// 잘 된 영상 찾기(niche-watch): 채널별 중앙값 대비 몇 배인지로 순위
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const FAKE = fileURLToPath(new URL('./fixtures/fake-ytdlp.mjs', import.meta.url));
const channels = [{ name: 'A', handle: '@a' }, { name: 'B', handle: '@b' }, { name: 'Thin', handle: '@thin' }, { name: '한글', handle: '@한글' }, { name: 'Gone', handle: '@gone' }];

test('outliers are ranked by multiple over each channel median', async () => {
  tempRoot();
  const { watchNiche } = await import('../tools/niche-watch.mjs');
  const r = await watchNiche({ channels, ytdlp: [process.execPath, FAKE], min: 2 });
  assert.deepEqual(r.outliers.map((o) => o.channel), ['A', '한글']);
  assert.ok(Math.abs(r.outliers[0].multiple - 1000 / 107.5) < 0.05, String(r.outliers[0].multiple));
  assert.equal(r.outliers[0].url, 'https://www.youtube.com/shorts/@a-4');
  assert.deepEqual(r.skipped.map((s) => s.channel).sort(), ['Gone', 'Thin']);
  assert.match(r.skipped.find((s) => s.channel === 'Thin').reason, /4개 미만/);
});

test('results are saved for the topic planner and reused while fresh', async () => {
  const root = tempRoot();
  const { watchNiche, readNiche } = await import('../tools/niche-watch.mjs');
  await watchNiche({ channels, ytdlp: [process.execPath, FAKE], min: 2 });
  const saved = readNiche();
  assert.equal(saved.outliers.length, 2);
  assert.ok(fs.existsSync(path.join(root, 'channel/niche-outliers.json')));
  const again = await watchNiche({ channels, ytdlp: ['does-not-exist'], min: 2, maxAgeDays: 7 });
  assert.equal(again.cached, true);
});

test('Korean handles are URL-encoded in the Shorts tab URL', async () => {
  const { shortsUrl } = await import('../tools/niche-watch.mjs');
  assert.equal(shortsUrl('@예시클래식'), `https://www.youtube.com/@${encodeURIComponent('예시클래식')}/shorts`);
});

test('missing yt-dlp gives install guidance', async () => {
  tempRoot();
  const { watchNiche } = await import('../tools/niche-watch.mjs');
  await assert.rejects(watchNiche({ channels, ytdlp: ['definitely-not-a-program-xyz'], min: 2 }), /yt-dlp.*winget install --id yt-dlp\.yt-dlp/s);
});

test('Korean titles replace translated ones; views still come from the default listing', async () => {
  tempRoot();
  const { watchNiche } = await import('../tools/niche-watch.mjs');
  const r = await watchNiche({ channels, ytdlp: [process.execPath, FAKE], min: 2 });
  assert.equal(r.outliers[0].title, '@a 한글 제목 4');
  assert.equal(r.outliers[0].title_original, '@a English title 4');
  assert.equal(r.outliers[0].views, 1000);
});

test('if the Korean-title request fails, ranking still works with original titles and says so', async () => {
  tempRoot();
  const { watchNiche } = await import('../tools/niche-watch.mjs');
  const r = await watchNiche({ channels: [{ name: 'NoKr', handle: '@nokr' }], ytdlp: [process.execPath, FAKE], min: 2 });
  assert.equal(r.outliers.length, 1);
  assert.equal(r.outliers[0].title, '@nokr English title 4');
  assert.deepEqual(r.title_fallback, ['NoKr']);
});

test('at most 2 outliers per channel so one channel cannot fill the list', async () => {
  tempRoot();
  const { watchNiche } = await import('../tools/niche-watch.mjs');
  const r = await watchNiche({ channels: [{ name: 'Many', handle: '@many' }, ...channels], ytdlp: [process.execPath, FAKE], min: 2 });
  assert.equal(r.outliers.filter((o) => o.channel === 'Many').length, 2);
  assert.deepEqual(r.outliers.filter((o) => o.channel === 'Many').map((o) => o.views), [100, 90]);
  const wide = await watchNiche({ channels: [{ name: 'Many', handle: '@many' }], ytdlp: [process.execPath, FAKE], min: 2, perChannel: 5 });
  assert.equal(wide.outliers.length, 3);
});

test('company channel list holds example channels with @handles', () => {
  const list = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../company/niche-channels.json', import.meta.url)), 'utf8'));
  assert.ok(list.length >= 1); // 예시 2곳 — 자기 채널로 바꿔 쓴다
  for (const c of list) { assert.ok(c.name); assert.match(c.handle, /^@/); }
});
