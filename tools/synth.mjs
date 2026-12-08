// MIDI → WAV. fluidsynth + 사운드폰트가 있으면 사용, 없으면 내장 합성기(사인파 배음 + ADSR)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { hasProgram } from './lib/proc.mjs';
import ToneMidi from '@tonejs/midi';
import { root, readJson, cliMain } from './lib/paths.mjs';
import { probeDuration } from './audio-cut.mjs';

const { Midi } = ToneMidi;
const SR = 44100;

function fluidsynthSetup() {
  if (!hasProgram('fluidsynth')) return null;
  const cat = path.join(root(), 'assets/soundfonts/catalog.json');
  const list = fs.existsSync(cat) ? readJson(cat) : [];
  const sf = list.find((e) => e.file && fs.existsSync(path.join(root(), e.file)));
  return sf ? path.join(root(), sf.file) : null;
}

function builtin(midiPath, outWav) {
  const midi = new Midi(fs.readFileSync(midiPath));
  const notes = midi.tracks.flatMap((t) => t.notes);
  if (!notes.length) throw new Error('MIDI에 음표가 없습니다');
  const R = 0.15;
  const len = Math.max(...notes.map((n) => n.time + n.duration)) + R;
  const buf = new Float32Array(Math.ceil(len * SR));
  const A = 0.01, D = 0.1, S = 0.7;
  for (const n of notes) {
    const f = 440 * 2 ** ((n.midi - 69) / 12);
    const i0 = Math.floor(n.time * SR);
    const nd = n.duration;
    const total = Math.floor((nd + R) * SR);
    for (let i = 0; i < total && i0 + i < buf.length; i++) {
      const t = i / SR;
      let env;
      if (t < A) env = t / A;
      else if (t < A + D) env = 1 - (1 - S) * ((t - A) / D);
      else if (t < nd) env = S;
      else env = S * Math.max(0, 1 - (t - nd) / R);
      const w = 2 * Math.PI * f * t;
      buf[i0 + i] += env * (n.velocity || 0.8) * (Math.sin(w) + 0.5 * Math.sin(2 * w) + 0.25 * Math.sin(3 * w));
    }
  }
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0 ? 10 ** (-1 / 20) / peak : 1;
  const pcm = Buffer.alloc(44 + buf.length * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + buf.length * 2, 4); pcm.write('WAVE', 8);
  pcm.write('fmt ', 12); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34);
  pcm.write('data', 36); pcm.writeUInt32LE(buf.length * 2, 40);
  for (let i = 0; i < buf.length; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i] * gain)) * 32767), 44 + i * 2);
  fs.mkdirSync(path.dirname(outWav), { recursive: true });
  fs.writeFileSync(outWav, pcm);
  return { peak: peak * gain };
}

export async function synthesize(midiPath, outWav) {
  const sf = fluidsynthSetup();
  if (sf) {
    fs.mkdirSync(path.dirname(outWav), { recursive: true });
    execFileSync('fluidsynth', ['-ni', '-F', outWav, '-r', String(SR), sf, midiPath]);
    return { out: outWav, duration_sec: probeDuration(outWav), engine: 'fluidsynth', peak: null };
  }
  const { peak } = builtin(midiPath, outWav);
  return { out: outWav, duration_sec: probeDuration(outWav), engine: 'builtin', peak };
}

cliMain(import.meta.url, async ({ pos }) => {
  if (!pos[0] || !pos[1]) throw new Error('사용법: synth.mjs <score.mid> <out.wav>');
  return synthesize(pos[0], pos[1]);
});
