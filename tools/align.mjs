// 단어 단위 자막용 시간 맞추기.
// 내레이션 음성의 쉼(침묵) 구간을 ffmpeg로 찾아 문장 단위로 소리 구간에 배정하고,
// 문장 안에서는 글자 수 비율로 단어 시간을 나눈다. (Whisper 없이 동작하는 1차 방식)
import { execFileSync, spawnSync } from 'node:child_process';
import { probeDuration } from './audio-cut.mjs';
import { cliMain } from './lib/paths.mjs';

const NOISE_DB = -35;
const MIN_PAUSE = 0.25;

/** 침묵 구간 [{start,end}] */
export function detectSilences(wav, { minPause = MIN_PAUSE } = {}) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', `silencedetect=noise=${NOISE_DB}dB:d=${minPause}`, '-f', 'null', '-'], { encoding: 'utf8' });
  const out = `${r.stderr}`;
  const starts = [...out.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...out.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  return starts.map((s, i) => ({ start: s, end: ends[i] ?? Infinity }));
}

/** 소리가 나는 구간 = 전체에서 침묵을 뺀 것 */
export function speechSegments(silences, duration) {
  const segs = [];
  let t = 0;
  for (const s of silences) {
    if (s.start > t + 0.05) segs.push({ start: t, end: Math.min(s.start, duration) });
    t = Math.min(s.end, duration);
  }
  if (duration > t + 0.05) segs.push({ start: t, end: duration });
  return segs;
}

const weight = (w) => Math.max(1, w.replace(/[\s.,!?…·'"“”‘’()-]/g, '').length);

/** 문장(구절) 단위로 자르기: 마침표·물음표·느낌표·쉼표 뒤에서 나눈다 */
function phrases(text) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const out = [];
  let cur = [];
  for (const w of words) {
    cur.push(w);
    if (/[.!?,…]$/.test(w)) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

function spread(words, start, end) {
  const total = words.reduce((a, w) => a + weight(w), 0);
  let t = start;
  return words.map((w) => {
    const d = ((end - start) * weight(w)) / total;
    const r = { text: w, start: +t.toFixed(3), end: +(t + d).toFixed(3) };
    t += d;
    return r;
  });
}

/** 문장과 음성 파일로 단어별 [{text,start,end}] (초) */
export function wordTimings(text, wav) {
  const duration = probeDuration(wav);
  const ph = phrases(text);
  const words = ph.flat();
  if (!words.length) return [];
  const segs = speechSegments(detectSilences(wav), duration);
  if (!segs.length) return spread(words, 0, duration); // 무음(테스트 모드) 등
  if (segs.length === ph.length) return ph.flatMap((p, i) => spread(p, segs[i].start, segs[i].end));
  // 개수가 안 맞으면(쉼이 더 많거나 적으면) 말하는 전체 구간에 글자 수 비율로
  return spread(words, segs[0].start, segs.at(-1).end);
}

cliMain(import.meta.url, ({ pos }) => {
  if (!pos[0] || !pos[1]) throw new Error('사용법: align.mjs <wav> "<문장>"');
  return { words: wordTimings(pos[1], pos[0]) };
});
