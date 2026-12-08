// 고른 캐릭터 후보를 기준 그림으로 Codex에 주고, 같은 모습의 포즈 세트를 만든다.
//   node tools/character-poses.mjs --pick tempo-fox --name 템포     (처음: 5포즈 전부)
//   node tools/character-poses.mjs --only point                    (한 포즈만 다시)
//   node tools/character-poses.mjs --ref 캡처.png --name 템포       (올린 영상 캡처에서 되살리기: 깨끗한 기준 그림을 다시 그린 뒤 5포즈)
//   node tools/character-poses.mjs --ref 깨끗한그림.png --as-base    (배경 없는 깨끗한 그림이면 그대로 기준으로)
// 결과: assets/character/{base,explain,point,surprised,think,happy}.png + character.json
import fs from 'node:fs';
import path from 'node:path';
import { root, readJson, writeJsonAtomic, cliMain, loadConfig, REPO_DIR } from './lib/paths.mjs';
import { generateImage } from './imagegen.mjs';

export const POSES = [
  { id: 'explain', label: '설명', prompt: 'standing and explaining calmly to the viewer, one paw raised slightly, friendly smile, mouth slightly open as if talking' },
  { id: 'point', label: '가리키기', prompt: 'pointing to the side with one paw as if showing something on screen, curious expression' },
  { id: 'surprised', label: '놀람', prompt: 'surprised expression, eyes wide, both paws up, small jump' },
  { id: 'think', label: '생각', prompt: 'thinking pose, paw on chin, looking up, slight smile' },
  { id: 'happy', label: '웃음', prompt: 'happy and cheerful, eyes closed smiling, waving one paw goodbye' },
];
const STYLE = 'same character design as the reference, flat 2D mascot illustration, thick clean outlines, full body, front-facing, centered, plain light cream background, no text, no letters';

const dirOf = () => path.join(root(), 'assets', 'character');
const metaFile = () => path.join(dirOf(), 'character.json');

// 영상 캡처는 캐릭터가 작고, 동그란 액자·영상 배경·자막이 섞여 있다 → 같은 캐릭터를 깨끗한 기준 그림으로 다시 그리게 한다
const BASE_FROM_REF = (concept) => `The reference image is a screenshot from a video: the character may be small, inside a round frame, over a busy background, with captions around it. ` +
  `Redraw exactly that character on its own: standing in a neutral friendly pose, ${STYLE}. Ignore the frame, background and any text in the screenshot.` + (concept ? ` Character concept: ${concept}.` : '');

const brandConcept = () => { try { return readJson(path.join(REPO_DIR, 'company/brand.json')).character?.concept ?? ''; } catch { return ''; } };

export async function makePoses({ pick, name, only, ref, asBase = false } = {}) {
  const config = loadConfig('imagegen');
  const dir = dirOf();
  fs.mkdirSync(dir, { recursive: true });
  let meta = fs.existsSync(metaFile()) ? readJson(metaFile()) : null;
  if (pick) {
    const cands = readJson(path.join(root(), 'out/character/candidates.json')).candidates;
    const c = cands.find((x) => x.id === pick || x.name.startsWith(pick));
    if (!c || !c.file) throw new Error(`후보를 찾을 수 없습니다: ${pick} (가능: ${cands.filter((x) => x.file).map((x) => x.id).join(', ')})`);
    fs.copyFileSync(path.join(root(), 'out/character', c.file), path.join(dir, 'base.png'));
    meta = { name: name ?? c.name, candidate: c.id, concept: c.concept ?? '', base: 'base.png', poses: {} };
  }
  if (ref) {
    const src = path.resolve(String(ref));
    if (!fs.existsSync(src)) throw new Error(`기준 그림을 찾을 수 없습니다: ${src}`);
    const ext = path.extname(src).toLowerCase() || '.png';
    const kept = `ref-${path.basename(src, path.extname(src))}${ext}`;
    fs.copyFileSync(src, path.join(dir, kept)); // 원본 캡처도 보관
    const concept = brandConcept();
    if (asBase) fs.copyFileSync(src, path.join(dir, 'base.png'));
    else await generateImage(BASE_FROM_REF(concept), path.join(dir, 'base.png'), config, { refImages: [path.join(dir, kept)] });
    meta = { name: name ?? meta?.name ?? '템포', candidate: null, concept, base: 'base.png', poses: {}, restored_from: path.basename(src), ref_file: kept };
  }
  if (!meta) throw new Error('먼저 --pick 으로 캐릭터를 고르세요 (예: --pick tempo-fox --name 템포)');
  const base = path.join(dir, meta.base);
  const targets = only ? POSES.filter((p) => p.id === only) : POSES;
  if (only && !targets.length) throw new Error(`알 수 없는 포즈: ${only} (가능: ${POSES.map((p) => p.id).join(', ')})`);
  const made = [];
  const failed = [];
  for (const p of targets) {
    const file = `${p.id}.png`;
    try {
      await generateImage(`${p.prompt}. ${STYLE}`, path.join(dir, file), config, { refImages: [base] });
      meta.poses[p.id] = file;
      made.push(p.id);
    } catch (e) {
      failed.push(`${p.label}(${p.id}): ${e.message}`);
    }
  }
  meta.updated_at = new Date().toISOString();
  writeJsonAtomic(metaFile(), meta);
  return { name: meta.name, made, failed, dir };
}

cliMain(import.meta.url, async ({ opts }) => makePoses({ pick: opts.pick, name: opts.name, only: opts.only, ref: opts.ref, asBase: Boolean(opts['as-base']) }));
