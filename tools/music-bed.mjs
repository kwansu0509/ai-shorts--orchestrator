// 영상 전체에 깔 음악(bed) 만들기: 원곡의 start초부터 duration초 길이로 자르고,
// 원곡이 짧으면 반복해서 채운 뒤 앞뒤를 부드럽게(fade) 처리한다.
//   node tools/music-bed.mjs <원곡> <출력.wav> --start 0 --duration 56
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { probeDuration } from './audio-cut.mjs';
import { cliMain } from './lib/paths.mjs';

export function makeBed(src, out, { start = 0, duration, fade = 1.0 }) {
  if (!(duration > 0)) throw new Error('duration(초)이 필요합니다');
  const total = probeDuration(src);
  if (start >= total) throw new Error(`start(${start}s)가 원곡 길이(${total.toFixed(1)}s)보다 깁니다`);
  const looped = total - start < duration;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const input = looped ? ['-stream_loop', '-1', '-i', src, '-ss', String(start)] : ['-ss', String(start), '-i', src];
  const f = Math.min(fade, duration / 4);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...input, '-t', String(duration),
    '-af', `afade=t=in:st=0:d=${f},afade=t=out:st=${(duration - f).toFixed(3)}:d=${f}`, '-ar', '44100', '-ac', '2', out]);
  return { out, duration_sec: probeDuration(out), looped, source_duration_sec: +total.toFixed(2) };
}

cliMain(import.meta.url, ({ pos, opts }) => {
  if (!pos[0] || !pos[1] || !opts.duration) throw new Error('사용법: music-bed.mjs <원곡> <출력.wav> --start 0 --duration 56');
  return makeBed(pos[0], pos[1], { start: Number(opts.start ?? 0), duration: Number(opts.duration) });
});
