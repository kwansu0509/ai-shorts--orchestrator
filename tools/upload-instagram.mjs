// 인스타그램 릴스 업로드 — Instagram API with Instagram Login, PC 파일을 바로 올리는 resumable 방식
// 흐름(Meta 문서 기준): ① 컨테이너 만들기(media_type=REELS, upload_type=resumable) → ② rupload 서버로 파일 전송
//                      → ③ status_code가 FINISHED 될 때까지 대기 → ④ media_publish → ⑤ permalink 조회
import fs from 'node:fs';
import path from 'node:path';
import { root, projectDir, readJson, writeJsonAtomic, cliMain, loadConfig } from './lib/paths.mjs';

const GRAPH = () => process.env.IG_GRAPH_BASE || 'https://graph.instagram.com';
const RUPLOAD = () => process.env.IG_RUPLOAD_BASE || 'https://rupload.facebook.com';
const tokenFile = () => path.join(root(), 'config/instagram-token.json');
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

export function buildInstagramCaption(meta) {
  const tags = (meta.tags ?? []).map((t) => `#${String(t).replace(/[\s#]+/g, '')}`).filter((t) => t.length > 1).join(' ');
  let body = `${meta.title}\n\n${meta.description ?? ''}`.trim();
  const tail = tags ? `\n\n${tags}` : '';
  if (body.length + tail.length > 2200) body = `${body.slice(0, 2200 - tail.length - 1)}…`;
  return body + tail;
}

async function call(method, url, params = {}, { headers = {}, body } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v));
  const res = await fetch(u, { method, headers, body });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok || json.error) {
    const msg = json.error?.message ?? text.slice(0, 300);
    throw new Error(`인스타그램 API 오류 (HTTP ${res.status}): ${msg}`);
  }
  return json;
}

/** 토큰 읽기 + 24시간 지났으면 갱신(갱신하면 다시 60일 유효) */
async function getToken(ver) {
  if (!fs.existsSync(tokenFile())) {
    throw new Error('인스타그램 연결이 없습니다 — README "인스타그램 연결"대로 토큰을 config/instagram-token.json 에 저장하세요');
  }
  const t = readJson(tokenFile());
  if (!t.access_token) throw new Error('config/instagram-token.json 에 access_token 이 없습니다');
  const age = Date.now() - new Date(t.obtained_at ?? 0).getTime();
  if (age > 24 * 3600e3) {
    try {
      const r = await call('GET', `${GRAPH()}/refresh_access_token`, { grant_type: 'ig_refresh_token', access_token: t.access_token });
      const saved = { ...t, access_token: r.access_token, expires_in: r.expires_in, obtained_at: new Date().toISOString() };
      writeJsonAtomic(tokenFile(), saved);
      return saved.access_token;
    } catch (e) {
      // 갱신 실패해도(60일 안이면) 기존 토큰으로 시도
      process.stderr.write(`[instagram] 토큰 갱신 실패, 기존 토큰 사용: ${e.message}\n`);
    }
  }
  return t.access_token;
}

export async function uploadReel(projectId) {
  const dir = projectDir(projectId);
  const conf = loadConfig('upload').instagram ?? {};
  const ver = conf.api_version ?? 'v25.0';
  const token = await getToken(ver);
  const video = path.join(dir, '07_render/final.mp4');
  if (!fs.existsSync(video)) throw new Error('07_render/final.mp4 없음');
  const meta = readJson(path.join(dir, '09_metadata.json'));

  const me = await call('GET', `${GRAPH()}/${ver}/me`, { fields: 'user_id,username', access_token: token });
  const igId = me.user_id ?? me.id;

  const container = await call('POST', `${GRAPH()}/${ver}/${igId}/media`, {
    media_type: 'REELS', upload_type: 'resumable', caption: buildInstagramCaption(meta), share_to_feed: conf.share_to_feed ?? true, access_token: token,
  });
  const data = fs.readFileSync(video);
  const uploadUrl = container.uri ?? `${RUPLOAD()}/ig-api-upload/${ver}/${container.id}`;
  await call('POST', uploadUrl, {}, { headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(data.length) }, body: data });

  const interval = conf.poll_interval_sec ?? 5;
  const deadline = Date.now() + (conf.poll_timeout_sec ?? 600) * 1000;
  for (;;) {
    const s = await call('GET', `${GRAPH()}/${ver}/${container.id}`, { fields: 'status_code,status', access_token: token });
    if (s.status_code === 'FINISHED') break;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error(`인스타그램 영상 처리 실패: ${s.status_code}${s.status ? ` (${s.status})` : ''}`);
    if (Date.now() > deadline) throw new Error('인스타그램 영상 처리 시간 초과');
    await sleep(interval);
  }
  const pub = await call('POST', `${GRAPH()}/${ver}/${igId}/media_publish`, { creation_id: container.id, access_token: token });
  let url = null;
  try { url = (await call('GET', `${GRAPH()}/${ver}/${pub.id}`, { fields: 'permalink', access_token: token })).permalink ?? null; } catch {}
  return { platform: 'instagram', media_id: pub.id, url, username: me.username ?? null, uploaded_at: new Date().toISOString() };
}

cliMain(import.meta.url, async ({ pos }) => {
  if (!pos[0]) throw new Error('사용법: upload-instagram.mjs <projectId>');
  return uploadReel(pos[0]);
});
