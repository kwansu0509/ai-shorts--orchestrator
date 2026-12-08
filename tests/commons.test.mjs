import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isAllowedLicense, searchCommons } from '../tools/collect-commons.mjs';

test('license filter', () => {
  const cases = { 'Public domain': true, 'CC0': true, 'CC BY 4.0': true, 'CC BY 2.0': true, 'CC-BY-3.0': true,
    'CC BY-SA 4.0': false, 'CC BY-NC 3.0': false, 'CC BY-ND 4.0': false, '': false, 'GFDL': false };
  for (const [k, v] of Object.entries(cases)) assert.equal(isAllowedLicense(k), v, k);
});

test('searchCommons parses API response with injected fetch', async () => {
  const body = fs.readFileSync(new URL('./fixtures/commons-response.json', import.meta.url), 'utf8');
  let calledUrl;
  const fetch = async (url, opts) => { calledUrl = url; assert.match(opts.headers['User-Agent'], /shorts-company/); return { ok: true, json: async () => JSON.parse(body) }; };
  const items = await searchCommons('Mozart Lacrimosa', { fetch });
  assert.match(calledUrl, /generator=search/);
  assert.match(calledUrl, /filetype%3Aaudio/);
  assert.equal(items.length, 2);
  const pd = items.find((i) => i.license === 'Public domain');
  assert.equal(pd.artist, 'Some Choir & Orchestra');
  assert.equal(pd.description, 'Lacrimosa from the Requiem');
  assert.equal(pd.page_url, 'https://commons.wikimedia.org/wiki/File:Mozart_-_Requiem_-_Lacrimosa.ogg');
  assert.ok(items.some((i) => i.license === 'CC BY-SA 4.0'));
});

test('searchCommons throws on HTTP error', async () => {
  const fetch = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(searchCommons('x', { fetch }), /403/);
});

test('collect keeps only allowed licenses, downloads, registers in catalog', async () => {
  const { tempRoot } = await import('./helpers.mjs');
  const { execFileSync } = await import('node:child_process');
  const os = await import('node:os');
  const path = await import('node:path');
  const { collect } = await import('../tools/collect-commons.mjs');
  const { findRecordings } = await import('../tools/library.mjs');
  tempRoot();
  const ogg = path.join(os.tmpdir(), `t-${Date.now()}.ogg`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-c:a', 'libvorbis', ogg]);
  const audio = fs.readFileSync(ogg);
  const body = JSON.parse(fs.readFileSync(new URL('./fixtures/commons-response.json', import.meta.url), 'utf8'));
  const fetch = async (url) => url.startsWith('https://commons')
    ? { ok: true, json: async () => body }
    : { ok: true, arrayBuffer: async () => audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.length) };
  const r = await collect({ composer: 'Mozart', title: 'Lacrimosa', vocal: true, fetch });
  assert.equal(r.accepted.length, 1);
  assert.ok(r.rejected.some((x) => x.reason.includes('CC BY-SA')));
  const cat = findRecordings({ composer: 'mozart' });
  assert.equal(cat.length, 1);
  assert.equal(cat[0].auto_collected, true);
  assert.equal(cat[0].vocal, true);
  assert.ok(Math.abs(cat[0].duration_sec - 2) < 0.1);
  assert.match(cat[0].credit_text, /Wikimedia Commons/);
});

test('Commons author equal to the composer is not taken as the performer', async () => {
  const { performerFrom } = await import('../tools/collect-commons.mjs');
  assert.equal(performerFrom('Franz Liszt', 'Franz Liszt'), '미상');
  assert.equal(performerFrom('Ferenc Liszt', 'Franz Liszt'), '미상');
  assert.equal(performerFrom('Liszt', 'Franz Liszt'), '미상');
  assert.equal(performerFrom('', 'Franz Liszt'), '미상');
  assert.equal(performerFrom('Romuald Greiss', 'Franz Liszt'), 'Romuald Greiss');
});

