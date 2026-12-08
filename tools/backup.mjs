// 깃(GitHub)에 없는 내 파일을 다른 폴더(USB·OneDrive 등)에 백업하고, 새 PC에서 되살린다.
//   node tools/backup.mjs D:\백업               → D:\백업\Kwansu-backup 에 바뀐 파일만 복사
//   node tools/backup.mjs D:\백업 --projects    → 만든 영상 프로젝트(projects/)까지 (용량 큼)
//   node tools/backup.mjs                       → config/backup.local.json 의 dest 로
//   node tools/backup.mjs --restore D:\백업      → 새 PC: 백업을 이 폴더로 복사(이미 있는 파일은 건너뜀, --force면 덮어씀)
//   node tools/backup.mjs --versions             → 이력·녹음 목록의 날짜별 판 보기(파일마다 최근 10개)
//   node tools/backup.mjs --restore-version channel/history.json --at 20261201-000100.json → 그 판으로 되돌리기
// 업로드가 끝날 때마다 자동 백업: config/backup.local.json 에 {"dest": "D:/백업"} (after_upload 기본 true)
import fs from 'node:fs';
import path from 'node:path';
import { root, readJson, writeJsonAtomic, cliMain } from './lib/paths.mjs';

const SUB = 'Kwansu-backup';
// 깃에 없는(또는 내 내용이 들어가는) 폴더
const DIRS = ['assets/recordings', 'assets/scores', 'assets/soundfonts', 'assets/character', 'channel', 'voice'];
// config 안의 개인 파일: *.local.json, *.local.bat, 유튜브·인스타 로그인 정보
const isPrivateConfig = (name) => /\.local\.(json|bat)$/i.test(name) || /^youtube-.*\.json$/i.test(name) || /^instagram-token\.json$/i.test(name);
export const WARNING = '백업에는 유튜브 로그인 정보와 내 목소리 녹음이 들어 있습니다. 본인만 쓰는 곳(본인 USB·본인 클라우드)에 두고, 공유 링크로 보내지 마세요.';

function walk(base, rel = '') {
  const abs = path.join(base, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
    if (e.name.endsWith('.tmp')) return [];
    const r = path.join(rel, e.name);
    return e.isDirectory() ? walk(base, r) : e.isFile() ? [r] : [];
  });
}

/** 백업할 파일 목록(root 기준 상대 경로) */
export function privateFiles({ projects = false } = {}) {
  const r = root();
  const files = DIRS.flatMap((d) => walk(r, d));
  const cfg = path.join(r, 'config');
  if (fs.existsSync(cfg)) files.push(...fs.readdirSync(cfg).filter(isPrivateConfig).map((n) => path.join('config', n)));
  if (projects) files.push(...walk(r, 'projects'));
  return files;
}

// USB(exFAT/FAT)는 시각이 2초 단위라 2초 안 차이는 같은 것으로 본다
const same = (a, b) => a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) <= 2000;

