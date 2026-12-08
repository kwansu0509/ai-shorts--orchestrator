// Whisper 정렬: 내레이션 음성을 받아 적어(faster-whisper, 별도 conda 환경) 단어가 실제로 들린 시각으로
// 자막 단어 시간을 맞춘다. 꺼져 있거나 실패하거나 들은 말이 대본과 많이 다르면 예전 방식(쉼 기준)으로 돌아간다.
// 끝말이 들렸는지(tail_ok)·미끼 문장이 샜는지(bait_leak)는 기록만 한다 — 아직 판정에 쓰지 않는다.
//   node tools/whisper.mjs --test out/tts-test.wav "읽은 문장"
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { root, REPO_DIR, cliMain } from './lib/paths.mjs';
import { probeDuration } from './audio-cut.mjs';

const clean = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const r3 = (x) => +x.toFixed(3);

/** 설정: config/align.local.json → config/align.json → 꺼짐 */
export function alignConfig() {
  for (const n of ['align.local.json', 'align.json']) {
    const f = path.join(root(), 'config', n);
    if (fs.existsSync(f)) { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch (e) { return { engine: 'off', error: `${n} 읽기 실패: ${e.message}` }; } }
  }
  return { engine: 'off' };
}

function runOnce(files, cfg, device, model) {
  const py = String(cfg.python ?? 'python').replace(/^~(?=[\\/])/, os.homedir());
  const script = cfg.script ?? path.join(REPO_DIR, 'tools', 'whisper-align.py');
  return new Promise((resolve, reject) => {
    const p = spawn(py, [script, '--model', model, '--device', device, '--lang', cfg.lang ?? 'ko', ...files],
      { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => { p.kill(); reject(new Error(`Whisper 시간 초과 (${cfg.timeout_sec ?? 900}s)`)); }, (cfg.timeout_sec ?? 900) * 1000);
    p.on('error', (e) => { clearTimeout(timer); reject(Object.assign(new Error(`Whisper를 실행하지 못했습니다(${py}): ${e.message}`), { spawnFailed: true })); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`Whisper 실패 (코드 ${code}): ${err.trim().slice(-300)}`));
      for (const line of out.trim().split(/\r?\n/).reverse()) {
        try { const j = JSON.parse(line); if (j?.ok && Array.isArray(j.files)) return resolve(j); } catch {}
      }
      reject(new Error('Whisper 결과를 읽지 못했습니다(JSON 없음)'));
    });
  });
}

/** 여러 파일을 한 번에 받아 적는다(모델을 한 번만 올리려고). device가 auto인데 죽으면 cpu로 한 번 더 */
export async function transcribeFiles(files, cfg = alignConfig()) {
  const device = cfg.device ?? 'auto';
  const model = cfg.model ?? 'large-v3';
  try { return await runOnce(files, cfg, device, model); }
  catch (e) {
    if (device !== 'auto' || e.spawnFailed) throw e;
    const r = await runOnce(files, cfg, 'cpu', cfg.cpu_model ?? model);
    return { ...r, note: `그래픽카드로 실패해 cpu로 실행: ${e.message}` };
  }
}

/** 글자 단위 편집 거리 정렬: 대본 글자마다 맞는 들은 글자의 번호(없으면 -1) */
function alignChars(a, b) {
  const n = a.length, m = b.length;
  const d = Array.from({ length: n + 1 }, (_, i) => { const row = new Uint16Array(m + 1); row[0] = i; return row; });
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), d[i - 1][j] + 1, d[i][j - 1] + 1);
  const map = new Array(n).fill(-1);
  let exact = 0;
  for (let i = n, j = m; i > 0 && j > 0;) {
    const same = a[i - 1] === b[j - 1];
    if (d[i][j] === d[i - 1][j - 1] + (same ? 0 : 1)) { map[i - 1] = j - 1; if (same) exact++; i--; j--; }
    else if (d[i][j] === d[i - 1][j] + 1) i--;
    else j--;
  }
  return { map, exact, distance: d[n][m] };
}

/**
 * 대본 문장의 단어마다 들린 시각을 붙인다. 띄어쓰기가 달라도, 숫자를 한글로 읽어도 순서대로 맞춘다.
 * 들은 말이 대본 글자의 절반도 안 맞으면 null(예전 방식을 쓰라는 뜻).
 */
