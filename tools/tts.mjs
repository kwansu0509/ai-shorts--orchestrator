// 장면별 내레이션 생성. 엔진: mock | http | command (config/tts.json)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { killTree, spawnShell, shellQuote } from './lib/proc.mjs';
import { applyPronunciation } from './pronounce.mjs';
import { alignConfig, transcribeFiles, alignWords, tailCheck, snapWordsToSpeech } from './whisper.mjs';
import { root, projectDir, readJson, writeJsonAtomic, cliMain, loadConfig } from './lib/paths.mjs';
import { probeDuration } from './audio-cut.mjs';
import { wordTimings, detectSilences } from './align.mjs';
import { FINISH_DEFAULTS, soundSegments, planCut, checkControl, applyCut } from './lib/narration-finish.mjs';

const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const fillDeep = (o, vars) => (typeof o === 'string' ? fill(o, vars) : Array.isArray(o) ? o.map((x) => fillDeep(x, vars)) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fillDeep(v, vars)])) : o);

/** 받은 오디오(wav/mp3 등)를 44.1kHz wav로 정규화 */
function toWav(inputFile, outFile, sr) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', inputFile, '-ar', String(sr), '-ac', '1', outFile]);
}

export { killTree };

async function withTimeout(ms, fn) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try { return await fn(ac.signal); }
  catch (e) { if (ac.signal.aborted) throw new Error(`TTS 시간 초과 (${ms / 1000}s)`); throw e; }
  finally { clearTimeout(timer); }
}

