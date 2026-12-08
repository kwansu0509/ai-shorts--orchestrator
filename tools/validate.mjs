import fs from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';
import { root, projectDir, readJson, REPO_DIR, cliMain } from './lib/paths.mjs';

export const VISUAL_TYPES = readJson(path.join(REPO_DIR, 'video/src/scenes/types.json'));

export const ARTIFACT_FILES = {
  brief: '01_brief.json', script: '02_script.json', factcheck: '03_factcheck.json',
  script_final: '03_script_final.json', music: '04_music.json', narration: '05_narration.json',
  visuals: '06_visuals.json', review: '08_review.json', metadata: '09_metadata.json',
};
const SCHEMA_OF = { ...Object.fromEntries(Object.keys(ARTIFACT_FILES).map((k) => [k, k])), script_final: 'script', catalog_recording: 'catalog-recording' };

const ajv = new Ajv({ allErrors: true });
const compiled = {};
function schemaFor(name) {
  if (!(name in SCHEMA_OF)) throw new Error(`알 수 없는 산출물: ${name}`);
  const s = SCHEMA_OF[name];
  compiled[s] ??= ajv.compile(readJson(path.join(REPO_DIR, 'company/schemas', `${s}.json`)));
  return compiled[s];
}

const VOCAL_B = '성악곡은 음원 B(악보 합성)를 쓸 수 없습니다 — 실제 녹음(A)만 허용';

export function validateArtifact(name, data, ctx = {}) {
  const v = schemaFor(name);
  const errors = [];
  if (!v(data)) for (const e of v.errors) errors.push(`${e.instancePath || '/'} ${e.message}`);
  if (errors.length) return { ok: false, errors };

  if (['brief', 'script', 'script_final'].includes(name) && data.piece?.vocal && data.audio_mode === 'B') errors.push(VOCAL_B);
  if (['script', 'script_final'].includes(name)) {
    for (const sc of data.scenes) {
      if (!VISUAL_TYPES.includes(sc.visual.type)) errors.push(`알 수 없는 visual.type: ${sc.visual.type} (장면 ${sc.id})`);
      if (sc.music.role !== 'none' && (!sc.music.source_ref || !sc.music.range)) errors.push(`장면 ${sc.id}: 음악 구간(source_ref, range)이 필요합니다`);
      if (sc.music.range && sc.music.range.end_sec <= sc.music.range.start_sec) errors.push(`장면 ${sc.id}: 음악 구간 end_sec가 start_sec보다 커야 합니다`);
    }
  }
  if (['script', 'script_final'].includes(name)) {
    // 개선 지침 v1 1번: 첫 장면 화면 문구는 15자 안팎(6~22자), 2줄 이내의 훅
    const hook = String(data.scenes[0]?.on_screen_text ?? '');
    const letters = hook.replace(/\s+/g, '').length;
    if (letters < 6 || letters > 22 || hook.split('\n').length > 2) errors.push(`첫 장면 화면 문구(훅)는 공백 빼고 6~22자, 2줄 이내여야 합니다 (지금 ${letters}자: "${hook}")`);
  }
  if (name === 'visuals') {
    for (const sc of data.scenes) if (!VISUAL_TYPES.includes(sc.type)) errors.push(`알 수 없는 visual.type: ${sc.type} (장면 ${sc.id})`);
    const first = data.scenes[0];
    if (first && first.type !== 'hook') errors.push(`첫 장면은 type "hook"이어야 합니다 (지금 ${first.type}) — 0초부터 배경 이미지와 훅 문구가 보이게`);
    if (first && first.type === 'hook' && !first.image_file && first.props?.background !== 'staff') errors.push('첫 장면(hook)에 배경 이미지(image_file)가 없습니다 — Codex 이미지가 실패했으면 props.background를 "staff"로');
  }
  if (name === 'music' && data.mode === 'B' && ctx.brief?.piece?.vocal) errors.push(VOCAL_B);
  if (name === 'metadata') {
    // yt-seo 원칙: 사람이 실제로 검색할 말 3개가 제목 + 설명 첫 두 줄(검색 결과·"더보기" 위)에 들어가야 한다
    const n = (s) => String(s).toLowerCase().replace(/\s+/g, '');
    const hay = n(`${data.title}\n${String(data.description).split('\n').slice(0, 2).join('\n')}`);
    for (const q of data.search_queries ?? []) {
      const missing = q.split(/\s+/).filter(Boolean).filter((w) => !hay.includes(n(w)));
      if (missing.length) errors.push(`검색어 "${q}"의 [${missing.join(', ')}]가 제목이나 설명 첫 두 줄에 없습니다`);
    }
    // 고정 댓글은 영상 끝 댓글 유도 멘트를 그대로 반복하지 않는다(시청자에게 새 질문이어야 함)
    if (data.pinned_comment) {
      const endings = (readJson(path.join(REPO_DIR, 'company/brand.json')).endings ?? []).map((e) => n(e.text));
      if (endings.includes(n(data.pinned_comment))) errors.push('고정 댓글이 영상 끝 댓글 유도 멘트와 같습니다 — 영상 내용과 연결된 새 질문으로 쓰세요');
    }
  }
  if (name === 'music') {
    // 자동 수집 녹음은 사람이 대시보드에서 [사용]을 누른 것만 쓸 수 있다
    const catFile = path.join(root(), 'assets/recordings/catalog.json');
    const cat = fs.existsSync(catFile) ? readJson(catFile) : [];
    const refs = new Set([...(data.segments ?? []).map((s) => s.source_ref), data.bed?.source_ref].filter(Boolean));
    for (const ref of refs) {
      const e = cat.find((x) => x.id === ref);
      if (!e) continue; // 악보 등 녹음이 아닌 것
      const review = e.review ?? (e.auto_collected ? 'pending' : 'approved');
      if (review !== 'approved') errors.push(`녹음 ${ref}은(는) 아직 검토되지 않았습니다(${review}). 대시보드 "음원 라이브러리"에서 [사용]을 눌러야 쓸 수 있습니다`);
    }
  }
  if (name === 'review' && data.verdict === 'pass') {
    if (data.verdict === 'pass' && data.checks.single_focus !== true) errors.push('통과하려면 checks.single_focus(모든 장면이 thesis 하나에 모였는지)를 확인해 true로 적어야 합니다');
    const failed = Object.entries(data.checks).filter(([, v]) => v !== true).map(([k]) => k);
    if (failed.length) errors.push(`통과(pass)인데 실패한 점검이 있습니다: ${failed.join(', ')}`);
  }
  return { ok: errors.length === 0, errors };
}

cliMain(import.meta.url, ({ pos }) => {
  const [id, name] = pos;
  if (!id || !name) throw new Error('사용법: validate.mjs <projectId> <artifact>');
  const dir = projectDir(id);
  const file = path.join(dir, ARTIFACT_FILES[name] ?? '');
  if (!ARTIFACT_FILES[name]) throw new Error(`알 수 없는 산출물: ${name}`);
  if (!fs.existsSync(file)) throw new Error(`파일 없음: ${ARTIFACT_FILES[name]}`);
  const briefFile = path.join(dir, ARTIFACT_FILES.brief);
  const ctx = fs.existsSync(briefFile) ? { brief: readJson(briefFile) } : {};
  const r = validateArtifact(name, readJson(file), ctx);
  if (!r.ok) throw new Error(`${ARTIFACT_FILES[name]} 검증 실패: ${r.errors.join(' | ')}`);
  return { artifact: name, file: ARTIFACT_FILES[name] };
});
