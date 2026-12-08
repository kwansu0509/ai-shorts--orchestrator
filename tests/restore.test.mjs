// 새 PC로 옮길 때: 업로드 이력 복구, 템포를 캡처 그림에서 되살리기, 깃에 없는 파일 백업·복원
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { tempRoot } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const put = (root, rel, data = 'x') => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };

test('history restore: adds the seed videos once, before existing ones, marked restored', async () => {
  const root = tempRoot();
  const seedCount = JSON.parse(fs.readFileSync(path.join(REPO, 'company/history-restore.json'), 'utf8')).videos.length;
  const { restoreHistory, readHistory, addVideo } = await import('../tools/history.mjs');
  put(root, 'channel/history.json', JSON.stringify({ videos: [{ project_id: 'new1', composer: 'X', title: 'Y', uploaded: true }], discarded: [] }));
  const r = restoreHistory();
  assert.equal(r.added, seedCount);
  const h = readHistory();
  assert.equal(h.videos.length, seedCount + 1);
  assert.equal(h.videos.at(-1).project_id, 'new1'); // 복구분은 옛 영상이므로 앞에
  const restored = h.videos.filter((v) => v.restored);
  assert.equal(restored.length, seedCount);
  for (const v of restored) {
    assert.equal(v.uploaded, true);
    assert.ok(v.composer && v.title, JSON.stringify(v));
    assert.equal(v.layout_variant, null); // 모름 — 지어내지 않는다
  }
  assert.ok(restored.some((v) => v.composer === 'Ludwig van Beethoven'));
  assert.equal(restoreHistory().added, 0); // 두 번 돌려도 그대로
  assert.equal(readHistory().videos.length, seedCount + 1);
  void addVideo;
});

test('history restore: entries added to the seed later go after earlier restored ones, before new videos', async () => {
  const root = tempRoot();
  const { restoreHistory, readHistory } = await import('../tools/history.mjs');
  const seed = (n) => { const f = path.join(root, `seed${n}.json`); fs.writeFileSync(f, JSON.stringify({ note: '', videos: ['a', 'b', 'c'].slice(0, n).map((x) => ({ slug: x, composer: x, title: x })) })); return f; };
  put(root, 'channel/history.json', JSON.stringify({ videos: [{ project_id: 'new1', composer: 'X', title: 'Y', uploaded: true }], discarded: [] }));
  restoreHistory(seed(2));
  assert.equal(restoreHistory(seed(3)).added, 1);
  assert.deepEqual(readHistory().videos.map((v) => v.composer), ['a', 'b', 'c', 'X']);
});