export function alignWords(text, heardWords, duration, { minRatio = 0.5 } = {}) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const sc = []; // 대본 글자: { ch, w(단어 번호) }
  words.forEach((w, i) => { for (const ch of clean(w)) sc.push({ ch, w: i }); });
  const hc = []; // 들은 글자: { ch, start, end }
  for (const h of heardWords ?? []) {
    const cs = [...clean(h.text)];
    const step = (h.end - h.start) / (cs.length || 1);
    cs.forEach((ch, i) => hc.push({ ch, start: h.start + i * step, end: h.start + (i + 1) * step }));
  }
  if (!sc.length || !hc.length) return null;
  const { map, exact } = alignChars(sc.map((c) => c.ch), hc.map((c) => c.ch));
  const ratio = exact / sc.length;
  if (ratio < minRatio) return null;
  const span = words.map(() => null);
  map.forEach((j, i) => {
    if (j < 0) return;
    const s = span[sc[i].w] ?? (span[sc[i].w] = { start: Infinity, end: -Infinity });
    s.start = Math.min(s.start, hc[j].start); s.end = Math.max(s.end, hc[j].end);
  });
  // 못 맞춘 단어는 앞뒤 단어 사이에 글자 수 비율로 끼운다
  const len = (w) => Math.max(1, clean(w).length);
  for (let i = 0; i < words.length; i++) {
    if (span[i]) continue;
    let k = i; while (k < words.length && !span[k]) k++;
    const from = i ? span[i - 1].end : (span[k]?.start ?? hc[0].start);
    const to = k < words.length ? span[k].start : (i ? span[i - 1].end : hc.at(-1).end);
    const total = words.slice(i, k).reduce((a, w) => a + len(w), 0);
    let t = from;
    for (let x = i; x < k; x++) { const dur = Math.max(0, to - from) * len(words[x]) / total; span[x] = { start: t, end: t + dur }; t += dur; }
    i = k - 1;
  }
  let prev = 0;
  const outWords = words.map((w, i) => {
    const start = Math.min(duration, Math.max(prev, span[i].start));
    const end = Math.min(duration, Math.max(start, span[i].end));
    prev = end;
    return { text: w, start: r3(start), end: r3(end) };
  });
  return { words: outWords, matched_ratio: +ratio.toFixed(2) };
}

/**
 * Whisper는 단어 시각을 빈틈없이 이어 붙여서, 쉼이 앞뒤 단어의 시간에 섞여 들어간다.
 * 단어 구간 안에 무음이 있으면: 소리가 무음 뒤쪽에 더 많으면 단어 시작을 무음 끝으로 당기고(쉬는 동안 미리 켜지지 않게),
 * 앞쪽에 더 많으면 단어 끝을 무음 시작으로 당긴다. 너무 짧아지면(minWord 미만) 건드리지 않는다.
 */
export function snapWordsToSpeech(words, silences, { minWord = 0.08 } = {}) {
  return words.map((w) => {
    let { start, end } = w;
    for (const s of silences ?? []) {
      const from = Math.max(s.start, start), to = Math.min(s.end, end);
      if (!(to > from)) continue; // 이 단어와 겹치지 않는 무음
      const before = from - start, after = end - to;
      if (after >= before) { if (end - to >= minWord) start = to; }
      else if (from - start >= minWord) end = from;
    }
    return { ...w, start: r3(start), end: r3(end) };
  });
}

function editDistance(a, b) { return alignChars([...a], [...b]).distance; }

/**
 * 끝말 확인: 읽으려던 문장의 마지막 여섯 글자가 들은 말의 끝에 있는가(한 글자까지는 틀려도 됨),
 * 그리고 잘라 냈어야 할 미끼 문장이 남아 들리는가.
 * 한계: 끝 구절이 통째로 잘렸는데 그 앞 구절도 같은 말로 끝나면(…입니다. …입니다.) 길이 비교(70%)로만 걸러진다.
 */
export function tailCheck(expected, heard, bait = '감사합니다') {
  const e = clean(expected), b = clean(bait);
  let h = clean(heard);
  const leak = Boolean(b) && h.endsWith(b) && !e.endsWith(b);
  if (leak) h = h.slice(0, -b.length);
  const k = Math.min(6, e.length);
  const tail = e.slice(-k);
  const best = Math.min(...[k - 1, k, k + 1].filter((n) => n > 0).map((n) => editDistance(tail, h.slice(-n))));
  return { tail_ok: Boolean(k) && h.length >= e.length * 0.7 && best <= (k >= 4 ? 1 : 0), bait_leak: leak };
}

cliMain(import.meta.url, async ({ pos, opts }) => {
  if (!opts.test) throw new Error('사용법: whisper.mjs --test <wav> ["읽은 문장"]');
  const cfg = alignConfig();
  if (cfg.engine !== 'whisper') throw new Error('Whisper가 꺼져 있습니다 — config/align.whisper.example.json 을 config/align.local.json 으로 복사하고 python 경로를 맞추세요');
  const wav = path.resolve(String(opts.test));
  const r = await transcribeFiles([wav], cfg);
  const f = r.files[0];
  const a = pos[0] ? alignWords(pos[0], f.words, probeDuration(wav)) : null;
  return { model: r.model, device: r.device, ...(r.note ? { note: r.note } : {}), heard: f.text,
    ...(pos[0] ? { ...tailCheck(pos[0], f.text), align: a ? 'whisper' : 'silence(들은 말이 대본과 많이 다름)', ...(a ? { matched_ratio: a.matched_ratio, words: a.words } : {}) } : { words: f.words }) };
});
