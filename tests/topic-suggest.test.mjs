// 주제 공급: 경쟁 채널에서 잘 된 영상 제목에서 곡을 알아보고, 아직 안 만든 곡을 후보로 올린다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const put = (root, rel, data) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(data)); };
const O = (channel, title, multiple) => ({ channel, title, multiple, views: multiple * 1000, url: `https://www.youtube.com/shorts/${encodeURIComponent(title).slice(0, 8)}` });

function seed() {
  const root = tempRoot();
  put(root, 'channel/niche-outliers.json', { updated_at: '2026-12-01T00:00:00Z', outliers: [
    O('A', '백조의 호수, 원래는 망한 발레였다', 9),
    O('B', '캉캉이 지옥 음악이라고?', 6),
    O('C', '차이콥스키 백조의 호수 결말', 4),
    O('A', '생상스 백조를 숨긴 이유', 5),
    O('B', '칼의 춤은 하룻밤에 썼다', 8),
    O('C', '오늘의 연습 브이로그', 7),
    O('C', '터키 행진곡이 터키가 아닌 이유', 3),
  ] });
  put(root, 'channel/history.json', { discarded: [], videos: [
    { project_id: 'restored-10-saint-saens-swan', composer: 'Camille Saint-Saëns', title: 'The Swan (Le cygne)', uploaded: true },
    { project_id: 'restored-12-mozart', composer: 'Wolfgang Amadeus Mozart', title: 'Rondo alla Turca', uploaded: true },
  ] });
  return root;
}

test('dictionary: every wishlist piece is in it with the same composer and title, keywords are unique', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(REPO, 'company/piece-dictionary.json'), 'utf8'));
  const wish = JSON.parse(fs.readFileSync(path.join(REPO, 'company/library-wishlist.json'), 'utf8'));
  for (const w of wish) {
    const d = dict.pieces.find((p) => p.ko === w.ko);
    assert.ok(d, `사전에 없음: ${w.ko}`);
    assert.equal(d.composer, w.composer); assert.equal(d.title, w.title);
  }
  const seen = new Map();
  for (const p of [...dict.pieces, ...dict.blocked]) {
    assert.ok(p.keywords.length, p.ko);
    for (const k of p.keywords) { const n = k.replace(/\s+/g, '').toLowerCase(); assert.ok(!seen.has(n), `열쇳말 중복: ${k} (${seen.get(n)} / ${p.ko})`); seen.set(n, p.ko); }
  }
  for (const b of dict.blocked) assert.ok(b.reason);
});

test('suggestTopics: recognizes pieces (longest keyword wins), groups evidence, separates made / blocked / unrecognized', async () => {
  seed();
  const { suggestTopics } = await import('../tools/topic-suggest.mjs');
  const r = suggestTopics();
  assert.equal(r.available, true);
  assert.deepEqual(r.candidates.map((c) => c.ko), ['차이콥스키 백조의 호수', '오펜바흐 캉캉']);
  const lake = r.candidates[0];
  assert.equal(lake.status, 'addable');
  assert.equal(lake.best_multiple, 9);
  assert.deepEqual(lake.evidence.map((e) => e.channel), ['A', 'C']);
  assert.equal(r.candidates[1].status, 'in_wishlist');
  assert.match(r.candidates[1].command, /library-fill\.mjs "오펜바흐 캉캉"/);
  assert.deepEqual(r.made.map((c) => c.ko).sort(), ['모차르트 터키 행진곡', '생상스 백조']);
  assert.equal(r.blocked.length, 1);
  assert.match(r.blocked[0].reason, /저작권/);
  assert.deepEqual(r.unrecognized.map((u) => u.title), ['오늘의 연습 브이로그']);
});

