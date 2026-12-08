// 내레이션 끝음절 보호 + 다듬기.
// http TTS(Qwen3 등)는 문장 마지막 음절을 자주 잘라 먹는다. 그래서 읽을 문장 뒤에 미끼 문장(" 감사합니다.")을
// 붙여 생성하고, 미끼 앞 쉼에서 잘라 낸다 → 진짜 마지막 음절은 온전히 남는다.
// 이어서 앞 무음을 짧게(≤0.15s), 끝은 코사인 페이드 + 0.3s 패드, 음량은 -20 LUFS로 맞춘다.
// 말 속도(음절/초)와 문장 안 긴 공백도 검사해, 문장 뭉개짐이 의심되면 다시 생성하게 한다.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { probeDuration } from '../audio-cut.mjs';

export const FINISH_DEFAULTS = {
  bait: ' 감사합니다.',
  lead_sec: 0.15,     // 말 시작 앞에 남길 무음
  pad_sec: 0.3,       // 끝에 붙일 무음
  fade_sec: 0.06,     // 끝 코사인 페이드
  target_lufs: -20,
  max_peak_db: -1.5,
  bait_min_sec: 0.35, // 미끼 구간 길이가 이 범위를 벗어나면 미끼를 제대로 못 찾은 것
  bait_max_sec: 1.6,
  min_rate: 2.5,      // 음절/초 — 이 범위를 벗어나면 뭉개짐·늘어짐 의심
  max_rate: 8,
  max_gap_sec: 1.0,   // 문장 안 공백이 이보다 길면 이상
  attempts: 4,
  control: true,          // 미끼 없이 한 번 더 생성해 길이 비교(미끼를 안 읽어 끝 구절이 잘리는 경우 감지)
  control_min_ratio: 0.8, // 잘라 낸 말 ÷ 대조 음성 말 길이가 이보다 작으면 끝 구절이 잘린 것으로 본다
};

/** silencedetect로 소리 구간 [{start,end}]를 찾는다 */
export function soundSegments(wav, db = -35, minSilence = 0.15) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', `silencedetect=noise=${db}dB:d=${minSilence}`, '-f', 'null', '-'], { encoding: 'utf8' });
  const starts = [...r.stderr.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
  const ends = [...r.stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  const dur = probeDuration(wav);
  const out = [];
  let t = 0;
  starts.forEach((s, i) => {
    if (s > t + 0.03) out.push({ start: t, end: Math.min(s, dur) });
    t = Math.min(ends[i] ?? Infinity, dur);
  });
  if (dur > t + 0.03) out.push({ start: t, end: dur });
  return out;
}

const syllables = (text) => (String(text).match(/[\uAC00-\uD7A3]/g) || []).length;

/**
 * 소리 구간 목록에서 자를 위치를 정한다(순수 함수).
 * 마지막 구간 = 미끼, 그 앞까지 = 진짜 말.
 * @returns {{ok:true, ss, len, speechStart, speechEnd, rate, maxGap, baitLen} | {ok:false, reason}}
 */
export function planCut(segs, text, o = FINISH_DEFAULTS) {
  if (segs.length < 2) return { ok: false, reason: '미끼 앞 쉼을 못 찾음' };
  const bait = segs.at(-1);
  const speech = segs.slice(0, -1);
  const baitLen = bait.end - bait.start;
  if (baitLen < o.bait_min_sec || baitLen > o.bait_max_sec) return { ok: false, reason: `미끼 구간 길이 이상 ${baitLen.toFixed(2)}s` };
  const speechStart = speech[0].start;
  const speechEnd = speech.at(-1).end;
  let maxGap = 0;
  for (let i = 1; i < speech.length; i++) maxGap = Math.max(maxGap, speech[i].start - speech[i - 1].end);
  const n = syllables(text);
  const rate = n / Math.max(0.01, speechEnd - speechStart);
  if (n >= 4 && (rate > o.max_rate || rate < o.min_rate)) return { ok: false, reason: `말 속도 이상 ${rate.toFixed(2)}음절/초` };
  if (maxGap > o.max_gap_sec) return { ok: false, reason: `문장 안 공백 ${maxGap.toFixed(2)}s` };
  // 미끼 앞 쉼의 가운데에서 자르되, 끝말 뒤 0.12s를 넘기지 않는다
  const cut = Math.min(speechEnd + 0.12, (speechEnd + bait.start) / 2);
  const ss = Math.max(0, speechStart - o.lead_sec);
  return { ok: true, ss, len: cut - ss, speechStart, speechEnd, rate, maxGap, baitLen };
}

/**
 * 잘라 낸 말 길이를 미끼 없이 만든 대조 음성의 말 길이와 비교한다(순수 함수).
 * 미끼가 생성되지 않으면 진짜 마지막 구절이 미끼로 오인돼 잘리는데, 그러면 대조보다 확 짧아진다.
 */
export function checkControl(plan, controlSegs, o = FINISH_DEFAULTS) {
  if (!controlSegs.length) return { ok: false, reason: '대조 음성에 소리가 없음' };
  const ctrl = controlSegs.at(-1).end - controlSegs[0].start;
  const ratio = (plan.speechEnd - plan.speechStart) / Math.max(0.01, ctrl);
  if (ratio < o.control_min_ratio) return { ok: false, ratio, reason: `잘라 낸 말이 대조(미끼 없음)보다 ${Math.round((1 - ratio) * 100)}% 짧음 — 끝 구절이 잘렸을 수 있음` };
  return { ok: true, ratio };
}

function loudness(wav) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const I = r.stderr.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0];
  const P = r.stderr.match(/Peak:\s+(-?[\d.]+) dBFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0];
  return { I: Number(I), P: Number(P) };
}

/** plan대로 잘라 페이드·패드를 넣고 음량을 맞춰 outFile에 쓴다 */
export function applyCut(rawFile, outFile, plan, sr = 44100, o = FINISH_DEFAULTS) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = `${outFile}.cut.wav`;
  const fadeSt = Math.max(0, plan.len - o.fade_sec);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', plan.ss.toFixed(3), '-t', plan.len.toFixed(3), '-i', rawFile,
    '-af', `afade=t=in:st=0:d=0.02:curve=hsin,afade=t=out:st=${fadeSt.toFixed(3)}:d=${o.fade_sec}:curve=hsin,apad=pad_dur=${o.pad_sec}`,
    '-ar', String(sr), '-ac', '1', tmp]);
  const m = loudness(tmp);
  let gain = Number.isFinite(m.I) ? o.target_lufs - m.I : 0;
  if (Number.isFinite(m.P) && m.P + gain > o.max_peak_db) gain = o.max_peak_db - m.P;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-af', `volume=${gain.toFixed(2)}dB`, '-ar', String(sr), '-ac', '1', outFile]);
  fs.rmSync(tmp, { force: true });
  return loudness(outFile);
}
