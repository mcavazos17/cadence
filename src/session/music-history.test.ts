import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MusicHistoryRecorder, recentPlayableMusic } from './music-history';
import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';
const track: QueueItem = { id: 'one', title: 'Synthetic song', mediaKind: 'music' };
const queue = [track, { ...track, id: 'two' }];
const snapshot = (change: Partial<PlaybackSnapshot> = {}): PlaybackSnapshot => ({ queue, index: 0, status: 'playing', positionSeconds: 1, durationSeconds: 100, ...change });
test('history waits for actual advance and does not repeat for ticks, pause, resume or seek', () => {
  const events: string[] = [], recorder = new MusicHistoryRecorder(() => 'event', async (_, id) => { events.push(id); });
  recorder.observe(snapshot({ status: 'loading', positionSeconds: 0 })); recorder.observe(snapshot({ positionSeconds: 0 }));
  assert.equal(events.length, 0);
  recorder.observe(snapshot()); recorder.observe(snapshot({ positionSeconds: 5 }));
  recorder.observe(snapshot({ status: 'paused' })); recorder.observe(snapshot({ positionSeconds: 90 }));
  assert.deepEqual(events, ['one']);
});
test('next, previous and a newly selected queue get separate activations; spoken items do not record music events', () => {
  const events: string[] = [], recorder = new MusicHistoryRecorder(() => 'event', async (_, id) => { events.push(id); });
  recorder.observe(snapshot()); recorder.observe(snapshot({ index: 1 })); recorder.observe(snapshot());
  recorder.observe(snapshot({ queue: [...queue] }));
  recorder.observe(snapshot({ queue: [{ ...track, mediaKind: 'audiobook' }] }));
  assert.deepEqual(events, ['one', 'two', 'one', 'one']);
});
test('record failure is isolated from playback and is not retried on every status tick', async () => {
  let attempts = 0;
  const recorder = new MusicHistoryRecorder(() => 'event', async () => { attempts++; throw new Error('offline'); });
  recorder.observe(snapshot()); await Promise.resolve(); recorder.observe(snapshot({ positionSeconds: 20 }));
  assert.equal(attempts, 1);
  recorder.clear(); recorder.observe(snapshot()); await Promise.resolve(); assert.equal(attempts, 2);
});

test('recent shelf deduplicates history in server order, skips stale or mismatched IDs, and bounds lookups', async () => {
  const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const requests: string[] = [];
  const result = await recentPlayableMusic(async () => ({ items: [1,1,2,3,4,5,6,7,8].map(n => ({ trackId: id(n), playedUtc: '2026-11-23' })) }),
    async candidate => {
      requests.push(candidate);
      if (candidate === id(2)) throw Error('removed');
      return { id: candidate === id(3) ? id(99) : candidate, available: candidate !== id(4), title: 'Song ' + candidate.slice(-1) };
    }, () => true);
  assert.deepEqual(result.map(track => track.id), [1,5,6,7].map(id));
  assert.deepEqual(requests, [1,2,3,4,5,6,7].map(id));
});
