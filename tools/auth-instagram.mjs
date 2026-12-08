// 인스타그램 토큰 저장 + 계정 확인. Meta 앱 대시보드에서 발급한 토큰을 붙여 넣는다.
//   node tools/auth-instagram.mjs --token <토큰>
import path from 'node:path';
import { root, writeJsonAtomic, cliMain, loadConfig, writeLocalConfig } from './lib/paths.mjs';

const GRAPH = () => process.env.IG_GRAPH_BASE || 'https://graph.instagram.com';

export async function saveInstagramToken(token) {
  const t = String(token ?? '').trim();
  if (!t) throw new Error('사용법: node tools/auth-instagram.mjs --token <토큰>');
  const conf = loadConfig('upload');
  const ver = conf.instagram?.api_version ?? 'v25.0';
  const u = new URL(`${GRAPH()}/${ver}/me`);
  u.searchParams.set('fields', 'user_id,username,account_type');
  u.searchParams.set('access_token', t);
  const res = await fetch(u);
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(`토큰 확인 실패: ${j.error?.message ?? `HTTP ${res.status}`} — 토큰을 다시 복사했는지, 계정이 비즈니스/크리에이터인지 확인하세요`);
  writeJsonAtomic(path.join(root(), 'config/instagram-token.json'), { access_token: t, obtained_at: new Date().toISOString(), username: j.username ?? null, user_id: j.user_id ?? j.id ?? null });
  conf.instagram = { ...(conf.instagram ?? {}), enabled: true };
  writeLocalConfig('upload', conf); // 개인 설정(config/upload.local.json)에 저장 — git pull이 덮어쓰지 않게
  return { username: j.username ?? null, account_type: j.account_type ?? null, saved: 'config/instagram-token.json', instagram_enabled: true };
}

cliMain(import.meta.url, async ({ opts }) => saveInstagramToken(opts.token));
