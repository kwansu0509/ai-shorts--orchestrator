// 장면 이미지 생성. 엔진: mock | codex (config/imagegen.json)
// 주의: Codex CLI의 비대화형(`codex exec`) 이미지 생성은 커뮤니티 문서로만 확인됨 [추정].
//       PC에서 처음 연결할 때 `node tools/imagegen.mjs --test "a violin"`으로 반드시 시험할 것.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { spawnProgram, killTree } from './lib/proc.mjs';
import { root, projectDir, readJson, writeJsonAtomic, cliMain, loadConfig } from './lib/paths.mjs';

// $imagegen: Codex의 내장 이미지 생성 도구를 쓰게 하는 키워드(커뮤니티 문서 기준)
const INSTRUCTION = (prompt, hasRef = false) =>
  `$imagegen Use your built-in image generation tool to create exactly one image. Vertical 1080x1920 (9:16). ` +
  (hasRef ? 'Use the attached reference image as the exact character design: keep the same character, face, colors, outfit and drawing style; only change the pose and expression. ' : '') +
  `Save it as out.png in the current directory. Do not create other files. Prompt: ${prompt}`;

/** dir 아래(하위 폴더 포함)에서 since 이후에 생긴 가장 새 PNG */
function newestPng(dir, since = 0) {
  if (!fs.existsSync(dir)) return null;
  let best = null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || !e.name.toLowerCase().endsWith('.png')) continue;
    const f = path.join(e.parentPath ?? e.path, e.name);
    const t = fs.statSync(f).mtimeMs;
    if (t >= since && (!best || t > best.t)) best = { f, t };
  }
  return best?.f ?? null;
}

// Codex는 생성한 이미지를 ~/.codex/generated_images/<스레드>/ 에 저장한다(커뮤니티 문서 기준)
const codexImagesDir = () => path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'generated_images');

export async function generateImage(prompt, outFile, config, { refImages = [] } = {}) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  if (config.engine === 'mock') {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x444444:s=1080x1920', '-frames:v', '1', outFile]);
    return { file: outFile, engine: 'mock' };
  }
  if (config.engine !== 'codex') throw new Error(`알 수 없는 이미지 엔진: ${config.engine}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-img-'));
  const bin = config.codex_bin ?? 'codex';
  const extra = config.codex_extra_args ?? ['--sandbox', 'workspace-write'];
  const refs = refImages.flatMap((r) => ['-i', path.resolve(r)]); // 기준 그림(같은 캐릭터 유지용)
  // -i 는 뒤에 오는 값을 모두 그림 파일로 받으므로, 지시 문장을 먼저 두고 그림 첨부는 맨 뒤에 둔다
  const args = [...(config.codex_args_prefix ?? []), 'exec', '--skip-git-repo-check', ...extra, '-C', tmp, INSTRUCTION(prompt, refImages.length > 0), ...refs];
  const started = Date.now() - 1000;
  await new Promise((resolve, reject) => {
    const p = spawnProgram(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(`codex 실행 실패: ${e.message} (설치·로그인 확인: npm i -g @openai/codex, codex login)`)); });
    const timer = setTimeout(() => { killTree(p); reject(new Error(`이미지 생성 시간 초과 (${config.timeout_sec ?? 300}s)`)); }, (config.timeout_sec ?? 300) * 1000);
    p.on('exit', (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`codex 종료 코드 ${code}: ${err.slice(-300)}`)); });
  });
  const png = fs.existsSync(path.join(tmp, 'out.png')) ? path.join(tmp, 'out.png') : newestPng(tmp) ?? newestPng(codexImagesDir(), started);
  if (!png) throw new Error(`이미지가 생성되지 않음 — codex가 PNG 파일을 만들지 않았습니다 (작업 폴더와 ${codexImagesDir()} 모두 확인함). ChatGPT 요금제가 이미지 생성을 지원하는지, codex login이 되어 있는지 확인하세요`);
  fs.copyFileSync(png, outFile);
  fs.rmSync(tmp, { recursive: true, force: true });
  return { file: outFile, engine: 'codex' };
}

export async function generateProjectImages(projectId) {
  const dir = projectDir(projectId);
  const config = loadConfig('imagegen');
  if (config.engine === 'mock' && process.env.SHORTS_ALLOW_MOCK !== '1' && !config.allow_mock) {
    throw new Error('이미지가 mock(회색 테스트 그림)입니다 — 실제 제작을 멈춥니다. PowerShell에서 copy config\\imagegen.codex.example.json config\\imagegen.local.json 후 node tools/imagegen.mjs --test "harpsichord"로 Codex 연결을 확인하세요');
  }
  const file = path.join(dir, '06_visuals.json');
  const visuals = readJson(file);
  const made = [];
  const fallbacks = [];
  for (const sc of visuals.scenes) {
    // 첫 장면 훅(hook)의 배경 그림: 실패해도 영상이 멈추지 않게 오선지 무늬 배경으로 대신한다
    if (sc.type === 'hook' && sc.props?.prompt) {
      const rel = `06_images/scene-${String(sc.id).padStart(2, '0')}.png`;
      try {
        await generateImage(sc.props.prompt, path.join(dir, rel), config);
        sc.image_file = rel;
        delete sc.props.background;
        made.push({ id: sc.id, file: rel });
      } catch (e) {
        delete sc.image_file;
        sc.props.background = 'staff';
        fallbacks.push({ id: sc.id, background: 'staff', error: String(e.message).slice(0, 300) });
      }
      continue;
    }
    if (sc.type !== 'ai-image') continue;
    if (!sc.props?.prompt) throw new Error(`장면 ${sc.id}: ai-image에 props.prompt가 없습니다`);
    const rel = `06_images/scene-${String(sc.id).padStart(2, '0')}.png`;
    await generateImage(sc.props.prompt, path.join(dir, rel), config);
    sc.image_file = rel;
    made.push({ id: sc.id, file: rel });
  }
  visuals.image_engine = config.engine;
  writeJsonAtomic(file, visuals);
  return { engine: config.engine, images: made, fallbacks };
}

cliMain(import.meta.url, async ({ pos, opts }) => {
  if (opts.test) {
    const config = loadConfig('imagegen');
    return generateImage(String(opts.test), path.join(root(), 'out', 'imagegen-test.png'), config);
  }
  if (!pos[0]) throw new Error('사용법: imagegen.mjs <projectId> | --test "<prompt>"');
  return generateProjectImages(pos[0]);
});
