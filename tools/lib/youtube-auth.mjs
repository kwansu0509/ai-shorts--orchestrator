// 유튜브 로그인 공통: 권한 범위와 인증 객체
import fs from 'node:fs';
import path from 'node:path';
import { root, readJson, writeJsonAtomic } from './paths.mjs';

// 업로드 + 읽기 전용 2개(채널 영상 목록, 분석 숫자). 읽기 권한은 성과 탭(tools/metrics.mjs)에서만 쓴다
export const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

/** 저장된 로그인에 필요한 권한이 다 있는지. 예전(업로드만) 로그인이라면 다시 로그인하라고 알려 준다 */
export function assertScopes(token, need = SCOPES) {
  const have = String(token?.scope ?? '').split(/\s+/);
  const missing = need.filter((s) => !have.includes(s));
  if (missing.length) throw new Error(`유튜브 로그인에 읽기 권한이 없습니다 — npm run auth:youtube 를 다시 실행하세요 (없는 권한: ${missing.map((s) => s.split('/').pop()).join(', ')})`);
}

export const credFile = () => path.join(root(), 'config/youtube-credentials.json');
export const tokenFile = () => path.join(root(), 'config/youtube-token.json');

/** 저장된 로그인으로 OAuth 객체를 만든다(토큰이 갱신되면 파일에 반영) */
export async function youtubeAuth({ need = null } = {}) {
  const { google } = await import('googleapis');
  if (!fs.existsSync(credFile()) || !fs.existsSync(tokenFile())) throw new Error('유튜브 인증이 없습니다 — README의 "유튜브 연결"을 따라 npm run auth:youtube 를 먼저 실행하세요');
  const cred = readJson(credFile());
  const c = cred.installed ?? cred.web;
  const auth = new google.auth.OAuth2(c.client_id, c.client_secret, 'http://127.0.0.1:4301/callback');
  const token = readJson(tokenFile());
  if (need) assertScopes(token, need);
  auth.setCredentials(token);
  auth.on('tokens', (t) => writeJsonAtomic(tokenFile(), { ...readJson(tokenFile()), ...t }));
  return { google, auth };
}
