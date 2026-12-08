// 채널 캐릭터 후보를 Codex(또는 mock)로 여러 장 만들어 대시보드에서 비교·선택할 수 있게 한다.
//   node tools/character-candidates.mjs --count 6
// 결과: out/character/*.png + candidates.json → 대시보드 "캐릭터 후보" 화면
import fs from 'node:fs';
import path from 'node:path';
import { root, readJson, writeJsonAtomic, cliMain, loadConfig } from './lib/paths.mjs';
import { generateImage } from './imagegen.mjs';

const STYLE = 'flat 2D mascot character for a classical music YouTube Shorts channel, friendly storybook illustration, '
  + 'thick clean outlines, soft warm colors, simple shapes that are easy to redraw in the same style, full body, front view, '
  + 'plain light background, no text, no letters, no logo';

export const CHARACTER_IDEAS = [
  { id: 'alle-owl', name: '알레 (부엉이)', concept: '지휘봉을 든 작은 부엉이. 동그란 안경, 나비넥타이', prompt: 'a small round owl wearing round glasses and a bow tie, holding a conductor baton' },
  { id: 'madi-sprite', name: '마디 (악보 요정)', concept: '8분음표 모양 머리의 작은 요정', prompt: 'a tiny cute sprite whose head is shaped like an eighth note, with small wings and a music-staff scarf' },
  { id: 'dore-cat', name: '도레 (고양이)', concept: '피아노 건반 무늬 목도리를 한 고양이', prompt: 'a calm cream-colored cat wearing a scarf with piano key pattern, sitting upright like a storyteller' },
  { id: 'sona-keys', name: '소나 (건반 친구)', concept: '작은 그랜드피아노가 의인화된 캐릭터', prompt: 'a cute anthropomorphic tiny grand piano with friendly eyes and little arms, lid open like a hat' },
  { id: 'violi-bear', name: '비올리 (곰)', concept: '바이올린을 멘 곰 이야기꾼', prompt: 'a gentle brown bear storyteller carrying a small violin on its back, wearing a vest' },
  { id: 'tempo-fox', name: '템포 (여우)', concept: '메트로놈 꼬리를 가진 여우', prompt: 'a clever little fox whose tail swings like a metronome pendulum, wearing a tiny cape' },
];

export async function generateCandidates({ count = CHARACTER_IDEAS.length } = {}) {
  const config = loadConfig('imagegen');
  const outDir = path.join(root(), 'out', 'character');
  fs.mkdirSync(outDir, { recursive: true });
  const candidates = [];
  for (const idea of CHARACTER_IDEAS.slice(0, count)) {
    const file = `${idea.id}.png`;
    const prompt = `${idea.prompt}, ${STYLE}`;
    try {
      await generateImage(prompt, path.join(outDir, file), config);
      candidates.push({ ...idea, file, prompt, engine: config.engine });
    } catch (e) {
      candidates.push({ ...idea, file: null, prompt, engine: config.engine, error: String(e.message) });
    }
  }
  const manifest = { created_at: new Date().toISOString(), engine: config.engine, candidates };
  writeJsonAtomic(path.join(outDir, 'candidates.json'), manifest);
  return manifest;
}

cliMain(import.meta.url, async ({ opts }) => {
  const r = await generateCandidates({ count: Number(opts.count ?? CHARACTER_IDEAS.length) });
  return { made: r.candidates.filter((c) => c.file).length, failed: r.candidates.filter((c) => !c.file).map((c) => `${c.name}: ${c.error}`), see: 'npm run dashboard → 캐릭터 후보' };
});
