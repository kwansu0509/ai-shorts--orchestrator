// 주제 공급: 경쟁 채널에서 평소보다 잘 된 영상(niche-watch 결과)의 제목에서 곡을 알아보고,
// 우리가 아직 안 만든 곡을 근거와 함께 후보로 올린다. 조사는 하지 않는다(저장된 결과만 읽음).
//   node tools/topic-suggest.mjs                  후보 보기
//   node tools/topic-suggest.mjs add "백조의 호수"   곡 목록에 추가(→ library-fill로 녹음 받기)
import fs from 'node:fs';
import path from 'node:path';
import { root, REPO_DIR, readJson, writeJsonAtomic, cliMain } from './lib/paths.mjs';
import { readHistory } from './history.mjs';
import { listRecordings } from './library.mjs';

const extraFile = () => path.join(root(), 'channel', 'wishlist-extra.json');
const nicheFile = () => path.join(root(), 'channel', 'niche-outliers.json');
const flat = (s) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/\s+/g, '');
const loose = (s) => flat(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\-–—_.,'’"()]+/g, '');
const same = (a, b) => loose(a.composer) === loose(b.composer) && loose(a.title) === loose(b.title);

export const loadDictionary = () => readJson(path.join(REPO_DIR, 'company/piece-dictionary.json'));
export const readExtraWishlist = () => (fs.existsSync(extraFile()) ? readJson(extraFile()) : []);
/** 곡 목록 = 저장소의 목록 + 내 PC에서 추가한 곡(channel/wishlist-extra.json). 같은 이름은 한 번만 */
export function loadWishlist() {
  const base = readJson(path.join(REPO_DIR, 'company/library-wishlist.json'));
  return [...base, ...readExtraWishlist().filter((e) => !base.some((b) => b.ko === e.ko || same(b, e)))];
}

/** 제목에서 곡을 찾는다. 긴 열쇳말부터 자리를 차지해 "백조의 호수"가 "백조"로 잡히지 않게 한다 */
export function recognize(title, dict = loadDictionary()) {
  const t = flat(title);
  const hits = [];
  const scan = (piece, kw, blocked) => {
    const k = flat(kw);
    for (let i = t.indexOf(k); k && i >= 0; i = t.indexOf(k, i + 1)) hits.push({ piece, blocked, from: i, to: i + k.length });
  };
  for (const p of dict.pieces) {
    for (const kw of p.keywords) scan(p, kw, false);
    if (p.weak_keywords && (p.composer_ko ?? []).some((c) => t.includes(flat(c)))) for (const kw of p.weak_keywords) scan(p, kw, false);
  }
  for (const b of dict.blocked) for (const kw of b.keywords) scan(b, kw, true);
  hits.sort((a, b) => (b.to - b.from) - (a.to - a.from) || a.from - b.from);
  const taken = [];
  for (const h of hits) {
    if (taken.some((x) => h.from < x.to && x.from < h.to)) continue;
    if (!taken.some((x) => x.piece === h.piece)) taken.push(h);
  }
  return taken.map(({ piece, blocked }) => ({ piece, blocked }));
}

export function suggestTopics() {
  const dict = loadDictionary();
  const niche = fs.existsSync(nicheFile()) ? readJson(nicheFile()) : null;
  const wishlist = loadWishlist();
  const history = readHistory();
  const recs = listRecordings();
  const isMade = (p) => history.videos.some((v) => same(v, p));
  const count = (p, review) => recs.filter((r) => same(r, p) && r.review === review).length;
  const view = (p, evidence = []) => {
    const inWish = wishlist.find((w) => w.ko === p.ko || same(w, p));
    const made = isMade(p);
    return {
      ko: p.ko, composer: p.composer, title: p.title, vocal: Boolean(p.vocal),
      status: made ? 'made' : inWish ? 'in_wishlist' : 'addable',
      discarded: history.discarded.some((d) => same(d, p)),
      recordings_approved: count(p, 'approved'), recordings_pending: count(p, 'pending'),
      best_multiple: evidence.length ? Math.max(...evidence.map((e) => e.multiple)) : null,
      evidence, command: `node tools/library-fill.mjs "${(inWish ?? p).ko}"`,
    };
  };
  const groups = new Map();
  const blocked = new Map();
  const unrecognized = [];
  for (const o of niche?.outliers ?? []) {
    const ev = { channel: o.channel, title: o.title, multiple: o.multiple, views: o.views, url: o.url };
    const found = recognize(o.title, dict);
    if (!found.length) { unrecognized.push(ev); continue; }
    for (const f of found) {
      const m = f.blocked ? blocked : groups;
      if (!m.has(f.piece.ko)) m.set(f.piece.ko, { piece: f.piece, evidence: [] });
      m.get(f.piece.ko).evidence.push(ev);
    }
  }
  const byMultiple = (a, b) => b.best_multiple - a.best_multiple;
  const all = [...groups.values()].map((g) => view(g.piece, g.evidence.sort((a, b) => b.multiple - a.multiple))).sort(byMultiple);
  const seen = new Set(all.map((c) => c.ko));
  return {
    available: Boolean(niche),
    updated_at: niche?.updated_at ?? null,
    outliers_total: niche?.outliers?.length ?? 0,
    candidates: all.filter((c) => c.status !== 'made'),
    made: all.filter((c) => c.status === 'made'),
    blocked: [...blocked.values()].map((b) => ({ ko: b.piece.ko, reason: b.piece.reason, evidence: b.evidence })),
    unrecognized,
    wishlist_idle: wishlist.filter((w) => !seen.has(w.ko)).map((w) => view(w)).filter((c) => c.status !== 'made'),
    note: niche
      ? '경쟁 채널에서 평소보다 잘 된 영상(채널당 최대 2개)만 본 것이라 근거가 얇습니다. 같은 곡이면 각도는 다르게 잡으세요.'
      : '잘 된 영상 조사 결과가 없습니다 — PC에서 node tools/niche-watch.mjs --refresh 를 먼저 실행하세요(yt-dlp 필요).',
  };
}

const COPYRIGHT_NOTE = '작곡가가 세상을 떠난 지 70년이 지난 곡인지는 직접 확인하세요. 녹음 라이선스는 library-fill이 녹음마다 확인하지만 작곡가 저작권은 확인하지 못합니다.';

/** 곡 목록에 추가. ko만 주면 사전에서 찾고, 사전에 없는 곡은 composer·title을 직접 준다 */
export function addToWishlist(input = {}) {
  const dict = loadDictionary();
  const s = (v) => String(v ?? '').trim();
  const ko = s(input.ko);
  if (!ko) throw new Error('곡 이름(ko)이 비어 있습니다');
  const refuse = (b) => { throw new Error(`추가하지 않음: ${b.ko} — ${b.reason} (저작권)`); };
  for (const b of dict.blocked) {
    if (b.ko === ko || b.keywords.some((k) => flat(ko).includes(flat(k)))) refuse(b);
    if ((b.composers ?? []).some((c) => loose(input.composer).includes(loose(c)))) refuse(b);
  }
  const wanted = flat(ko);
  const known = dict.pieces.find((p) => p.ko === ko) ?? (input.composer ? null : dict.pieces.filter((p) => flat(p.ko).includes(wanted)).length === 1 ? dict.pieces.find((p) => flat(p.ko).includes(wanted)) : null);
  let entry;
  if (known) entry = { ko: known.ko, composer: known.composer, title: known.title, query: known.query, vocal: Boolean(known.vocal), ...(known.min_sec ? { min_sec: known.min_sec } : {}) };
  else {
    if (!s(input.composer) && !s(input.title)) throw new Error(`사전에 없는 곡: ${ko} — 작곡가(composer)와 곡 제목(title)을 영어로 같이 넣어 주세요`);
    if (!s(input.composer) || !s(input.title)) throw new Error('composer와 title을 둘 다 넣어 주세요(영어 표기)');
    for (const v of [ko, input.composer, input.title, input.query]) if (s(v).length > 120 || /[\r\n\t]/.test(s(v))) throw new Error('값이 너무 길거나 줄바꿈이 들어 있습니다');
    entry = { ko, composer: s(input.composer), title: s(input.title), query: s(input.query) || `${s(input.composer)} ${s(input.title)}`, vocal: Boolean(input.vocal) };
  }
  if (loadWishlist().some((w) => w.ko === entry.ko || same(w, entry))) throw new Error(`이미 곡 목록에 있습니다: ${entry.ko}`);
  const extra = readExtraWishlist();
  extra.push({ ...entry, added_at: new Date().toISOString() });
  writeJsonAtomic(extraFile(), extra);
  return { added: entry, saved: 'channel/wishlist-extra.json', next: `node tools/library-fill.mjs "${entry.ko}"`, note: known ? '' : COPYRIGHT_NOTE };
}

cliMain(import.meta.url, async ({ pos, opts }) => {
  if (pos[0] === 'add') {
    if (!pos[1]) throw new Error('사용법: topic-suggest.mjs add "<곡 이름>" [--composer "..." --title "..." --vocal]');
    return addToWishlist({ ko: pos[1], composer: opts.composer, title: opts.title, query: opts.query, vocal: Boolean(opts.vocal) });
  }
  const r = suggestTopics();
  const line = (c) => `${c.best_multiple ?? '-'}x ${c.ko} [${c.status === 'in_wishlist' ? `목록에 있음 · 사용 녹음 ${c.recordings_approved}` : '목록에 없음'}] ← ${c.evidence.map((e) => `${e.channel}: ${e.title}`).join(' / ')}`;
  return { available: r.available, updated_at: r.updated_at, candidates: r.candidates.map(line), already_made: r.made.map((c) => c.ko), blocked: r.blocked.map((b) => `${b.ko} — ${b.reason}`),
    unrecognized: r.unrecognized.map((u) => `${u.multiple}x ${u.channel}: ${u.title}`), wishlist_idle: r.wishlist_idle.map((c) => c.ko), note: r.note };
});