function imagegenMock(root) {
  put(root, 'config/imagegen.json', JSON.stringify({ engine: 'mock' }));
}
function png(file, color = 'orange') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=200x200`, '-frames:v', '1', file]);
  return file;
}

test('character-poses --ref: redraws a clean base from a screenshot, then 5 poses', async () => {
  const root = tempRoot();
  imagegenMock(root);
  const shot = png(path.join(root, 'shot.png'));
  const { makePoses } = await import('../tools/character-poses.mjs');
  const r = await makePoses({ ref: shot, name: '템포' });
  assert.equal(r.made.length, 5);
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'assets/character/character.json'), 'utf8'));
  assert.equal(meta.name, '템포');
  assert.equal(meta.restored_from, 'shot.png');
  const base = path.join(root, 'assets/character', meta.base);
  assert.ok(fs.existsSync(base));
  assert.notDeepEqual(fs.readFileSync(base), fs.readFileSync(shot)); // 캡처를 그대로 쓰지 않고 깨끗이 다시 그림
  assert.ok(fs.existsSync(path.join(root, 'assets/character/ref-shot.png'))); // 원본 캡처도 보관
});

test('character-poses --ref --as-base: uses a clean picture as the base as is', async () => {
  const root = tempRoot();
  imagegenMock(root);
  const clean = png(path.join(root, 'clean.png'), 'blue');
  const { makePoses } = await import('../tools/character-poses.mjs');
  await makePoses({ ref: clean, name: '템포', asBase: true });
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'assets/character/character.json'), 'utf8'));
  assert.deepEqual(fs.readFileSync(path.join(root, 'assets/character', meta.base)), fs.readFileSync(clean));
});

test('character-poses --ref: missing file is a clear error', async () => {
  const root = tempRoot();
  imagegenMock(root);
  const { makePoses } = await import('../tools/character-poses.mjs');
  await assert.rejects(makePoses({ ref: path.join(root, 'nope.png') }), /찾을 수 없습니다/);
});

function seedPrivate(root) {
  put(root, 'assets/recordings/auto/a.flac', 'AUDIO');
  put(root, 'assets/recordings/catalog.json', '[{"id":"a"}]');
  put(root, 'assets/character/base.png', 'PNG');
  put(root, 'channel/history.json', '{"videos":[],"discarded":[]}');
  put(root, 'voice/ref.wav', 'VOICE');
  put(root, 'config/tts.local.json', '{}');
  put(root, 'config/youtube-token.json', '{"t":1}');
  put(root, 'config/qwen3.local.bat', 'set PY=x');
  put(root, 'config/tts.json', '{"engine":"mock"}'); // 저장소 기본값 — 백업 대상 아님
  put(root, 'projects/p1/final.mp4', 'VIDEO');
}

test('backup copies only what git does not have; second run copies only changes; projects opt-in', async () => {
  const root = tempRoot();
  seedPrivate(root);
  const dest = path.join(root, '..', `bk-${path.basename(root)}`);
  const { backup } = await import('../tools/backup.mjs');
  const r1 = backup(dest);
  const B = path.join(dest, 'Kwansu-backup');
  for (const f of ['assets/recordings/auto/a.flac', 'assets/recordings/catalog.json', 'assets/character/base.png', 'channel/history.json', 'voice/ref.wav', 'config/tts.local.json', 'config/youtube-token.json', 'config/qwen3.local.bat'])
    assert.ok(fs.existsSync(path.join(B, f)), f);
  assert.equal(fs.existsSync(path.join(B, 'config/tts.json')), false);
  assert.equal(fs.existsSync(path.join(B, 'projects')), false);
  assert.ok(r1.copied >= 8);
  assert.match(r1.warning, /로그인 정보/);
  assert.ok(fs.existsSync(path.join(B, 'backup-info.json')));
  assert.equal(backup(dest).copied, 0);
  put(root, 'channel/history.json', '{"videos":[{"x":1}],"discarded":[]}');
  assert.equal(backup(dest).copied, 1);
  backup(dest, { projects: true });
  assert.ok(fs.existsSync(path.join(B, 'projects/p1/final.mp4')));
});

test('backup refuses a destination inside the project folder', async () => {
  const root = tempRoot();
  seedPrivate(root);
  const { backup } = await import('../tools/backup.mjs');
  assert.throws(() => backup(path.join(root, 'out')), /프로젝트 폴더 밖/);
});

test('restore copies a backup into a fresh PC without overwriting unless --force', async () => {
  const oldRoot = tempRoot();
  seedPrivate(oldRoot);
  const dest = path.join(oldRoot, '..', `bk-${path.basename(oldRoot)}`);
  const { backup, restoreBackup } = await import('../tools/backup.mjs');
  backup(dest);
  const fresh = tempRoot();
  put(fresh, 'channel/history.json', '{"videos":[],"discarded":[],"fresh":true}');
  const r = restoreBackup(dest);
  assert.ok(fs.existsSync(path.join(fresh, 'voice/ref.wav')));
  assert.ok(fs.existsSync(path.join(fresh, 'assets/recordings/auto/a.flac')));
  assert.ok(r.skipped.includes('channel/history.json'));
  assert.match(fs.readFileSync(path.join(fresh, 'channel/history.json'), 'utf8'), /fresh/);
  restoreBackup(dest, { force: true });
  assert.doesNotMatch(fs.readFileSync(path.join(fresh, 'channel/history.json'), 'utf8'), /fresh/);
  assert.equal(fs.existsSync(path.join(fresh, 'backup-info.json')), false);
});

test('autoBackup: off without a destination, runs when config/backup.local.json has one', async () => {
  const root = tempRoot();
  seedPrivate(root);
  const { autoBackup } = await import('../tools/backup.mjs');
  assert.equal(autoBackup(), null);
  const dest = path.join(root, '..', `auto-${path.basename(root)}`);
  put(root, 'config/backup.local.json', JSON.stringify({ dest, after_upload: true }));
  const r = autoBackup();
  assert.ok(r.copied > 0);
  assert.ok(fs.existsSync(path.join(dest, 'Kwansu-backup/voice/ref.wav')));
  put(root, 'config/backup.local.json', JSON.stringify({ dest, after_upload: false }));
  assert.equal(autoBackup(), null);
});

test('backup keeps dated versions of history and catalog (last 10), only when the content changed', async () => {
  const root = tempRoot();
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'bkv-'));
  const hist = path.join(root, 'channel/history.json');
  const cat = path.join(root, 'assets/recordings/catalog.json');
  fs.mkdirSync(path.dirname(hist), { recursive: true }); fs.mkdirSync(path.dirname(cat), { recursive: true });
  fs.writeFileSync(cat, '[]');
  const { backup, listVersions, restoreBackup } = await import('../tools/backup.mjs');
  let t = Date.parse('2026-12-01T00:00:00Z');
  for (let i = 1; i <= 12; i++) {
    fs.writeFileSync(hist, JSON.stringify({ videos: Array(i).fill({}), discarded: [] }));
    const r = backup(dest, { now: new Date((t += 60000)) });
    assert.equal(r.versions_added, i === 1 ? 2 : 1, `run ${i}`); // 첫 번째만 catalog도 새 판
  }
  assert.equal(backup(dest, { now: new Date((t += 60000)) }).versions_added, 0); // 내용이 같으면 새 판 없음
  const v = listVersions(dest);
  assert.equal(v['channel/history.json'].length, 10);
  assert.equal(v['assets/recordings/catalog.json'].length, 1);
  // 가장 오래된 두 판(영상 1·2편)은 지워지고 3편짜리가 맨 앞
  const oldest = path.join(dest, 'Kwansu-backup/versions/channel/history.json', v['channel/history.json'][0]);
  assert.equal(JSON.parse(fs.readFileSync(oldest, 'utf8')).videos.length, 3);
  // 되살리기는 versions 폴더를 프로젝트에 풀지 않는다
  const root2 = tempRoot();
  restoreBackup(dest);
  assert.ok(fs.existsSync(path.join(root2, 'channel/history.json')));
  assert.ok(!fs.existsSync(path.join(root2, 'versions')));
});

test('restoreVersion puts one dated copy back and keeps the current file as a version first', async () => {
  const root = tempRoot();
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'bkr-'));
  const hist = path.join(root, 'channel/history.json');
  fs.mkdirSync(path.dirname(hist), { recursive: true });
  const { backup, listVersions, restoreVersion } = await import('../tools/backup.mjs');
  fs.writeFileSync(hist, '{"videos":[1,2,3],"discarded":[]}');
  backup(dest, { now: new Date('2026-12-01T00:00:00Z') });
  fs.writeFileSync(hist, '{"videos":[],"discarded":[]}'); // 이력이 비어 버린 사고
  backup(dest, { now: new Date('2026-12-02T00:00:00Z') });
  const [good] = listVersions(dest)['channel/history.json'];
  const r = restoreVersion(dest, 'channel/history.json', good);
  assert.equal(JSON.parse(fs.readFileSync(hist, 'utf8')).videos.length, 3);
  assert.equal(r.restored, 'channel/history.json');
  assert.throws(() => restoreVersion(dest, 'config/youtube-token.json', good), /버전을 두지 않는/);
  assert.throws(() => restoreVersion(dest, 'channel/history.json', '../../x.json'), /없는 버전/);
});
