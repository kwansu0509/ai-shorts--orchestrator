import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function tempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shorts-'));
  process.env.SHORTS_ROOT = dir;
  process.env.SHORTS_ALLOW_MOCK = '1'; // 테스트는 무음 TTS·회색 그림으로 돈다(실제 제작에서는 mock이면 멈춤)
  return dir;
}

/** 샘플 프로젝트(바흐 미뉴에트)를 임시 루트에 복사하고 렌더 직전까지 도구를 실행한다 */
export async function prepareSampleProject(id = 'p1') {
  const repo = fileURLToPath(new URL('..', import.meta.url));
  const rootDir = tempRoot();
  fs.mkdirSync(path.join(rootDir, 'config'), { recursive: true });
  for (const f of ['tts.json', 'imagegen.json']) fs.copyFileSync(path.join(repo, 'config', f), path.join(rootDir, 'config', f));
  const dir = path.join(rootDir, 'projects', id);
  fs.cpSync(path.join(repo, 'tests/fixtures/sample-project'), dir, { recursive: true });
  const { renderScore } = await import('../tools/score-render.mjs');
  const { synthesize } = await import('../tools/synth.mjs');
  const { narrateProject } = await import('../tools/tts.mjs');
  const { generateProjectImages } = await import('../tools/imagegen.mjs');
  const { buildProjectEdit } = await import('../tools/edit.mjs');
  const xml = path.join(repo, 'assets/scores/samples/bach-minuet-g.musicxml');
  const sc = await renderScore(xml, { measures: '1-4', outDir: path.join(dir, '06_scores') });
  await synthesize(sc.midi, path.join(dir, '04_audio/minuet.wav'));
  await narrateProject(id);
  await generateProjectImages(id);
  buildProjectEdit(id);
  return { rootDir, dir, id };
}