test('credit text names composer, piece and performer; collected description is kept', async () => {
  const { tempRoot } = await import('./helpers.mjs');
  const { execFileSync } = await import('node:child_process');
  const os = await import('node:os');
  const path = await import('node:path');
  const { collect } = await import('../tools/collect-commons.mjs');
  const { findRecordings } = await import('../tools/library.mjs');
  tempRoot();
  const ogg = path.join(os.tmpdir(), `t2-${Date.now()}.ogg`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=1', '-c:a', 'libvorbis', ogg]);
  const audio = fs.readFileSync(ogg);
  const body = { query: { pages: { 1: { title: 'File:Liszt-La_Campanella-Greiss.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/x/Liszt-La_Campanella-Greiss.ogg', mime: 'application/ogg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Liszt-La_Campanella-Greiss.ogg',
    extmetadata: { LicenseShortName: { value: 'Public domain' }, Artist: { value: 'Franz Liszt' }, ImageDescription: { value: 'w wykonaniu Romualda Greissa' } } }] } } } };
  const fetch = async (url) => url.startsWith('https://commons')
    ? { ok: true, json: async () => body }
    : { ok: true, arrayBuffer: async () => audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.length) };
  await collect({ composer: 'Franz Liszt', title: 'La Campanella', fetch });
  const [rec] = findRecordings({ title: 'campanella' });
  assert.equal(rec.performer, '미상');
  assert.equal(rec.description, 'w wykonaniu Romualda Greissa');
  assert.equal(rec.credit_text, 'Franz Liszt: La Campanella — 연주: 미상, Public domain (Wikimedia Commons: https://commons.wikimedia.org/wiki/File:Liszt-La_Campanella-Greiss.ogg)');
});

test('setPerformer fixes the performer and rebuilds the credit, also for old entries', async () => {
  const { tempRoot } = await import('./helpers.mjs');
  const path = await import('node:path');
  const root = tempRoot();
  const dir = path.join(root, 'assets/recordings');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify([{ id: 'old', composer: 'Franz Liszt', title: 'La Campanella — Liszt-La Campanella-Greiss.ogg', performer: 'Franz Liszt', source: 'commons', page_url: 'https://commons.wikimedia.org/wiki/File:L.ogg', license: 'Public domain', credit_text: 'Liszt-La Campanella-Greiss.ogg — Franz Liszt, Public domain', vocal: false, file: 'assets/recordings/auto/L.ogg', duration_sec: 372, auto_collected: true, review: 'pending' }]));
  const { setPerformer, findRecordings } = await import('../tools/library.mjs');
  const e = setPerformer('old', '  Romuald Greiss ');
  assert.equal(e.performer, 'Romuald Greiss');
  assert.equal(findRecordings({ title: 'campanella' })[0].credit_text, 'Franz Liszt: La Campanella — 연주: Romuald Greiss, Public domain (Wikimedia Commons: https://commons.wikimedia.org/wiki/File:L.ogg)');
  assert.throws(() => setPerformer('old', '   '), /연주자/);
  assert.throws(() => setPerformer('nope', 'X'), /없는 녹음/);
});

async function collectWith(pages, { download }) {
  const { tempRoot } = await import('./helpers.mjs');
  const { execFileSync } = await import('node:child_process');
  const os = await import('node:os');
  const path = await import('node:path');
  const { collect } = await import('../tools/collect-commons.mjs');
  tempRoot();
  const ogg = path.join(os.tmpdir(), `t3-${Date.now()}-${Math.random()}.ogg`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=1', '-c:a', 'libvorbis', ogg]);
  const audio = fs.readFileSync(ogg);
  const ok = { ok: true, status: 200, arrayBuffer: async () => audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.length) };
  const body = { query: { pages: Object.fromEntries(pages.map((p, i) => [i, { title: `File:${p.name}`, imageinfo: [{ url: `https://upload.wikimedia.org/x/${p.name}`, mime: p.mime, descriptionurl: `https://commons.wikimedia.org/wiki/File:${p.name}`, extmetadata: { LicenseShortName: { value: 'Public domain' }, Artist: { value: 'Someone Else' } } }] }])) } };
  const waits = [];
  const fetch = async (url) => (url.startsWith('https://commons') ? { ok: true, json: async () => body } : download(url, ok));
  const r = await collect({ composer: 'Frédéric Chopin', title: 'Nocturne', fetch, sleep: async (ms) => { waits.push(ms); } });
  return { r, waits };
}

