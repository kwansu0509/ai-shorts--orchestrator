import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractCode } from '../tools/auth-youtube.mjs';

test('extractCode accepts the full redirect URL from the address bar', () => {
  assert.equal(extractCode('http://127.0.0.1:4301/callback?code=4/0AbC-d_E&scope=https://www.googleapis.com/auth/youtube.upload'), '4/0AbC-d_E');
});

test('extractCode accepts a percent-encoded code and surrounding quotes/spaces', () => {
  assert.equal(extractCode('  "http://127.0.0.1:4301/callback?code=4%2F0AbC&scope=x"  '), '4/0AbC');
});

test('extractCode accepts a bare code', () => {
  assert.equal(extractCode('4/0AbCdEf'), '4/0AbCdEf');
});

test('extractCode reports Google errors in the URL', () => {
  assert.throws(() => extractCode('http://127.0.0.1:4301/callback?error=access_denied'), /access_denied/);
});

test('waitForCode ignores a callback without the right state and keeps waiting (login CSRF)', async () => {
  const { waitForCode } = await import('../tools/auth-youtube.mjs');
  const w = waitForCode('good-state', 0);
  const port = await w.port;
  const hit = (q) => fetch(`http://127.0.0.1:${port}/callback?${q}`);
  assert.equal((await hit('code=EVIL')).status, 400);
  assert.equal((await hit('code=EVIL&state=wrong')).status, 400);
  assert.equal((await hit('code=REAL&state=good-state')).status, 200);
  assert.equal(await w.code, 'REAL');
});

test('newState is long and different every time', async () => {
  const { newState } = await import('../tools/auth-youtube.mjs');
  assert.match(newState(), /^[0-9a-f]{32}$/);
  assert.notEqual(newState(), newState());
});
