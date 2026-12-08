// 승인된 프로젝트를 YouTube Data API로 업로드한다 (대시보드 서버가 호출)
import fs from 'node:fs';
import path from 'node:path';
import { root, projectDir, readJson, writeJsonAtomic, cliMain, loadConfig } from './lib/paths.mjs';

const PRIVATE_NOTE = '미검증 API 프로젝트는 비공개로 고정됩니다 — 유튜브 스튜디오에서 공개로 전환하세요';

export function buildYoutubeRequest(metadata, config) {
  const yt = config.youtube ?? {};
  const description = /#Shorts\b/.test(metadata.description) ? metadata.description : `${metadata.description}\n\n#Shorts`;
  return {
    snippet: { title: metadata.title, description, tags: metadata.tags ?? [], categoryId: yt.category_id ?? '10', defaultLanguage: metadata.lang ?? 'ko' },
    status: { privacyStatus: yt.privacy ?? 'private', selfDeclaredMadeForKids: false },
  };
}

export async function uploadYoutube(projectId) {
  const { google } = await import('googleapis');
  const dir = projectDir(projectId);
  const credFile = path.join(root(), 'config/youtube-credentials.json');
  const tokenFile = path.join(root(), 'config/youtube-token.json');
  if (!fs.existsSync(credFile) || !fs.existsSync(tokenFile)) throw new Error('유튜브 인증이 없습니다 — README의 "유튜브 연결"을 따라 npm run auth:youtube 를 먼저 실행하세요');
  const cred = readJson(credFile);
  const c = cred.installed ?? cred.web;
  const auth = new google.auth.OAuth2(c.client_id, c.client_secret, 'http://127.0.0.1:4301/callback');
  auth.setCredentials(readJson(tokenFile));
  auth.on('tokens', (t) => writeJsonAtomic(tokenFile, { ...readJson(tokenFile), ...t }));
  const meta = readJson(path.join(dir, '09_metadata.json'));
  const config = loadConfig('upload');
  const video = path.join(dir, '07_render/final.mp4');
  if (!fs.existsSync(video)) throw new Error('07_render/final.mp4 없음');
  const yt = google.youtube({ version: 'v3', auth });
  const res = await yt.videos.insert({ part: ['snippet', 'status'], requestBody: buildYoutubeRequest(meta, config), media: { body: fs.createReadStream(video) } });
  const id = res.data.id;
  const privacy = res.data.status?.privacyStatus ?? config.youtube?.privacy ?? 'private';
  const out = { platform: 'youtube', video_id: id, url: `https://youtube.com/shorts/${id}`, privacy_status: privacy, uploaded_at: new Date().toISOString(), note: privacy === 'private' ? PRIVATE_NOTE : '' };
  return out;
}

cliMain(import.meta.url, async ({ pos }) => {
  if (!pos[0]) throw new Error('사용법: upload-youtube.mjs <projectId>');
  return uploadYoutube(pos[0]);
});
