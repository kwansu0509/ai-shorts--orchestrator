// MusicXML → 선택 마디의 SVG + MIDI + 마디별 시간표 (Verovio)
import fs from 'node:fs';
import path from 'node:path';
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import ToneMidi from '@tonejs/midi';
import { cliMain } from './lib/paths.mjs';

const { Midi } = ToneMidi;
let modPromise;
const toolkit = async () => new VerovioToolkit(await (modPromise ??= createVerovioModule()));

function parseRange(r) {
  const m = /^(\d+)-(\d+)$/.exec(String(r));
  if (!m) throw new Error(`마디 범위 형식 오류: ${r} (예: 1-4)`);
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a < 1 || b < a) throw new Error(`마디 범위 오류: ${r}`);
  return [a, b];
}

export async function renderScore(musicxmlPath, { measures = '1-4', outDir }) {
  const [from, to] = parseRange(measures);
  const xml = fs.readFileSync(musicxmlPath, 'utf8');
  const tk = await toolkit();
  tk.setOptions({ pageWidth: 2100, adjustPageHeight: true, svgViewBox: true, breaks: 'none', scale: 60, header: 'none', footer: 'none', stemWidth: 0.4, staffLineWidth: 0.25, barLineWidth: 0.4 });
  if (!tk.loadData(xml)) throw new Error('악보를 읽지 못했습니다');

  // 전체 시간표에서 마디 시작 시각을 구한다
  const full = tk.renderToTimemap({ includeMeasures: true });
  const starts = full.filter((e) => e.measureOn).map((e) => ({ id: e.measureOn, t: e.tstamp / 1000 }));
  const end = Math.max(...full.map((e) => e.tstamp)) / 1000;
  if (to > starts.length) throw new Error(`악보에는 ${starts.length}마디뿐입니다 (요청: ${measures})`);
  const all = starts.map((s, i) => ({ n: i + 1, id: s.id, abs_start: s.t, abs_end: i + 1 < starts.length ? starts[i + 1].t : end }));
  const sel = all.slice(from - 1, to);
  const t0 = sel[0].abs_start;
  const t1 = sel.at(-1).abs_end;
  const out = sel.map((m) => ({ n: m.n, id: m.id, start_sec: +(m.abs_start - t0).toFixed(3), end_sec: +(m.abs_end - t0).toFixed(3), abs_start_sec: m.abs_start, abs_end_sec: m.abs_end }));

  // 선택 마디만 SVG로
  tk.select({ measureRange: `${from}-${to}` });
  tk.redoLayout();
  const svg = tk.renderToSVG(1);

  // MIDI는 전체를 받은 뒤 선택 구간만 잘라 0초부터 시작하게
  const midi = new Midi(Buffer.from(tk.renderToMIDI(), 'base64'));
  const cut = new Midi();
  cut.header.setTempo(midi.header.tempos[0]?.bpm ?? 120);
  for (const tr of midi.tracks) {
    const nt = cut.addTrack();
    for (const n of tr.notes) {
      if (n.time >= t0 - 1e-6 && n.time < t1 - 1e-6) {
        nt.addNote({ midi: n.midi, time: n.time - t0, duration: Math.min(n.duration, t1 - n.time), velocity: n.velocity });
      }
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  const files = { svg: path.join(outDir, 'score.svg'), midi: path.join(outDir, 'score.mid'), timemap: path.join(outDir, 'timemap.json') };
  fs.writeFileSync(files.svg, svg);
  fs.writeFileSync(files.midi, Buffer.from(cut.toArray()));
  fs.writeFileSync(files.timemap, JSON.stringify({ measures: out, duration_sec: +(t1 - t0).toFixed(3) }, null, 2));
  return { ...files, measures: out, duration_sec: +(t1 - t0).toFixed(3) };
}

cliMain(import.meta.url, async ({ pos, opts }) => {
  if (!pos[0] || !opts['out-dir']) throw new Error('사용법: score-render.mjs <score.musicxml> --measures 1-4 --out-dir <dir>');
  return renderScore(pos[0], { measures: opts.measures ?? '1-4', outDir: opts['out-dir'] });
});
