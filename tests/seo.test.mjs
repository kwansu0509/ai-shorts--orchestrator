// yt-seo 원칙: 검색어 3개가 제목·설명 첫 두 줄에 들어가야 한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateArtifact } from '../tools/validate.mjs';

const meta = (over = {}) => ({
  title: '하이든 놀람 교향곡, 왜 갑자기 쾅?', description: '하이든 교향곡 94번 놀람 2악장의 비밀.\n조용하다가 갑자기 커지는 이유를 들려 드려요.\n\n출처: x',
  tags: ['클래식'], platforms: ['youtube'], ai_image_notice: false,
  search_queries: ['하이든 놀람 교향곡', '교향곡 94번', '놀람 교향곡 2악장'],
  pinned_comment: '여러분은 이 쾅! 소리에 놀라셨나요? 처음 들었을 때 반응을 남겨 주세요 🥁', ...over,
});

test('metadata with 3 queries covered by title + first two lines is valid', () => {
  const r = validateArtifact('metadata', meta());
  assert.deepEqual(r.errors, []);
});

test('fewer than 3 search queries is invalid', () => {
  assert.equal(validateArtifact('metadata', meta({ search_queries: ['하이든'] })).ok, false);
});

test('a query that does not appear in title or first two lines is reported', () => {
  const r = validateArtifact('metadata', meta({ search_queries: ['하이든 놀람 교향곡', '교향곡 94번', '바흐 미뉴에트'] }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('바흐 미뉴에트')));
});

test('pinned comment is required, 5–150 characters', () => {
  const { pinned_comment, ...noPin } = meta();
  assert.equal(validateArtifact('metadata', noPin).ok, false);
  assert.equal(validateArtifact('metadata', meta({ pinned_comment: '' })).ok, false);
  assert.equal(validateArtifact('metadata', meta({ pinned_comment: '가'.repeat(151) })).ok, false);
});

test('pinned comment must not just repeat the video ending line', async () => {
  const { loadBrand } = await import('../tools/brand.mjs');
  const ending = loadBrand().endings[0].text;
  const r = validateArtifact('metadata', meta({ pinned_comment: ` ${ending} ` }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('고정 댓글')));
});
