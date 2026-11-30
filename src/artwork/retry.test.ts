import assert from 'node:assert/strict';
import test from 'node:test';
import { firstArtworkRetryMs, watchForArtwork } from './retry';
import { readArtworkCredit } from './credit';

test('missing foreground art retries with backoff, pauses in background, and stops once obtained', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let listener: ((state: string) => void) | undefined;
  const app = { currentState: 'active', addEventListener: (_: string, fn: (state: string) => void) => {
    listener = fn; return { remove: () => { listener = undefined; } };
  } } as Parameters<typeof watchForArtwork>[0];
  let calls = 0, ready = false;
  const stop = watchForArtwork(app, async () => { calls++; return ready; });
  await Promise.resolve(); assert.equal(calls, 1);
  t.mock.timers.tick(firstArtworkRetryMs); await Promise.resolve(); assert.equal(calls, 2);
  t.mock.timers.tick(firstArtworkRetryMs); await Promise.resolve(); assert.equal(calls, 2);
  listener!('background'); t.mock.timers.tick(600_000); await Promise.resolve(); assert.equal(calls, 2);
  ready = true; listener!('active'); await Promise.resolve(); assert.equal(calls, 3);
  t.mock.timers.tick(600_000); assert.equal(calls, 3); assert.equal(listener, undefined);
  stop();
});

test('malformed or unsupported attribution never turns into an actionable link', () => {
  assert.equal(readArtworkCredit('%FF'), undefined);
  assert.equal(readArtworkCredit(encodeURIComponent('{}')), undefined);
  const credit = readArtworkCredit(encodeURIComponent(JSON.stringify({ label: 'Local album folder', url: 'file:///music', licenseUrl: 'https://user:pass@example.org/' })));
  assert.equal(credit?.label, 'Local album folder');
  assert.equal(credit?.url, undefined); assert.equal(credit?.licenseUrl, undefined);
});
