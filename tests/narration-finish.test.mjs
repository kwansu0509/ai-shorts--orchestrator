// 끝음절 보호: 미끼 문장 앞에서 자르기, 앞 무음 줄이기, 뭉개짐 감지
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { planCut, soundSegments, checkControl, FINISH_DEFAULTS } from '../tools/lib/narration-finish.mjs';
import { synthesizeFinished, finishOptions } from '../tools/tts.mjs';
import { probeDuration } from '../tools/audio-cut.mjs';

const TEXT = '가나다라마바사아자차카타'; // 12음절

test('planCut: cuts in the pause before the bait and keeps 0.15 s lead', () => {
  const segs = [{ start: 1.0, end: 2.5 }, { start: 2.8, end: 3.6 }, { start: 4.2, end: 4.9 }];
  const p = planCut(segs, TEXT);
  assert.equal(p.ok, true, p.reason);
  assert.ok(Math.abs(p.ss - 0.85) < 1e-9);
  assert.ok(Math.abs(p.ss + p.len - 3.72) < 1e-9, String(p.ss + p.len)); // 끝말 3.6 + 0.12, 미끼(4.2) 전
  assert.ok(Math.abs(p.rate - 12 / 2.6) < 1e-9);
});

test('planCut: rejects crushed phrase, long gap, missing bait', () => {
  assert.equal(planCut([{ start: 0, end: 1.0 }, { start: 1.3, end: 2.0 }], TEXT).ok, false); // 12음절/1초 = 12 > 8
  assert.equal(planCut([{ start: 0, end: 1 }, { start: 2.5, end: 3.5 }, { start: 4, end: 4.7 }], TEXT).ok, false); // 공백 1.5s
  assert.equal(planCut([{ start: 0, end: 3 }], TEXT).ok, false); // 미끼 구간 없음
  assert.equal(planCut([{ start: 0, end: 3 }, { start: 3.3, end: 5.5 }], TEXT).ok, false); // 미끼가 너무 김
});

test('finishOptions: off for mock or tail_fix:false, overridable', () => {
  assert.equal(finishOptions({ engine: 'mock' }), null);
  assert.equal(finishOptions({ engine: 'http', tail_fix: false }), null);
  assert.equal(finishOptions({ engine: 'http' }).bait, FINISH_DEFAULTS.bait);
  assert.equal(finishOptions({ engine: 'http', tail_fix: { pad_sec: 0.5 } }).pad_sec, 0.5);
});

// 가짜 TTS: 미끼(" 감사합니다.")가 붙은 요청과 미끼 없는 대조 요청에 다른 음성을 돌려준다
// normal  : 미끼 요청 = 1.5s 무음 + 2.6s 말 + 0.6s 쉼 + 0.7s 미끼 / 대조 = 1.5s 무음 + 2.6s 말
// nobait  : 미끼를 안 읽음 → 미끼 요청 = 1.5s 무음 + 1.6s 말 + 0.6s 쉼 + 0.7s 끝 구절(진짜 말)
//           대조도 같은 말(1.6 + 0.6 + 0.7) → 잘라 낸 말이 대조보다 훨씬 짧다
let dir, server, port, mode = 'normal';
const wav = {};
function tones(file, parts) {
  const args = ['-v', 'error', '-y'];
  parts.forEach(([kind, d], i) => args.push('-f', 'lavfi', '-i', kind === 's' ? `anullsrc=r=44100:cl=mono:d=${d}` : `sine=f=${220 + i * 110}:d=${d}`));
  args.push('-filter_complex', `${parts.map((_, i) => `[${i}]`).join('')}concat=n=${parts.length}:v=0:a=1`, '-ar', '44100', '-ac', '1', file);
  execFileSync('ffmpeg', args);
  return file;
}
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-'));
  wav.normal_bait = tones(path.join(dir, 'nb.wav'), [['s', 1.5], ['t', 2.6], ['s', 0.6], ['t', 0.7]]);
  wav.normal_ctrl = tones(path.join(dir, 'nc.wav'), [['s', 1.5], ['t', 2.6]]);
  wav.nobait_bait = tones(path.join(dir, 'xb.wav'), [['s', 1.5], ['t', 1.6], ['s', 0.6], ['t', 0.7]]);
  wav.nobait_ctrl = wav.nobait_bait;
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => res.end(fs.readFileSync(wav[`${mode}_${body.includes('감사합니다') ? 'bait' : 'ctrl'}`])));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); });

test('synthesizeFinished: drops bait and lead silence, adds pad, levels loudness', async () => {
  const cfg = { engine: 'http', timeout_sec: 5, http: { url: `http://127.0.0.1:${port}/`, body: { text: '{text}' }, response: 'audio' } };
  const out = path.join(dir, 'out.wav');
  const r = await synthesizeFinished(TEXT, out, cfg, finishOptions(cfg), 1);
  const segs = soundSegments(out);
  assert.equal(segs.length, 1, JSON.stringify(segs)); // 미끼 톤 없음
  assert.ok(segs[0].start < 0.2, String(segs[0].start)); // 앞 무음 ≤ 0.15 근처
  const d = probeDuration(out); // 0.15 + 2.6 + 0.12 + 0.3 ≈ 3.17
  assert.ok(Math.abs(d - 3.17) < 0.06, String(d));
  assert.equal(r.finish.attempt, 1);
  assert.ok(Math.abs(r.finish.lufs - -20) < 1.5, String(r.finish.lufs));
  assert.ok(Math.abs(r.finish.control_ratio - 1) < 0.1, String(r.finish.control_ratio)); // 대조 음성과 길이 비슷
});

test('synthesizeFinished: if the bait is never spoken, the cut is shorter than the control → retries, then fails', async () => {
  mode = 'nobait';
  try {
    const cfg = { engine: 'http', timeout_sec: 5, http: { url: `http://127.0.0.1:${port}/`, body: { text: '{text}' }, response: 'audio' } };
    const out = path.join(dir, 'out-nobait.wav');
    await assert.rejects(synthesizeFinished(TEXT, out, cfg, finishOptions(cfg), 3), /대조.*짧/);
    assert.equal(fs.existsSync(out), false);
  } finally { mode = 'normal'; }
});

test('checkControl: compares cut speech with the no-bait control', () => {
  const plan = { speechStart: 1.5, speechEnd: 3.1 };
  assert.equal(checkControl(plan, [{ start: 1.5, end: 4.8 }]).ok, false); // 1.6 / 3.3
  const r = checkControl(plan, [{ start: 0.2, end: 1.0 }, { start: 1.2, end: 1.9 }]); // 1.6 / 1.7
  assert.equal(r.ok, true);
  assert.equal(checkControl(plan, []).ok, false); // 대조에 소리가 없음
});
