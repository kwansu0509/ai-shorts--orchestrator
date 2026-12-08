// 음원 라이브러리 미리 채우기: 곡 목록(company/library-wishlist.json)의 곡마다 커먼즈에서
// 저작권이 풀린 녹음을 찾아 받아 두고 "검토 대기"로 둔다. 들어 보고 [사용]/[제외]는 대시보드에서.
//   node tools/library-fill.mjs                 (목록 전체)
//   node tools/library-fill.mjs "엘리제, 캐논"     (목록에서 이름으로 골라서)
import { cliMain } from './lib/paths.mjs';
import { collect } from './collect-commons.mjs';
import { loadWishlist } from './topic-suggest.mjs';

export { loadWishlist };

const norm = (s) => String(s).replace(/\s+/g, '').toLowerCase();

// 1분보다 짧은 녹음은 곡 전체가 아니라 발췌본일 때가 많다. 원래 짧은 곡은 곡 목록에 min_sec 를 적어 낮춘다
export const MIN_SEC = 60;

export async function fillLibrary({ items, names, max = 3, minSec, fetch = globalThis.fetch } = {}) {
  let list = items ?? loadWishlist();
  if (names) {
    const wanted = String(names).split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    list = loadWishlist().filter((w) => wanted.some((n) => norm(w.ko).includes(norm(n)) || norm(w.title).includes(norm(n))));
    if (!list.length) throw new Error(`목록에서 찾지 못함: ${names} — 대시보드 → 다음 곡 후보 탭에서 곡을 추가하세요`);
  }
  const pieces = [];
  for (const w of list) {
    try {
      const r = await collect({ composer: w.composer, title: w.title, query: w.query, vocal: Boolean(w.vocal), max, minSec: minSec ?? w.min_sec ?? MIN_SEC, fetch });
      const short = r.rejected.filter((x) => x.too_short).length;
      pieces.push({ piece: w.ko, accepted: r.accepted.length, rejected: r.rejected.length, ...(short ? { too_short: short } : {}), reasons: r.rejected.slice(0, 3).map((x) => x.reason) });
    } catch (e) {
      pieces.push({ piece: w.ko, accepted: 0, error: String(e.message) });
    }
  }
  return { pieces, next: '대시보드 → 음원 라이브러리 탭에서 들어 보고 [사용]/[제외]' };
}

cliMain(import.meta.url, async ({ pos, opts }) => fillLibrary({ names: pos[0], max: Number(opts.max ?? 3), ...(opts['min-sec'] !== undefined ? { minSec: Number(opts['min-sec']) } : {}) }));
