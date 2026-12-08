// 채널 브랜드(오프닝·마무리 문구) 설정과 마무리 문구 고르기
import path from 'node:path';
import { REPO_DIR, readJson, cliMain } from './lib/paths.mjs';
import { readHistory } from './history.mjs';

export function loadBrand() {
  return readJson(path.join(REPO_DIR, 'company/brand.json'));
}

/** 최근에 쓴 마무리 문구(id)를 피해서 하나 고른다. 다 썼으면 가장 오래전 것부터 다시 */
export function pickEnding(recentIds = []) {
  const { endings } = loadBrand();
  const fresh = endings.filter((e) => !recentIds.includes(e.id));
  const pool = fresh.length ? fresh : endings.filter((e) => e.id !== recentIds[0]);
  return pool[Math.floor(Math.random() * pool.length)];
}

/** 영상 길이 확인: 너무 짧거나 길면 대본 단계로 */
export function checkLength(seconds) {
  const { min_seconds: min, max_seconds: max } = loadBrand().length;
  const s = Number(seconds);
  if (s < min) return { ok: false, return_to: 'script', reason: `영상이 너무 짧습니다(${s.toFixed(1)}초 < ${min}초). 포인트·배경 설명을 늘려 50~58초로` };
  if (s > max) return { ok: false, return_to: 'script', reason: `영상이 너무 깁니다(${s.toFixed(1)}초 > ${max}초). 문장을 줄여 50~58초로` };
  return { ok: true, seconds: +s.toFixed(1) };
}

export function recentEndingIds(n = 3) {
  return readHistory().videos.slice(-n).map((v) => v.ending_id).filter(Boolean).reverse();
}

cliMain(import.meta.url, ({ pos }) => {
  if (pos[0] === 'pick-ending') {
    const recent = recentEndingIds(3);
    return { ending: pickEnding(recent), avoided: recent };
  }
  if (pos[0] === 'show') return loadBrand();
  throw new Error('사용법: brand.mjs pick-ending | show');
});
