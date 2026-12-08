import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { prepareSampleProject } from './helpers.mjs';

test('renders sample project to 1080x1920 mp4 of the planned length', { timeout: 600000 }, async () => {
  const { dir, id } = await prepareSampleProject('render1');
  const { renderProject } = await import('../tools/render.mjs');
  const spec = JSON.parse(fs.readFileSync(`${dir}/07_edit.json`, 'utf8'));
  const r = await renderProject(id);
  assert.equal(r.width, 1080);
  assert.equal(r.height, 1920);
  assert.ok(Math.abs(r.duration_sec - spec.total_frames / 30) < 0.15, `${r.duration_sec} vs ${spec.total_frames / 30}`);
  assert.ok(fs.existsSync(r.preview));
  const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', r.out]).toString();
  assert.match(streams, /audio/);
});