function copyIfChanged(src, dst, force = true) {
  const s = fs.statSync(src);
  if (fs.existsSync(dst)) {
    if (!force) return 'skipped';
    if (same(s, fs.statSync(dst))) return 'same';
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  fs.utimesSync(dst, s.atime, s.mtime);
  return 'copied';
}

function checkDest(dest) {
  if (!dest) throw new Error('백업할 폴더를 정하세요: node tools/backup.mjs D:\\백업  (또는 config/backup.local.json 의 dest)');
  const d = path.resolve(String(dest));
  const r = path.resolve(root());
  if (d === r || d.startsWith(r + path.sep)) throw new Error(`백업 폴더는 프로젝트 폴더 밖이어야 합니다: ${d}`);
  return d;
}

// 잘못 덮어쓰면 되돌리기 어려운 작은 파일은 날짜별 판을 따로 남긴다(파일마다 최근 KEEP개)
export const VERSIONED = ['channel/history.json', 'assets/recordings/catalog.json', 'assets/scores/catalog.json', 'channel/wishlist-extra.json'];
const KEEP = 10;
const VDIR = 'versions';
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const versionDir = (out, rel) => path.join(out, VDIR, ...rel.split('/'));
const versionsOf = (out, rel) => (fs.existsSync(versionDir(out, rel)) ? fs.readdirSync(versionDir(out, rel)).filter((n) => /^\d{8}-\d{6}\.json$/.test(n)).sort() : []);

function keepVersion(out, rel, now) {
  const src = path.join(root(), ...rel.split('/'));
  if (!fs.existsSync(src)) return false;
  const body = fs.readFileSync(src);
  const have = versionsOf(out, rel);
  if (have.length && fs.readFileSync(path.join(versionDir(out, rel), have.at(-1))).equals(body)) return false;
  fs.mkdirSync(versionDir(out, rel), { recursive: true });
  fs.writeFileSync(path.join(versionDir(out, rel), `${stamp(now)}.json`), body);
  for (const old of versionsOf(out, rel).slice(0, -KEEP)) fs.rmSync(path.join(versionDir(out, rel), old));
  return true;
}

export function backup(dest, { projects = false, now = new Date() } = {}) {
  const out = path.join(checkDest(dest), SUB);
  let copied = 0;
  const files = privateFiles({ projects });
  for (const rel of files) if (copyIfChanged(path.join(root(), rel), path.join(out, rel)) === 'copied') copied++;
  const added = VERSIONED.filter((rel) => keepVersion(out, rel, now)).length;
  writeJsonAtomic(path.join(out, 'backup-info.json'), { at: now.toISOString(), files: files.length, projects, from: root() });
  return { dest: out, files: files.length, copied, versions_added: added, warning: WARNING };
}

/** 날짜별 판 목록: { 'channel/history.json': ['20261201-000100.json', …(오래된 것부터)] } */
export function listVersions(dest) {
  const out = path.join(checkDest(dest), SUB);
  return Object.fromEntries(VERSIONED.map((rel) => [rel, versionsOf(out, rel)]).filter(([, v]) => v.length));
}

/** 날짜별 판 하나를 제자리에 되돌린다. 지금 파일은 먼저 새 판으로 남겨 둔다 */
export function restoreVersion(dest, rel, name, { now = new Date() } = {}) {
  const out = path.join(checkDest(dest), SUB);
  rel = String(rel).split(path.sep).join('/');
  if (!VERSIONED.includes(rel)) throw new Error(`버전을 두지 않는 파일입니다: ${rel} (가능: ${VERSIONED.join(', ')})`);
  if (!versionsOf(out, rel).includes(name)) throw new Error(`없는 버전: ${name} — node tools/backup.mjs --versions 로 목록을 확인하세요`);
  keepVersion(out, rel, now);
  const target = path.join(root(), ...rel.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(versionDir(out, rel), name), target);
  return { restored: rel, from: name };
}

export function restoreBackup(dest, { force = false } = {}) {
  const src = path.join(checkDest(dest), SUB);
  if (!fs.existsSync(path.join(src, 'backup-info.json'))) throw new Error(`백업을 찾을 수 없습니다: ${src} (backup-info.json 없음)`);
  let copied = 0;
  const skipped = [];
  for (const rel of walk(src)) {
    if (rel === 'backup-info.json' || rel.split(path.sep)[0] === VDIR) continue;
    const r = copyIfChanged(path.join(src, rel), path.join(root(), rel), force);
    if (r === 'copied') copied++;
    else if (r === 'skipped') skipped.push(rel.split(path.sep).join('/'));
  }
  return { from: src, copied, skipped, hint: skipped.length ? '이미 있는 파일은 건너뛰었습니다. 백업 것으로 덮어쓰려면 --force' : undefined };
}

/** 업로드 뒤 자동 백업. 설정이 없거나 dest가 비었거나 after_upload:false면 null */
export function autoBackup() {
  let cfg = null;
  for (const n of ['backup.local.json', 'backup.json']) {
    const f = path.join(root(), 'config', n);
    if (fs.existsSync(f)) { try { cfg = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { cfg = null; } break; }
  }
  if (!cfg?.dest || cfg.after_upload === false) return null;
  return backup(cfg.dest, { projects: Boolean(cfg.projects) });
}

const cfgDest = () => { try { return readJson(path.join(root(), 'config', fs.existsSync(path.join(root(), 'config/backup.local.json')) ? 'backup.local.json' : 'backup.json')).dest; } catch { return undefined; } };

cliMain(import.meta.url, ({ pos, opts }) => {
  if (opts.versions) return { versions: listVersions(opts.versions === true ? (pos[0] ?? cfgDest()) : opts.versions), hint: '되돌리기: node tools/backup.mjs --restore-version channel/history.json --at <파일이름> [백업폴더]' };
  if (opts['restore-version']) return restoreVersion(pos[0] ?? cfgDest(), opts['restore-version'], String(opts.at ?? ''));
  if (opts.restore) return restoreBackup(opts.restore === true ? pos[0] : opts.restore, { force: Boolean(opts.force) });
  let dest = pos[0];
  dest ??= cfgDest();
  return backup(dest, { projects: Boolean(opts.projects) });
});
