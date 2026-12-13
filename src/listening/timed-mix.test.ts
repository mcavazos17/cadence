import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Track } from '../session/client';
import { MAX_PROOF_QUEUE_ITEMS } from '../playback/controller';
import { budgetError, buildTimedMix, MINUTE_MS, mixDuration, pinTimedCloser, timedLibrary } from './timed-mix';

const song = (id: string, durationMs: number, available = true) => ({ id, title: id, durationMs, available });

test('only distinct playable songs with finite, known lengths enter the time mix library', () => {
  const offline = { ...song('Abc', 40_000), downloadId: 'saved-file' };
  const songs: Track[] = [song('abc', 1, false), offline, song('ABC', 12_000), song(' ', 20_000),
    song('zero', 0), song('no', -1), song('NaN', NaN), song('inf', Infinity),
    { id: 'unknown', title: 'Unknown', available: true }, song('too long', 120 * MINUTE_MS + 1), song('fraction', 60_000.4)];
  const library = timedLibrary(songs);
  assert.equal(library[0], offline);
  assert.deepEqual(library.map(s => [s.id, s.durationMs]), [['Abc', 40_000], ['fraction', 60_001]]);
  assert.deepEqual(buildTimedMix(library, 1, 10), [offline]);
});

test('validates the full minute range and keeps any pinned closer inside the budget', () => {
  for (const invalid of ['', '0', '-1', '0.5', '12.5', '1e2', '121', 'Infinity', 'abc']) assert.ok(budgetError(invalid));
  for (const valid of ['1', '23', '120']) assert.equal(budgetError(valid), undefined);
  const closer = song('finale', 90_500);
  assert.match(budgetError('1', closer)!, /at least 2 minutes/);
  assert.equal(budgetError('2', closer), undefined);
  assert.deepEqual(buildTimedMix([closer], 1, 0, closer), []);
});

test('millisecond remainders never clip a song or overflow the time limit', () => {
  const pool = [song('one', 30_001), song('two', 30_001), song('three', 29_999)];
  for (let seed = 0; seed < 48; seed++) {
    const mix = buildTimedMix(pool, 1, seed);
    assert.equal(mixDuration(mix), 60_000);
    assert.equal(new Set(mix.map(s => s.id)).size, 2);
  }
  assert.deepEqual(buildTimedMix([song('long', 60_001)], 1, 99), []);
  assert.deepEqual(buildTimedMix([], 23, 99), []);
  assert.deepEqual(buildTimedMix([song('long', 60_000)], 1, 99), [song('long', 60_000)]);
});

test('pinning preserves the preview order or fits an outside song as the final whole track', () => {
  const pool = [song('a', 20_000), song('b', 20_000), song('c', 20_000), song('outside', 40_001)];
  assert.deepEqual(pinTimedCloser(pool, pool.slice(0, 3), pool[1]!, 1, 5).map(s => s.id), ['a', 'c', 'b']);
  assert.deepEqual(pinTimedCloser(pool, pool.slice(0, 3), pool[3]!, 1, 5), [pool[3]]);
  for (const seed of [0, 1, 1234]) {
    const pinned = buildTimedMix(pool, 1, seed, pool[1]);
    assert.equal(pinned.at(-1), pool[1]);
    assert.equal(pinned.filter(s => s === pool[1]).length, 1);
    assert.equal(mixDuration(pinned), MINUTE_MS);
  }
});

test('a large library builds repeatable, varied mixes within native queue capacity', () => {
  const pool = Array.from({ length: 30_000 }, (_, i) => song(String(i), 1000 + i % 15));
  const closer = pool.at(-1)!;
  const build = (seed: number) => buildTimedMix(pool, 120, seed, closer);
  const first = build(3400);
  assert.equal(first.length, MAX_PROOF_QUEUE_ITEMS);
  assert.equal(first.at(-1), closer);
  assert.equal(new Set(first.map(s => s.id)).size, MAX_PROOF_QUEUE_ITEMS);
  assert.ok(mixDuration(first) <= 120 * MINUTE_MS);
  assert.deepEqual(build(3400), first);
  assert.notDeepEqual(build(3401), first);
  assert.equal(pool[0]?.id, '0');
});
