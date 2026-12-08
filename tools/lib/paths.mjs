import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 저장소 루트. 테스트는 SHORTS_ROOT로 임시 폴더를 쓴다. */
export function root() {
  return process.env.SHORTS_ROOT ? path.resolve(process.env.SHORTS_ROOT) : REPO;
}
export const REPO_DIR = REPO;

/**
 * 설정 읽기: 개인 설정 config/<name>.local.json(깃이 건드리지 않음)이 있으면 그것을, 없으면 저장소 기본값 config/<name>.json.
 * 예) Qwen3 목소리 → config/tts.local.json, Codex 그림 → config/imagegen.local.json
 */
export function configPath(name) {
  const local = path.join(root(), 'config', `${name}.local.json`);
  return fs.existsSync(local) ? local : path.join(root(), 'config', `${name}.json`);
}
export function loadConfig(name) {
  return JSON.parse(fs.readFileSync(configPath(name), 'utf8').replace(/^\uFEFF/, ''));
}
/** 개인 설정에 저장한다(없으면 기본값을 복사해서 시작) */
export function writeLocalConfig(name, data) {
  const file = path.join(root(), 'config', `${name}.local.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  return file;
}

// projects/ 아래의 단일 프로젝트 ID만 허용한다('.', '..', 슬래시 등으로 저장소 밖에 닿지 못하게)
export function assertProjectId(id) {
  if (typeof id !== 'string' || id === '.' || id === '..') throw new Error(`잘못된 프로젝트 ID: ${id}`);
  if (!/^[\w.\-가-힣]+$/.test(id)) throw new Error(`잘못된 프로젝트 ID: ${id}`);
  const base = path.resolve(root(), 'projects');
  const dir = path.resolve(base, id);
  if (!dir.startsWith(base + path.sep)) throw new Error(`잘못된 프로젝트 ID: ${id}`);
  return dir;
}

export function projectDir(id) {
  return assertProjectId(id);
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  // 윈도우는 다른 프로세스(대시보드·백신)가 파일을 읽는 순간 rename이 EPERM/EBUSY로 실패할 수 있어 잠깐 기다렸다 재시도
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; }
    catch (e) {
      if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (i + 1));
    }
  }
}

/** 간단한 인자 파서: 위치 인자 + --key value */
export function parseArgs(argv) {
  const pos = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opts[key] = true;
      else { opts[key] = next; i++; }
    } else pos.push(a);
  }
  return { pos, opts };
}

/** CLI 래퍼: 결과 JSON을 출력, 실패 시 {ok:false,error} + exit 1 */
export function cliMain(importMetaUrl, fn) {
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (process.argv[1] && same(path.resolve(process.argv[1]), fileURLToPath(importMetaUrl))) {
    Promise.resolve()
      .then(() => fn(parseArgs(process.argv.slice(2))))
      .then((res) => {
        process.stdout.write(JSON.stringify({ ok: true, ...(res ?? {}) }) + '\n');
      })
      .catch((err) => {
        process.stdout.write(JSON.stringify({ ok: false, error: String(err?.message ?? err) }) + '\n');
        process.exitCode = 1;
      });
  }
}
