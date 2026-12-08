import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { cliMain } from './lib/paths.mjs';

export function probeDuration(file) {
  if (!fs.existsSync(file)) throw new Error(`파일 없음: ${file}`);
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim();
  const d = Number(out);
  if (!Number.isFinite(d)) throw new Error(`길이 측정 실패: ${file}`);
  return d;
}

/** 녹음 구간을 잘라 44.1kHz 스테레오 wav로 저장하고 앞뒤 페이드 처리 */
export function cutAudio(input, output, { start, end, fade = 0.3 }) {
  start = Number(start); end = Number(end);
  if (!(end > start) || start < 0) throw new Error(`구간 오류: start(${start})는 0 이상이고 end(${end})보다 작아야 합니다`);
  const total = probeDuration(input);
  if (end > total + 0.05) throw new Error(`구간 끝(${end}s)이 녹음 길이(${total.toFixed(2)}s)를 넘습니다`);
  const len = end - start;
  const f = Math.min(fade, len / 4);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(start), '-t', String(len), '-i', input,
    '-af', `afade=t=in:st=0:d=${f},afade=t=out:st=${(len - f).toFixed(3)}:d=${f}`,
    '-ar', '44100', '-ac', '2', output]);
  return { out: output, duration_sec: probeDuration(output) };
}

cliMain(import.meta.url, ({ pos, opts }) => {
  const [input, output] = pos;
  if (!input || !output) throw new Error('사용법: audio-cut.mjs <in> <out.wav> --start S --end E [--fade F]');
  return cutAudio(input, output, { start: opts.start, end: opts.end, fade: opts.fade ? Number(opts.fade) : 0.3 });
});