test('MIDI files are not taken as recordings', async () => {
  const { r } = await collectWith([{ name: 'Nocturne.mid', mime: 'audio/midi' }, { name: 'Nocturne2.midi', mime: 'audio/x-midi' }, { name: 'Real.ogg', mime: 'application/ogg' }], { download: (u, ok) => ok });
  assert.equal(r.accepted.length, 1);
  assert.equal(r.rejected.filter((x) => /MIDI/.test(x.reason)).length, 2);
});

test('HTTP 429 waits (Retry-After when given) and retries; downloads are spaced out', async () => {
  let n = 0;
  const { r, waits } = await collectWith([{ name: 'A.ogg', mime: 'application/ogg' }, { name: 'B.ogg', mime: 'application/ogg' }], {
    download: (u, ok) => {
      n++;
      if (u.endsWith('A.ogg') && n === 1) return { ok: false, status: 429, headers: new Headers({ 'retry-after': '7' }) };
      if (u.endsWith('A.ogg') && n === 2) return { ok: false, status: 429 };
      return ok;
    },
  });
  assert.equal(r.accepted.length, 2);
  assert.ok(waits.includes(7000), JSON.stringify(waits));
  assert.ok(waits.some((w) => w >= 10000 && w !== 7000), JSON.stringify(waits));
  assert.ok(waits.filter((w) => w > 0 && w < 5000).length >= 1, 'pause between downloads');
});

test('HTTP 429 that never clears gives up after retries with a clear reason', async () => {
  const { r, waits } = await collectWith([{ name: 'A.ogg', mime: 'application/ogg' }], { download: () => ({ ok: false, status: 429 }) });
  assert.equal(r.accepted.length, 0);
  assert.match(r.rejected[0].reason, /429.*잠시 후 다시/);
  assert.equal(waits.filter((w) => w >= 10000).length, 3);
});

test('collect skips recordings shorter than minSec, deletes the file and keeps looking', async () => {
  const { tempRoot } = await import('./helpers.mjs');
  const { execFileSync } = await import('node:child_process');
  const os = await import('node:os');
  const path = await import('node:path');
  const { collect } = await import('../tools/collect-commons.mjs');
  const { findRecordings } = await import('../tools/library.mjs');
  const root = tempRoot();
  const mk = (sec) => { const f = path.join(os.tmpdir(), `t-${Date.now()}-${sec}.ogg`); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=440:d=${sec}`, '-c:a', 'libvorbis', f]); const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const page = (n) => ({ title: `File:Piece ${n}.ogg`, imageinfo: [{ url: `https://upload.wikimedia.org/x/Piece_${n}.ogg`, mime: 'application/ogg', descriptionurl: `https://commons.wikimedia.org/wiki/File:Piece_${n}.ogg`, extmetadata: { LicenseShortName: { value: 'Public domain' } } }] });
  const body = { query: { pages: { 1: { ...page('short'), index: 1 }, 2: { ...page('full'), index: 2 } } } };
  const audio = { short: mk(2), full: mk(5) };
  const fetch = async (url) => url.startsWith('https://commons') ? { ok: true, json: async () => body } : { ok: true, arrayBuffer: async () => audio[/short/.test(url) ? 'short' : 'full'] };
  const r = await collect({ composer: 'X', title: 'Piece', fetch, sleep: async () => {}, minSec: 4 });
  assert.deepEqual(r.accepted.map((a) => a.id), ['commons-Piece_full']);
  const short = r.rejected.find((x) => /short/.test(x.title));
  assert.match(short.reason, /너무 짧음 \(2초 < 4초\)/);
  assert.equal(short.too_short, true);
  assert.ok(!fs.existsSync(path.join(root, 'assets/recordings/auto/Piece_short.ogg')));
  assert.equal(findRecordings({}).length, 1);
});
