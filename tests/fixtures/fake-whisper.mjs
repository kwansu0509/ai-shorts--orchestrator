// 테스트용 가짜 Whisper: whisper-align.py 와 같은 인자를 받아 같은 모양의 JSON을 낸다.
// FAKE_WHISPER_TEXT = {"파일이름(확장자 제외)": "들은 문장"} (없으면 "가짜 문장"), 단어마다 0.5초.
// FAKE_WHISPER_GPU_CRASH=1 이면 --device cpu 가 아닐 때 죽는다(그래픽카드 라이브러리 없음 흉내).
import path from 'node:path';
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const files = args.filter((a) => /\.wav$/i.test(a));
const device = opt('--device') ?? 'auto';
if (process.env.FAKE_WHISPER_GPU_CRASH === '1' && device !== 'cpu') { process.stderr.write('Could not load library cudnn_ops64_9.dll'); process.exit(3); }
const texts = JSON.parse(process.env.FAKE_WHISPER_TEXT ?? '{}');
const out = files.map((f) => {
  const text = texts[path.basename(f, '.wav')] ?? '가짜 문장';
  const words = text.split(/\s+/).filter(Boolean).map((w, i) => ({ text: w, start: 0.2 + i * 0.5, end: 0.2 + i * 0.5 + 0.4, prob: 0.9 }));
  return { file: f, text, words };
});
process.stdout.write('some library noise\n' + JSON.stringify({ ok: true, model: opt('--model'), device: device === 'auto' ? 'cuda' : device, files: out }) + '\n');