test('suggestTopics: without niche data it says so and still lists unmade wishlist pieces', async () => {
  tempRoot();
  const { suggestTopics } = await import('../tools/topic-suggest.mjs');
  const r = suggestTopics();
  assert.equal(r.available, false);
  assert.match(r.note, /niche-watch/);
  assert.deepEqual(r.candidates, []);
  assert.ok(r.wishlist_idle.some((w) => w.ko === '오펜바흐 캉캉'));
});

test('recordings: approved and pending counts come from the library', async () => {
  const root = seed();
  put(root, 'assets/recordings/catalog.json', [
    { id: 'a', composer: 'Jacques Offenbach', title: 'Can-can (Orpheus in the Underworld)', auto_collected: true, review: 'approved' },
    { id: 'b', composer: 'Jacques Offenbach', title: 'Can-can (Orpheus in the Underworld)', auto_collected: true },
  ]);
  const { suggestTopics } = await import('../tools/topic-suggest.mjs');
  const c = suggestTopics().candidates.find((x) => x.ko === '오펜바흐 캉캉');
  assert.equal(c.recordings_approved, 1);
  assert.equal(c.recordings_pending, 1);
});

test('addToWishlist: writes to channel/wishlist-extra.json (not the repo file) and library-fill sees it', async () => {
  const root = seed();
  const before = fs.readFileSync(path.join(REPO, 'company/library-wishlist.json'), 'utf8');
  const { addToWishlist, suggestTopics } = await import('../tools/topic-suggest.mjs');
  const r = addToWishlist({ ko: '차이콥스키 백조의 호수' });
  assert.equal(r.added.title, 'Swan Lake – Scene');
  assert.equal(fs.readFileSync(path.join(REPO, 'company/library-wishlist.json'), 'utf8'), before);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'channel/wishlist-extra.json'), 'utf8')).length, 1);
  const { loadWishlist } = await import('../tools/library-fill.mjs');
  assert.ok(loadWishlist().some((w) => w.ko === '차이콥스키 백조의 호수'));
  assert.equal(suggestTopics().candidates[0].status, 'in_wishlist');
  assert.throws(() => addToWishlist({ ko: '차이콥스키 백조의 호수' }), /이미/);
});

test('addToWishlist: refuses blocked and unknown pieces, accepts a complete manual entry', async () => {
  seed();
  const { addToWishlist } = await import('../tools/topic-suggest.mjs');
  assert.throws(() => addToWishlist({ ko: '하차투리안 칼의 춤' }), /저작권/);
  assert.throws(() => addToWishlist({ ko: '없는 곡', composer: 'Aram Khachaturian', title: 'Sabre Dance', query: 'x' }), /저작권/);
  assert.throws(() => addToWishlist({ ko: '없는 곡' }), /사전에 없/);
  assert.throws(() => addToWishlist({ ko: '손으로 넣은 곡', composer: 'X', title: '' }), /composer.*title|title/);
  const r = addToWishlist({ ko: '요한 슈트라우스 2세 피치카토 폴카', composer: 'Johann Strauss II', title: 'Pizzicato Polka', vocal: false });
  assert.equal(r.added.query, 'Johann Strauss II Pizzicato Polka');
  assert.match(r.note, /70년/);
});

test('dashboard: GET /api/topic-suggestions and POST /api/wishlist', async () => {
  seed();
  const { createDashboardServer } = await import('../dashboard/server.mjs');
  const server = createDashboardServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const s = await (await fetch(`${base}/api/topic-suggestions`)).json();
    assert.equal(s.candidates[0].ko, '차이콥스키 백조의 호수');
    const post = (body, headers = { 'X-Shorts': '1' }) => fetch(`${base}/api/wishlist`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    assert.equal((await post({ ko: '차이콥스키 백조의 호수' }, {})).status, 403);
    const ok = await post({ ko: '차이콥스키 백조의 호수' });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).ok, true);
    const bad = await post({ ko: '하차투리안 칼의 춤' });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /저작권/);
  } finally { server.closeAllConnections(); server.close(); }
});
