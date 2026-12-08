// Instagram 릴스 업로드(PC 파일 직접 올리기)와 여러 플랫폼 업로드 묶음 테스트 — Meta 서버 대신 가짜 서버
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { tempRoot } from './helpers.mjs';

let server, base, calls, statusSeq;
before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, bytes: Buffer.concat(chunks).length });
      const json = (o, code = 200) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
      if (url.pathname.endsWith('/me')) return json({ user_id: '1789', username: 'classic_spoon' });
      if (url.pathname.endsWith('/1789/media') && req.method === 'POST') return json({ id: 'C123', uri: `${base}/ig-api-upload/v25.0/C123` });
      if (url.pathname.startsWith('/ig-api-upload/')) return json({ success: true });
      if (url.pathname.endsWith('/C123')) return json({ status_code: statusSeq.shift() ?? 'FINISHED', id: 'C123' });
      if (url.pathname.endsWith('/1789/media_publish')) return json({ id: 'M999' });
      if (url.pathname.endsWith('/M999')) return json({ permalink: 'https://www.instagram.com/reel/abc/' });
      if (url.pathname.endsWith('/refresh_access_token')) return json({ access_token: 'NEW', token_type: 'bearer', expires_in: 5184000 });
      json({ error: { message: 'unknown' } }, 404);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  process.env.IG_GRAPH_BASE = base;
  process.env.IG_RUPLOAD_BASE = base;
});
after(() => { delete process.env.IG_GRAPH_BASE; delete process.env.IG_RUPLOAD_BASE; server.closeAllConnections(); server.close(); });

function setup() {
  const root = tempRoot();
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config/upload.json'), JSON.stringify({ youtube: { enabled: false }, instagram: { enabled: true, api_version: 'v25.0', poll_interval_sec: 0.05, poll_timeout_sec: 5 } }));
  fs.writeFileSync(path.join(root, 'config/instagram-token.json'), JSON.stringify({ access_token: 'TOKEN', obtained_at: new Date().toISOString() }));
  const dir = path.join(root, 'projects', 'p1');
  fs.mkdirSync(path.join(dir, '07_render'), { recursive: true });
  fs.writeFileSync(path.join(dir, '07_render/final.mp4'), Buffer.alloc(4096, 1));
  fs.writeFileSync(path.join(dir, '09_metadata.json'), JSON.stringify({ title: '이 곡, 바흐가 안 썼습니다', description: '미뉴에트 G장조 이야기.\n음원: 자체 합성', tags: ['클래식', '바흐 미뉴에트', '피아노'], platforms: ['youtube', 'instagram'], ai_image_notice: true }));
  return { root, dir };
}

test('caption combines title, description and hashtags within 2200 chars', async () => {
  const { buildInstagramCaption } = await import('../tools/upload-instagram.mjs');
  const c = buildInstagramCaption({ title: '제목', description: '설명', tags: ['클래식', '바흐 미뉴에트'] });
  assert.match(c, /^제목\n\n설명/);
  assert.match(c, /#클래식 #바흐미뉴에트/);
  const long = buildInstagramCaption({ title: 't', description: 'x'.repeat(5000), tags: [] });
  assert.ok(long.length <= 2200);
});

test('reel upload: container → file bytes → wait FINISHED → publish → permalink', async () => {
  calls = []; statusSeq = ['IN_PROGRESS', 'IN_PROGRESS', 'FINISHED'];
  setup();
  const { uploadReel } = await import('../tools/upload-instagram.mjs');
  const r = await uploadReel('p1');
  assert.equal(r.media_id, 'M999');
  assert.equal(r.url, 'https://www.instagram.com/reel/abc/');
  const create = calls.find((c) => c.path.endsWith('/1789/media'));
  assert.equal(create.query.media_type, 'REELS');
  assert.equal(create.query.upload_type, 'resumable');
  assert.match(create.query.caption, /#클래식/);
  const up = calls.find((c) => c.path.startsWith('/ig-api-upload/'));
  assert.equal(up.headers.authorization, 'OAuth TOKEN');
  assert.equal(up.headers.offset, '0');
  assert.equal(up.headers.file_size, '4096');
  assert.equal(up.bytes, 4096);
  const pub = calls.find((c) => c.path.endsWith('/media_publish'));
  assert.equal(pub.query.creation_id, 'C123');
});

test('processing ERROR stops with a clear message', async () => {
  calls = []; statusSeq = ['ERROR'];
  setup();
  const { uploadReel } = await import('../tools/upload-instagram.mjs');
  await assert.rejects(uploadReel('p1'), /처리 실패.*ERROR/);
});

test('token older than 24h is refreshed and saved', async () => {
  calls = []; statusSeq = ['FINISHED'];
  const { root } = setup();
  const old = new Date(Date.now() - 3 * 86400e3).toISOString();
  fs.writeFileSync(path.join(root, 'config/instagram-token.json'), JSON.stringify({ access_token: 'OLD', obtained_at: old }));
  const { uploadReel } = await import('../tools/upload-instagram.mjs');
  await uploadReel('p1');
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'config/instagram-token.json'), 'utf8'));
  assert.equal(saved.access_token, 'NEW');
  assert.ok(calls.some((c) => c.path.endsWith('/refresh_access_token') && c.query.grant_type === 'ig_refresh_token'));
});

test('missing token gives setup guidance', async () => {
  const { root } = setup();
  fs.rmSync(path.join(root, 'config/instagram-token.json'));
  const { uploadReel } = await import('../tools/upload-instagram.mjs');
  await assert.rejects(uploadReel('p1'), /instagram-token\.json/);
});

test('upload.mjs uploads to enabled platforms, records each, and skips ones already done', async () => {
  calls = []; statusSeq = ['FINISHED'];
  const { root, dir } = setup();
  const { uploadAll } = await import('../tools/upload.mjs');
  const r1 = await uploadAll('p1');
  assert.equal(r1.ok, true);
  assert.equal(r1.platforms.instagram.status, 'done');
  assert.equal(r1.platforms.youtube, undefined); // youtube 꺼짐
  const saved = JSON.parse(fs.readFileSync(path.join(dir, '09_upload.json'), 'utf8'));
  assert.equal(saved.platforms.instagram.url, 'https://www.instagram.com/reel/abc/');
  assert.equal(saved.url, 'https://www.instagram.com/reel/abc/');
  calls = [];
  const r2 = await uploadAll('p1');
  assert.equal(r2.platforms.instagram.status, 'done');
  assert.equal(calls.length, 0, 'already uploaded → no second post');
});

test('upload.mjs reports failure per platform without losing successes', async () => {
  calls = []; statusSeq = ['ERROR'];
  const { root, dir } = setup();
  const { uploadAll } = await import('../tools/upload.mjs');
  const r = await uploadAll('p1');
  assert.equal(r.ok, false);
  assert.equal(r.platforms.instagram.status, 'failed');
  assert.match(r.platforms.instagram.error, /ERROR/);
});

test('auth-instagram saves the token and verifies the account', async () => {
  const { root } = setup();
  fs.rmSync(path.join(root, 'config/instagram-token.json'));
  const { saveInstagramToken } = await import('../tools/auth-instagram.mjs');
  const r = await saveInstagramToken('PASTED_TOKEN');
  assert.equal(r.username, 'classic_spoon');
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'config/instagram-token.json'), 'utf8'));
  assert.equal(saved.access_token, 'PASTED_TOKEN');
  assert.ok(saved.obtained_at);
  const conf = JSON.parse(fs.readFileSync(path.join(root, 'config/upload.json'), 'utf8'));
  assert.equal(conf.instagram.enabled, true);
});
