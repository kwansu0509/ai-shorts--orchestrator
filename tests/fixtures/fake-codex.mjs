// 테스트용 가짜 codex: `exec ... -C <dir> [-i <img>...] "<prompt>"`
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2);
const dir = a[a.indexOf('-C') + 1];
if (process.env.FAKE_CODEX_ARGS_OUT) fs.writeFileSync(process.env.FAKE_CODEX_ARGS_OUT, JSON.stringify(a));
if (process.env.FAKE_CODEX_MODE === 'nothing') process.exit(0);
// 실제 codex처럼 -i/--image 는 뒤에 오는 값을 모두 그림 파일로 받는다
const iIdx = a.findIndex((x) => x === '-i' || x === '--image');
const positional = iIdx >= 0 ? a.slice(0, iIdx) : a;
const prompt = positional.at(-1);
if (!prompt || !prompt.includes('Prompt:')) { process.stderr.write('Reading prompt from stdin...\nNo prompt provided via stdin.\n'); process.exit(1); }
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=1080x1920', '-frames:v', '1', path.join(dir, 'out.png')]);
