// 완성 영상의 음량을 유튜브 권장 수준(약 -14 LUFS)에 맞춘다. ffmpeg loudnorm 2단계 방식
import fs from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { cliMain } from './lib/paths.mjs';

export const TARGET = { I: -14, TP: -1.5, LRA: 11 };

function loudnormJson(stderr) {
  const m = stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (!m) throw new Error('음량 측정 실패(loudnorm 결과 없음)');
  return JSON.parse(m[0]);
}

/** 통합 음량(LUFS)과 최대 피크(dBTP) 측정 */
export function measureLoudness(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', `loudnorm=I=${TARGET.I}:TP=${TARGET.TP}:LRA=${TARGET.LRA}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
  const j = loudnormJson(r.stderr);
  return { integrated: Number(j.input_i), true_peak: Number(j.input_tp), lra: Number(j.input_lra), thresh: Number(j.input_thresh), offset: Number(j.target_offset) };
}

/** 영상은 그대로 두고 소리만 목표 음량으로 */
export function normalizeLoudness(input, output) {
  const m = measureLoudness(input);
  if (!Number.isFinite(m.integrated)) {
    // 완전 무음(테스트 모드) 등은 측정이 안 되므로 그대로 복사
    fs.copyFileSync(input, output);
    return { target: TARGET.I, before: null, after: null, skipped: 'silent' };
  }
  const af = `loudnorm=I=${TARGET.I}:TP=${TARGET.TP}:LRA=${TARGET.LRA}:measured_I=${m.integrated}:measured_TP=${m.true_peak}:measured_LRA=${m.lra}:measured_thresh=${m.thresh}:offset=${m.offset}:linear=true`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', input, '-map', '0', '-c:v', 'copy', '-af', af, '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', output]);
  const after = measureLoudness(output);
  return { target: TARGET.I, before: m.integrated, after: after.integrated, true_peak: after.true_peak };
}

cliMain(import.meta.url, ({ pos }) => {
  if (!pos[0]) throw new Error('사용법: loudness.mjs <입력> [출력]  (출력 없으면 측정만)');
  return pos[1] ? normalizeLoudness(pos[0], pos[1]) : measureLoudness(pos[0]);
});
