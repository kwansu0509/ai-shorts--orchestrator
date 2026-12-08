import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildYoutubeRequest } from '../tools/upload-youtube.mjs';

const meta = { title: '제목', description: '설명', tags: ['클래식'], platforms: ['youtube'], ai_image_notice: true };

test('youtube request uses music category, private by default, #Shorts appended', () => {
  const r = buildYoutubeRequest(meta, { youtube: { privacy: 'private', category_id: '10' } });
  assert.equal(r.snippet.categoryId, '10');
  assert.equal(r.status.privacyStatus, 'private');
  assert.equal(r.status.selfDeclaredMadeForKids, false);
  assert.ok(r.snippet.description.endsWith('#Shorts'));
  assert.deepEqual(r.snippet.tags, ['클래식']);
});

test('#Shorts not duplicated', () => {
  const r = buildYoutubeRequest({ ...meta, description: '설명\n#Shorts' }, { youtube: {} });
  assert.equal(r.snippet.description.match(/#Shorts/g).length, 1);
  assert.equal(r.status.privacyStatus, 'private');
});
