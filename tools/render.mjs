// 07_edit.json을 Remotion으로 렌더해 07_render/final.mp4와 preview.jpg를 만든다
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { bundle } from '@remotion/bundler';
import { selectComposition, renderMedia, renderStill } from '@remotion/renderer';
import { REPO_DIR, projectDir, readJson, cliMain } from './lib/paths.mjs';
import { normalizeLoudness } from './loudness.mjs';

const ENTRY = path.join(REPO_DIR, 'video/src/index.ts');

function probe(file) {
  const v = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim().split(',');
  const d = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
  return { width: Number(v[0]), height: Number(v[1]), duration_sec: d };
}

export async function renderProject(projectId, { onProgress } = {}) {
  const dir = projectDir(projectId);
  const spec = readJson(path.join(dir, '07_edit.json'));
  const browserExecutable = process.env.SHORTS_BROWSER || null;
  const serveUrl = await bundle({ entryPoint: ENTRY, publicDir: dir });
  const inputProps = { spec };
  const common = { serveUrl, inputProps, browserExecutable, chromiumOptions: { gl: 'swangle' }, logLevel: 'error' };
  const composition = await selectComposition({ ...common, id: 'Short' });
  const outDir = path.join(dir, '07_render');
  fs.mkdirSync(outDir, { recursive: true });
  const raw = path.join(outDir, 'raw.mp4');
  const out = path.join(outDir, 'final.mp4');
  await renderMedia({ ...common, composition, codec: 'h264', outputLocation: raw, onProgress: onProgress ? ({ progress }) => onProgress(progress) : undefined });
  // 소리를 유튜브 권장 음량(약 -14 LUFS)으로 맞춘다
  const loudness = normalizeLoudness(raw, out);
  fs.rmSync(raw, { force: true });
  const preview = path.join(outDir, 'preview.jpg');
  await renderStill({ ...common, composition, output: preview, frame: Math.min(15, composition.durationInFrames - 1), imageFormat: 'jpeg' });
  return { out, preview, loudness, ...probe(out) };
}

cliMain(import.meta.url, async ({ pos }) => {
  if (!pos[0]) throw new Error('사용법: render.mjs <projectId>');
  return renderProject(pos[0]);
});
