// 실제 Codex처럼 작업 폴더가 아니라 CODEX_HOME/generated_images/<thread>/ 에 PNG를 저장하는 가짜
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2);
const prompt = a.at(-1);
if (!prompt.includes('$imagegen')) process.exit(5);
if (!a.includes('--sandbox')) process.exit(6);
const dir = path.join(process.env.CODEX_HOME, 'generated_images', `thread-${Date.now()}`);
fs.mkdirSync(dir, { recursive: true });
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=1080x1920', '-frames:v', '1', path.join(dir, 'ig_1.png')]);
