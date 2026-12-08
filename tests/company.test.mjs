import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const R = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const AGENTS = [
  ['01-topic-planner', 'topic-planner', '01_brief.json'], ['02-script-writer', 'script-writer', '02_script.json'],
  ['03-fact-checker', 'fact-checker', '03_script_final.json'], ['04-music-selector', 'music-selector', '04_music.json'],
  ['05-narrator', 'narrator', '05_narration.json'], ['06-visual-designer', 'visual-designer', '06_visuals.json'],
  ['07-video-editor', 'video-editor', '07_edit.json'], ['08-qa-reviewer', 'qa-reviewer', '08_review.json'],
  ['09-uploader', 'uploader', '09_metadata.json'],
];
const front = (txt) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(txt);
  assert.ok(m, 'frontmatter missing');
  return Object.fromEntries(m[1].split(/\r?\n/).filter((l) => l.includes(':')).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
};

for (const [file, name, out] of AGENTS) {
  test(`agent ${name} has frontmatter, output file, validate and status`, () => {
    const t = R(`.claude/agents/${file}.md`);
    const f = front(t);
    assert.equal(f.name, name);
    assert.ok(f.description.length > 5);
    assert.ok(f.tools.includes('Bash'));
    assert.ok(t.includes(out), `${name} must mention ${out}`);
    assert.ok(t.includes('validate.mjs') || name === 'video-editor', `${name} must validate`);
    assert.ok(t.includes('status.mjs'), `${name} must update status`);
  });
}

test('research agents have web tools', () => {
  for (const f of ['01-topic-planner', '02-script-writer', '03-fact-checker']) assert.match(front(R(`.claude/agents/${f}.md`)).tools, /WebSearch/);
});

test('music selector enforces vocal rule; topic planner runs commons collection', () => {
  assert.match(R('.claude/agents/04-music-selector.md'), /성악/);
  assert.match(R('.claude/agents/01-topic-planner.md'), /collect-commons\.mjs/);
  assert.match(R('.claude/agents/01-topic-planner.md'), /is-discarded/);
});

test('uploader never calls the upload tool', () => {
  const t = R('.claude/agents/09-uploader.md');
  assert.match(t, /awaiting_approval/);
  assert.doesNotMatch(t, /node tools\/upload-youtube\.mjs/);
});

test('visual designer may not edit video/', () => {
  assert.match(R('.claude/agents/06-visual-designer.md'), /video\/.*수정하지/);
});

test('shorts skill orchestrates queue and agents', () => {
  const t = R('.claude/skills/shorts/SKILL.md');
  assert.equal(front(t).name, 'shorts');
  for (const s of ['queue.mjs create', 'status.mjs init', 'topic-planner', 'uploader', 'return_to', 'skipped']) assert.ok(t.includes(s), s);
});

test('settings allowlist is exactly the approved list', () => {
  const s = JSON.parse(R('.claude/settings.json'));
  assert.deepEqual(s.permissions.allow.sort(), ['Bash(node tools/*)', 'Edit(projects/**)', 'Edit(queue/**)', 'WebFetch', 'WebSearch', 'Write(projects/**)', 'Write(queue/**)'].sort());
});

test('channel docs exist with key rules', () => {
  assert.match(R('company/channel-guide.md'), /클래식/);
  assert.match(R('company/originality-checklist.md'), /layout_variant/);
  assert.match(R('README.md'), /npm run dashboard/);
});

test('script writer budgets showcase music into the length', () => {
  assert.match(R('.claude/agents/02-script-writer.md'), /showcase.*포함.*50~58초/s);
});

test('shorts skill sends over-length edits back to the script stage', () => {
  assert.match(R('.claude/skills/shorts/SKILL.md'), /60초.*script-writer/s);
});

test('fact checker keeps tts_text identical in meaning to narration', () => {
  assert.match(R('.claude/agents/03-fact-checker.md'), /tts_text.*같은 내용/s);
});

test('script writer must soften claims judged partial', () => {
  assert.match(R('.claude/agents/02-script-writer.md'), /부분.*단정/s);
});

test('reviewer distinguishes unverifiable facts from hedged interpretations', () => {
  assert.match(R('.claude/agents/08-qa-reviewer.md'), /interpretation.*확인불가.*완화/s);
});

test('reviewer reports every problem in one pass', () => {
  assert.match(R('.claude/agents/08-qa-reviewer.md'), /한 번에 모든 문제/);
});

test('script writer picks a rotating ending and records ending_id', () => {
  const t = R('.claude/agents/02-script-writer.md');
  assert.match(t, /node tools\/brand\.mjs pick-ending/);
  assert.match(t, /ending_id/);
});

test('channel guide describes the opening and the comment-inviting ending', () => {
  const g = R('company/channel-guide.md');
  assert.match(g, /Classic Shorts Demo/);
  assert.match(g, /댓글/);
});

test('originality checklist exempts the fixed opening and rotates endings', () => {
  const c = R('company/originality-checklist.md');
  assert.match(c, /오프닝.*제외/);
  assert.match(c, /ending_id/);
});

test('script schema accepts ending_id', async () => {
  const { validateArtifact } = await import('../tools/validate.mjs');
  const s = JSON.parse(R('tests/fixtures/sample-project/02_script.json'));
  s.ending_id = 'next-request';
  assert.equal(validateArtifact('script', s).ok, true);
  s.ending_id = 123;
  assert.equal(validateArtifact('script', s).ok, false);
});

test('script writer targets 50–58 s with 7–10 scenes and 2+ musical details', () => {
  const t = R('.claude/agents/02-script-writer.md');
  assert.match(t, /7~10/);
  assert.match(t, /200~230/);
  assert.match(t, /음악 디테일.*2/s);
});

test('music selector builds a continuous bed', () => {
  assert.match(R('.claude/agents/04-music-selector.md'), /node tools\/music-bed\.mjs/);
});

test('editor and reviewer enforce 48–60 s and the skill routes too-short to script', () => {
  assert.match(R('.claude/agents/07-video-editor.md'), /48/);
  assert.match(R('.claude/agents/08-qa-reviewer.md'), /48/);
  assert.match(R('.claude/skills/shorts/SKILL.md'), /48초.*script-writer/s);
});

test('visual designer chooses a character pose per scene', () => {
  assert.match(R('.claude/agents/06-visual-designer.md'), /character_pose/);
});

test('topic planner and music selector only use approved recordings', () => {
  assert.match(R('.claude/agents/01-topic-planner.md'), /--approved/);
  assert.match(R('.claude/agents/04-music-selector.md'), /approved/);
});

test('topic planner checks niche outliers; uploader applies search-first SEO', () => {
  assert.match(R('.claude/agents/01-topic-planner.md'), /niche-watch\.mjs/);
  assert.match(R('.claude/agents/09-uploader.md'), /search_queries/);
});