export async function synthesizeSpeech(text, outFile, config) {
  const sr = config.sample_rate ?? 44100;
  const timeoutMs = (config.timeout_sec ?? 120) * 1000;
  const voice = config.voices?.[config.lang ?? 'ko'] ?? '';
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));

  if (config.engine === 'mock') {
    const chars = text.replace(/\s/g, '').length;
    const dur = Math.max(1.0, chars * 0.18);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `anullsrc=r=${sr}:cl=mono`, '-t', dur.toFixed(3), outFile]);
  } else if (config.engine === 'http') {
    const h = config.http ?? {};
    const raw = await withTimeout(timeoutMs, async (signal) => {
      const res = await fetch(h.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fillDeep(h.body ?? { text: '{text}' }, { text, voice })), signal });
      if (!res.ok) {
        // GPT-SoVITS 등은 실패 이유를 JSON {"message": ...}로 돌려준다 → 그대로 보여준다
        let detail = '';
        try { const t = await res.text(); try { const j = JSON.parse(t); detail = [j.message, j.Exception].filter(Boolean).join(' / ') || t; } catch { detail = t; } } catch {}
        throw new Error(`TTS 서버 오류: HTTP ${res.status}${detail ? ` — ${detail.slice(0, 300)}` : ''}`);
      }
      const mode = h.response ?? 'audio';
      if (mode === 'audio') return Buffer.from(await res.arrayBuffer());
      const json = await res.json();
      const v = String(h.json_field ?? 'audio').split('.').reduce((o, k) => o?.[k], json);
      if (!v) throw new Error(`TTS 응답에 ${h.json_field} 필드가 없습니다`);
      if (mode === 'json-base64') return Buffer.from(v, 'base64');
      if (mode === 'json-path') return fs.readFileSync(v);
      throw new Error(`알 수 없는 http.response: ${mode}`);
    });
    const rawFile = path.join(tmp, 'raw');
    fs.writeFileSync(rawFile, raw);
    toWav(rawFile, outFile, sr);
  } else if (config.engine === 'command') {
    const textfile = path.join(tmp, 'text.txt');
    const rawOut = path.join(tmp, 'out.wav');
    fs.writeFileSync(textfile, text);
    // 경로에 공백이 있어도 되도록 따옴표로 감싼다(템플릿에 이미 따옴표가 있으면 그대로)
    const q = { textfile: shellQuote(textfile), outfile: shellQuote(rawOut) };
    const cmd = fill(String(config.command?.cmd ?? '').replace(/["']\{(textfile|outfile)\}["']/g, '{$1}'), { ...q, voice });
    await new Promise((resolve, reject) => {
      const p = spawnShell(cmd, { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      p.stderr.on('data', (d) => (err += d));
      const timer = setTimeout(() => { killTree(p); reject(new Error(`TTS 시간 초과 (${config.timeout_sec ?? 120}s)`)); }, timeoutMs);
      p.on('exit', (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`TTS 명령 실패 (코드 ${code}): ${err.slice(-300)}`)); });
    });
    if (!fs.existsSync(rawOut)) throw new Error('TTS 명령이 출력 파일을 만들지 않았습니다');
    toWav(rawOut, outFile, sr);
  } else {
    throw new Error(`알 수 없는 TTS 엔진: ${config.engine}`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return { file: outFile, duration_sec: probeDuration(outFile) };
}

/** 끝음절 보호 설정. mock이거나 config.tail_fix === false면 null(꺼짐). config.tail_fix가 객체면 기본값을 덮어쓴다 */
export function finishOptions(config) {
  if (config.engine === 'mock' || config.tail_fix === false) return null;
  return { ...FINISH_DEFAULTS, ...(typeof config.tail_fix === 'object' ? config.tail_fix : {}) };
}

/** 미끼 문장을 붙여 생성 → 미끼 앞에서 잘라 다듬기. 기준 미달이면 다시 생성하고, 끝내 안 되면 오류 */
export async function synthesizeFinished(text, outFile, config, o, label = '') {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-fin-'));
  const reasons = [];
  try {
    let controlSegs = null; // 미끼 없는 대조 음성의 소리 구간(한 번 만들어 재사용, 비교에서 걸리면 다시 만든다)
    for (let attempt = 1; attempt <= o.attempts; attempt++) {
      const raw = path.join(tmp, `raw-${attempt}.wav`);
      await synthesizeSpeech(text + o.bait, raw, config);
      const plan = planCut(soundSegments(raw), text, o);
      if (!plan.ok) { reasons.push(`시도 ${attempt}: ${plan.reason}`); continue; }
      let ctl = null;
      if (o.control) {
        if (!controlSegs) {
          const ctrl = path.join(tmp, `control-${attempt}.wav`);
          await synthesizeSpeech(text, ctrl, config);
          controlSegs = soundSegments(ctrl);
        }
        ctl = checkControl(plan, controlSegs, o);
        if (!ctl.ok) { reasons.push(`시도 ${attempt}: ${ctl.reason}`); controlSegs = null; continue; }
      }
      const lv = applyCut(raw, outFile, plan, config.sample_rate ?? 44100, o);
      return {
        file: outFile, duration_sec: probeDuration(outFile),
        finish: { attempt, rate: +plan.rate.toFixed(2), max_gap: +plan.maxGap.toFixed(2), speech_start: +(plan.speechStart - plan.ss).toFixed(3), lufs: +lv.I.toFixed(1), ...(ctl ? { control_ratio: +ctl.ratio.toFixed(2) } : {}) },
      };
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  throw new Error(`장면 ${label} 내레이션: ${o.attempts}번 생성해도 기준 미달 — ${reasons.join(' / ')}`);
}

export async function narrateProject(projectId) {
  const dir = projectDir(projectId);
  const config = loadConfig('tts');
  if (config.engine === 'mock' && process.env.SHORTS_ALLOW_MOCK !== '1' && !config.allow_mock) {
    throw new Error('TTS가 mock(무음 테스트 모드)입니다 — 실제 제작을 멈춥니다. Qwen3 서버를 켜고 PowerShell에서 copy config\\tts.qwen3.example.json config\\tts.local.json 후 node tools/tts.mjs --test "안녕하세요"로 확인하세요');
  }
  const script = readJson(path.join(dir, '03_script_final.json'));
  config.lang = script.lang ?? 'ko';
  const scenes = [];
  const spoken = [];
  const finish = finishOptions(config);
  for (const sc of script.scenes) {
    const rel = `05_narration/scene-${String(sc.id).padStart(2, '0')}.wav`;
    // 발음 사전: 숫자·작품번호·조성·사전 낱말을 한국어 읽기로(대본 파일은 그대로 둔다)
    const pron = applyPronunciation(sc.tts_text ?? sc.narration);
    const text = pron.text;
    spoken.push(text);
    const r = finish ? await synthesizeFinished(text, path.join(dir, rel), config, finish, sc.id) : await synthesizeSpeech(text, path.join(dir, rel), config);
    // 자막은 사람이 읽는 표기(narration) 기준으로 단어 시간을 맞춘다
    const scene = { id: sc.id, file: rel, duration_sec: +r.duration_sec.toFixed(3), words: wordTimings(sc.narration, path.join(dir, rel)) };
    if (r.finish) scene.finish = r.finish;
    if (pron.changed) scene.spoken_text = text;
    if (pron.leftover.length) scene.pronunciation_leftover = pron.leftover;
    scenes.push(scene);
  }
  // Whisper 정렬(켜져 있을 때만): 실제로 들린 시각으로 자막 단어 시간을 바꾼다. 실패해도 제작은 계속한다
  let whisper = null;
  const acfg = alignConfig();
  if (acfg.engine === 'whisper') {
    try {
      const res = await transcribeFiles(scenes.map((s) => path.join(dir, s.file)), acfg);
      const flags = [];
      let used = 0;
      scenes.forEach((s, i) => {
        const f = res.files[i];
        const a = alignWords(script.scenes[i].narration, f?.words, s.duration_sec);
        // 쉼이 단어 시간에 섞여 들어간 것을 걷어 낸다(쉬는 동안 다음 단어가 미리 켜지지 않게)
        if (a) {
          // 진짜 쉼(0.25초 이상)만 쓴다 — 더 짧은 무음은 ㅋ·ㅌ·ㅍ 같은 소리의 막힘일 수 있어 단어를 반으로 자를 위험이 있다.
          // 맨 앞 무음(0.15초)은 짧아서 따로 찾는다
          const wav = path.join(dir, s.file);
          const lead = detectSilences(wav, { minPause: 0.1 }).filter((x) => x.start <= 0.02);
          s.words = snapWordsToSpeech(a.words, [...lead, ...detectSilences(wav)]);
          used++;
        }
        s.align = a ? 'whisper' : 'silence';
        s.whisper = { ...tailCheck(spoken[i], f?.text ?? '', finish?.bait ?? ''), ...(a ? { matched_ratio: a.matched_ratio } : {}), heard: f?.text ?? '' };
        if (!s.whisper.tail_ok || s.whisper.bait_leak) flags.push(s.id);
      });
      whisper = { model: res.model, device: res.device, used, fallback: scenes.length - used, tail_flags: flags, ...(res.note ? { note: res.note } : {}) };
    } catch (e) {
      for (const s of scenes) s.align = 'silence';
      whisper = { error: String(e.message) };
    }
  }
  const warnings = scenes.filter((s) => s.pronunciation_leftover).map((s) => ({ scene_id: s.id, leftover: s.pronunciation_leftover }));
  const out = { lang: config.lang, engine: config.engine, scenes, ...(warnings.length ? { pronunciation_warnings: warnings } : {}), ...(whisper ? { whisper } : {}) };
  writeJsonAtomic(path.join(dir, '05_narration.json'), out);
  return out;
}

cliMain(import.meta.url, async ({ pos, opts }) => {
  if (opts.test) {
    // 연결 시험: node tools/tts.mjs --test "읽을 문장" → out/tts-test.wav
    const config = loadConfig('tts');
    config.lang ??= 'ko';
    const out = path.join(root(), 'out', 'tts-test.wav');
    const finish = opts.raw ? null : finishOptions(config); // --raw: 끝음절 보호 없이 그대로
    const pron = applyPronunciation(String(opts.test));
    const r = finish ? await synthesizeFinished(pron.text, out, config, finish, 'test') : await synthesizeSpeech(pron.text, out, config);
    return { engine: config.engine, file: r.file, duration_sec: +r.duration_sec.toFixed(2), ...(r.finish ? { finish: r.finish } : {}), ...(pron.changed ? { spoken_text: pron.text } : {}), ...(pron.leftover.length ? { pronunciation_leftover: pron.leftover } : {}) };
  }
  if (!pos[0]) throw new Error('사용법: tts.mjs <projectId> | --test "읽을 문장" [--raw]');
  return narrateProject(pos[0]);
});
