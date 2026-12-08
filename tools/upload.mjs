// 승인된 영상을 켜져 있는 모든 플랫폼(YouTube, Instagram)에 올린다. 대시보드 [업로드 승인]이 호출.
// 이미 올라간 플랫폼은 다시 올리지 않는다(재시도해도 중복 게시 없음).
import fs from 'node:fs';
import path from 'node:path';
import { root, projectDir, readJson, writeJsonAtomic, cliMain, loadConfig } from './lib/paths.mjs';

const UPLOADERS = {
  youtube: async (id) => (await import('./upload-youtube.mjs')).uploadYoutube(id),
  instagram: async (id) => (await import('./upload-instagram.mjs')).uploadReel(id),
};

export function enabledPlatforms(projectId) {
  const conf = loadConfig('upload');
  const meta = readJson(path.join(projectDir(projectId), '09_metadata.json'));
  const wanted = meta.platforms ?? ['youtube'];
  return Object.keys(UPLOADERS).filter((p) => wanted.includes(p) && conf[p]?.enabled !== false && (p !== 'instagram' || conf.instagram?.enabled === true));
}

export async function uploadAll(projectId) {
  const file = path.join(projectDir(projectId), '09_upload.json');
  const prev = fs.existsSync(file) ? readJson(file) : {};
  const platforms = { ...(prev.platforms ?? {}) };
  for (const p of enabledPlatforms(projectId)) {
    if (platforms[p]?.status === 'done') continue; // 이미 올라감
    try {
      platforms[p] = { status: 'done', ...(await UPLOADERS[p](projectId)) };
    } catch (e) {
      platforms[p] = { status: 'failed', error: String(e.message), at: new Date().toISOString() };
    }
    writeJsonAtomic(file, summarize(platforms));
  }
  const out = summarize(platforms);
  writeJsonAtomic(file, out);
  return out;
}

function summarize(platforms) {
  const done = Object.values(platforms).filter((x) => x.status === 'done');
  const failed = Object.entries(platforms).filter(([, x]) => x.status === 'failed');
  const yt = platforms.youtube?.status === 'done' ? platforms.youtube : null;
  return {
    ok: failed.length === 0 && done.length > 0,
    platforms,
    url: yt?.url ?? done[0]?.url ?? null,
    privacy_status: yt?.privacy_status ?? null,
    note: [yt?.note, ...failed.map(([p, x]) => `${p} 실패: ${x.error}`)].filter(Boolean).join(' / '),
    uploaded_at: new Date().toISOString(),
  };
}

cliMain(import.meta.url, async ({ pos }) => {
  if (!pos[0]) throw new Error('사용법: upload.mjs <projectId>');
  const r = await uploadAll(pos[0]);
  if (!r.ok) throw new Error(r.note || '업로드할 플랫폼이 없습니다(config/upload.json 확인)');
  return r;
});
