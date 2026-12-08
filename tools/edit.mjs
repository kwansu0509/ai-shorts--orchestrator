// 대본·내레이션·음원·비주얼을 묶어 Remotion이 읽는 타임라인(07_edit.json)을 만든다
import fs from 'node:fs';
import path from 'node:path';
import { REPO_DIR, root, projectDir, readJson, writeJsonAtomic, cliMain } from './lib/paths.mjs';
import { loadBrand, checkLength } from './brand.mjs';

const PAD = 0.3;

/** 장면별 캐릭터: 포즈 그림과 '말하는 구간' 길이. pose가 none이거나 캐릭터가 없으면 빈 객체 */
function characterFor(vis, character, narrFrames) {
  if (!character) return {};
  const pose = vis.character_pose ?? 'explain';
  if (pose === 'none') return {};
  const image = character.poses[pose] ?? character.poses.explain;
  if (!image) return {};
  return { character: { image, pose: character.poses[pose] ? pose : 'explain', talk_frames: narrFrames } };
}
const BED_VOLUME = 0.25;

export function buildEditSpec({ script, visuals, narration, music, fps = 30, timemaps = {}, opening = null, character = null }) {
  const narrById = new Map(narration.scenes.map((n) => [n.id, n]));
  const visById = new Map(visuals.scenes.map((v) => [v.id, v]));
  const segs = music?.segments ?? [];
  const scenes = [];
  const tracks = [];
  let cursor = 0;
  const narrationSpans = [];
  for (const sc of script.scenes) {
    const vis = visById.get(sc.id);
    if (!vis) throw new Error(`장면 ${sc.id}: 06_visuals.json에 비주얼이 없습니다`);
    const narr = narrById.get(sc.id);
    if (!narr) throw new Error(`장면 ${sc.id}: 05_narration.json에 내레이션이 없습니다`);
    const narrFrames = Math.ceil(narr.duration_sec * fps);
    const show = segs.find((s) => s.scene_id === sc.id && s.role === 'showcase');
    const bed = segs.find((s) => s.scene_id === sc.id && s.role === 'bed');
    const showSec = show ? show.end_sec - show.start_sec : 0;
    const sec = narr.duration_sec + showSec + PAD;
    const duration = Math.ceil(sec * fps);
    const props = { ...vis.props };
    if (vis.type === 'score-highlight' && props.timemap && timemaps[props.timemap]) props.measures = timemaps[props.timemap].measures;
    // 실제 녹음(A)은 연주 템포가 악보와 달라 마디별 동기화가 어긋나므로 지정 마디 전체를 고정 강조
    if (vis.type === 'score-highlight' && (music?.mode === 'A' || music?.bed)) props.static_highlight = true;
    scenes.push({
      id: sc.id, start_frame: cursor, duration_frames: duration, type: vis.type, props,
      ...(vis.image_file ? { image_file: vis.image_file } : {}), ...(vis.score_svg ? { score_svg: vis.score_svg } : {}),
      caption: sc.narration, narration_src: narr.file, music_offset_frames: show ? narrFrames : 0,
      ...(narr.words ? { words: narr.words } : {}),
      ...characterFor(vis, character, narrFrames),
    });
    if (music?.bed) {
      // 덕킹은 실제로 말하는 구간(첫 단어 시작~마지막 단어 끝)에만. 앞뒤 무음까지 덮으면 음악이 비는 구간이 생긴다.
      const w = narr.words?.length ? narr.words : null;
      const from = w ? Math.floor(w[0].start * fps) : 0;
      const to = w ? Math.min(narrFrames, Math.ceil(w[w.length - 1].end * fps)) : narrFrames;
      narrationSpans.push({ from: cursor + from, to: cursor + Math.max(from, to) });
    }
    else if (show) tracks.push({ src: show.file, start_frame: cursor + narrFrames, duration_frames: Math.round(showSec * fps), trim_start_sec: show.start_sec, volume: 1.0, scene_id: sc.id });
    if (bed && !music?.bed) tracks.push({ src: bed.file, start_frame: cursor, duration_frames: Math.min(duration, Math.round((bed.end_sec - bed.start_sec) * fps)), trim_start_sec: bed.start_sec, volume: BED_VOLUME, scene_id: sc.id });
    cursor += duration;
  }
  // 영상 전체에 깔리는 음악: 한 트랙으로 처음부터 끝까지, 말하는 구간에서 자동으로 작아진다
  if (music?.bed) {
    tracks.length = 0;
    tracks.push({ src: music.bed.file, start_frame: 0, duration_frames: cursor, trim_start_sec: 0, volume: 1, bed: true, narration_spans: narrationSpans, scene_id: null });
  }
  const spec = { fps, width: 1080, height: 1920, palette: visuals.palette, layout_variant: visuals.layout_variant, scenes, music: tracks, total_frames: cursor };
  // 채널 오프닝: 첫 장면 위에 겹쳐 뜬다(영상 길이는 그대로)
  if (character) spec.character = { name: character.name, size: character.size, position: character.position };
  if (opening) {
    spec.opening = { text: opening.text, start_frame: 0, duration_frames: Math.min(cursor, Math.round(opening.duration_sec * fps)), sting: opening.sting, sting_volume: opening.sting_volume };
  }
  return spec;
}

