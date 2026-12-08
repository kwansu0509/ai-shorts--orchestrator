// 발음 사전: TTS가 읽기 전에 숫자·작품번호·조성·사전 낱말을 한국어 읽기로 바꾼다.
// 뜻이 갈리는 것("3번" = 삼 번? 세 번?)과 모르는 영문은 바꾸지 않고 leftover로 알린다.
//   node tools/pronounce.mjs "교향곡 5번 d단조"      바뀐 문장 보기
import fs from 'node:fs';
import path from 'node:path';
import { root, REPO_DIR, readJson, cliMain } from './lib/paths.mjs';

const D = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
/** 한자어 수 읽기: 1725 → 천칠백이십오 */
export function sino(n) {
  n = Number(n);
  if (!Number.isInteger(n) || n < 0 || n >= 1e8) return String(n);
  if (n === 0) return '영';
  const four = (x) => ['천', '백', '십', ''].map((u, i) => {
    const d = Math.floor(x / 10 ** (3 - i)) % 10;
    return d === 0 ? '' : (d === 1 && u ? '' : D[d]) + u;
  }).join('');
  const man = Math.floor(n / 1e4), rest = n % 1e4;
  return (man ? (man === 1 ? '' : four(man)) + '만' : '') + four(rest);
}
const N1 = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'];
const N10 = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
/** 고유어 수 읽기(단위 앞 꼴): 3 → 세, 20 → 스무, 21 → 스물한. 1~99만 */
export function native(n) {
  n = Number(n);
  if (!Number.isInteger(n) || n < 1 || n > 99) return null;
  return n === 20 ? '스무' : N10[Math.floor(n / 10)] + N1[n % 10];
}

const LETTER = { a: '에이', b: '비', c: '씨', d: '디', e: '이', f: '에프', g: '지' };
const PIECE = '교향곡|협주곡|소나타|녹턴|무곡|변주곡|전주곡|에튀드|연습곡|왈츠|광시곡|랩소디|모음곡|행진곡|즉흥곡|발라드|스케르초|폴로네즈|마주르카|사중주|삼중주|오중주|작품번호|작품|제';
const SINO_UNIT = '년대|년|악장|마디|세기|월|일|분의|분|초|박자|박|도|위|막|장|퍼센트|음표|화음|옥타브|성부|차';
const NATIVE_UNIT = '번째|개|명|살|곡|배|가지|사람|줄|대|마리|달|시간|손가락|군데|차례';

export function loadWords() {
  const read = (f) => { try { return fs.existsSync(f) ? readJson(f).words ?? [] : []; } catch { return []; } };
  const map = new Map();
  for (const w of [...read(path.join(REPO_DIR, 'company/pronunciation.json')), ...read(path.join(root(), 'config/pronunciation.local.json'))]) {
    if (w?.from) map.set(String(w.from), String(w.to ?? ''));
  }
  return [...map].sort((a, b) => b[0].length - a[0].length);
}

export function applyPronunciation(input, words = loadWords()) {
  let t = String(input ?? '');
  // 1) 조성: d단조 → 디단조, E♭장조 → 이 플랫 장조 (사전의 ♭·# 치환보다 먼저)
  t = t.replace(/(?<![A-Za-z])([A-Ga-g])\s*(♭|b|#|♯)?\s*(장조|단조)/g, (m, l, acc, mode) => LETTER[l.toLowerCase()] + (acc ? ` ${acc === '♭' || acc === 'b' ? '플랫' : '샤프'} ` : '') + mode);
  // 2) 작품 목록 번호
  t = t.replace(/BWV\s*(\d+)/g, (m, n) => `비 더블유 브이 ${sino(n)}`);
  t = t.replace(/(?<![A-Za-z])K\.?\s*(\d+)/g, (m, n) => `케이 ${sino(n)}`);
  t = t.replace(/(?<![A-Za-z])Op\.?\s*(\d+)/gi, (m, n) => `작품번호 ${sino(n)}`);
  t = t.replace(/(?<![A-Za-z])No\.?\s*(\d+)/gi, (m, n) => `${sino(n)}번`);
  // 3) 사전 낱말(긴 것부터)
  for (const [from, to] of words) t = t.split(from).join(to);
  // 4) 소수: 3.5 → 삼 점 오
  t = t.replace(/(\d+)\.(\d+)/g, (m, a, b) => `${sino(a)} 점 ${[...b].map((d) => (d === '0' ? '영' : D[d])).join('')}`);
  // 박자표: 2/4박자 → 사분의 이박자
  t = t.replace(/(\d+)\s*\/\s*(\d+)\s*박자/g, (m, a, b) => `${sino(b)}분의 ${sino(a)}박자`);
  // 5) 단위가 붙은 수
  t = t.replace(new RegExp(`(\\d+)\\s*(${NATIVE_UNIT})`, 'g'), (m, n, u) => (u === '번째' && Number(n) === 1 ? '첫 번째' : native(n) ? `${native(n)} ${u}` : m));
  t = t.replace(new RegExp(`(${PIECE})(\\s*)(\\d+)번(?!째)`, 'g'), (m, p, sp, n) => `${p}${sp}${sino(n)}번`);
  t = t.replace(new RegExp(`(\\d+)\\s*(${SINO_UNIT})`, 'g'), (m, n, u) => `${sino(n)}${u}`);
  t = t.replace(/ {2,}/g, ' ').replace(/ ([,.!?])/g, '$1').trim();
  // 남은 숫자·영문: 사람이(또는 내레이션 담당이) 정해야 하는 것
  const leftover = [...new Set(t.match(/[A-Za-z][A-Za-z'’.\-]*[A-Za-z]|[A-Za-z]|\d+(?:번)?/g) ?? [])];
  return { text: t, changed: t !== String(input ?? '').trim(), leftover };
}

cliMain(import.meta.url, ({ pos }) => {
  if (!pos[0]) throw new Error('사용법: pronounce.mjs "<읽을 문장>"');
  return applyPronunciation(pos[0]);
});