export function buildProjectEdit(projectId) {
  const dir = projectDir(projectId);
  const r = (f) => readJson(path.join(dir, f));
  const visuals = r('06_visuals.json');
  const timemaps = {};
  for (const v of visuals.scenes) {
    const tm = v.props?.timemap;
    if (tm && fs.existsSync(path.join(dir, tm))) timemaps[tm] = readJson(path.join(dir, tm));
  }
  const music = fs.existsSync(path.join(dir, '04_music.json')) ? r('04_music.json') : { segments: [] };
  // 시그니처 소리를 프로젝트 폴더로 복사(렌더는 프로젝트 폴더만 읽는다)
  const brand = loadBrand().opening;
  let opening = null;
  if (brand?.text) {
    const rel = '07_brand/sting.wav';
    const src = path.join(REPO_DIR, brand.sting);
    if (fs.existsSync(src)) { fs.mkdirSync(path.join(dir, '07_brand'), { recursive: true }); fs.copyFileSync(src, path.join(dir, rel)); }
    // 0초에 소리가 겹치지 않게 시그니처 소리는 끌 수 있다(sting_enabled: false). 상단 배지는 그대로
    opening = { ...brand, sting: brand.sting_enabled !== false && fs.existsSync(src) ? rel : null };
  }
  // 캐릭터 포즈 그림을 프로젝트 폴더로 복사
  let character = null;
  const cb = loadBrand().character;
  const cmeta = path.join(root(), cb?.dir ?? 'assets/character', 'character.json');
  if (cb?.enabled && fs.existsSync(cmeta)) {
    const meta = readJson(cmeta);
    const poses = {};
    fs.mkdirSync(path.join(dir, '07_brand', 'character'), { recursive: true });
    for (const [pose, file] of Object.entries(meta.poses ?? {})) {
      const src = path.join(path.dirname(cmeta), file);
      if (!fs.existsSync(src)) continue;
      fs.copyFileSync(src, path.join(dir, '07_brand', 'character', file));
      poses[pose] = `07_brand/character/${file}`;
    }
    if (Object.keys(poses).length) character = { name: meta.name ?? cb.name, size: cb.size, position: cb.position, poses };
  }
  const spec = buildEditSpec({ script: r('03_script_final.json'), visuals, narration: r('05_narration.json'), music, timemaps, opening, character });
  const mb = loadBrand().music_bed;
  if (mb) spec.duck = { duck: mb.duck_volume, full: mb.full_volume, ramp: mb.ramp_frames, ...(mb.intro_duck !== undefined ? { intro_frames: Math.round((mb.intro_seconds ?? 3) * spec.fps), intro_duck: mb.intro_duck } : {}) };
  writeJsonAtomic(path.join(dir, '07_edit.json'), spec);
  const duration_sec = +(spec.total_frames / spec.fps).toFixed(2);
  return { total_frames: spec.total_frames, duration_sec, length_check: checkLength(duration_sec) };
}

cliMain(import.meta.url, ({ pos }) => {
  if (!pos[0]) throw new Error('사용법: edit.mjs <projectId>');
  return buildProjectEdit(pos[0]);
});
