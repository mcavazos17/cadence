import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ListeningPlaybackRecorder, type PlaybackJournal } from './playback-recorder';
import type { ProgressIntent } from './types';
import type { PlaybackSnapshot } from '../contracts/playback';
const queue = [{ id: 'a', title: 'Part A', mediaKind: 'audiobook' as const }, { id: 'b', title: 'Part B', mediaKind: 'audiobook' as const }];
const state = (positionSeconds: number, index = 0, status: PlaybackSnapshot['status'] = 'playing'): PlaybackSnapshot => ({ queue, index, status, positionSeconds, durationSeconds: 100 });
test('spoken checkpoints cover periodic advance, pauses, relative seeks and part transitions without inferring completion', async () => {
  let now = 0; const intents: ProgressIntent[] = [];
  const journal = { record: async (_entity, intent) => { intents.push(intent); return {} as never; }, flush: async () => ({} as never) } satisfies PlaybackJournal;
  const recorder = new ListeningPlaybackRecorder(() => now);
  recorder.begin({ kind: 'books', id: 'book' }, journal, ['a', 'b']); recorder.observe(state(0));
  now = 16000; recorder.observe(state(16)); await Promise.resolve();
  recorder.observe(state(17, 0, 'paused')); await Promise.resolve();
  recorder.observe(state(50)); await Promise.resolve();
  recorder.observe(state(0, 1)); await Promise.resolve();
  recorder.observe(state(0, 0)); await Promise.resolve();
  recorder.observe(state(100, 0, 'paused')); await Promise.resolve();
  assert.deepEqual(intents.map(value => value.action), ['advance', 'advance', 'seek', 'advance', 'seek', 'seek']);
  assert.ok(intents.every(value => value.action !== 'complete'));
});
test('replacing spoken audio externally saves the last observed part and clamps to its known duration', async () => {
  const intents: ProgressIntent[] = [];
  const journal = { record: async (_entity: unknown, intent: ProgressIntent) => { intents.push(intent); return {} as never; }, flush: async () => ({} as never) };
  const recorder = new ListeningPlaybackRecorder(); recorder.begin({ kind: 'episodes', id: 'episode' }, journal, ['a'], new Map([['a', 99]]));
  recorder.observe(state(100)); recorder.observe({ ...state(0), queue: [{ id: 'music', title: 'Song', mediaKind: 'music' }] });
  await Promise.resolve(); assert.equal(intents[0]?.positionMs, 99000);
});
test('after clearing, account or music changes cannot append spoken checkpoints', async () => {
  let records = 0;
  const journal = { record: async () => { records++; return {} as never; }, flush: async () => ({} as never) };
  const recorder = new ListeningPlaybackRecorder(); recorder.begin({ kind: 'rss', id: 'episode' }, journal, ['a']);
  recorder.clear(); await recorder.checkpoint(state(25)); assert.equal(records, 0);
});
test('decoder EOF overshoot is bounded to the current part catalog duration without completing it', async () => {
  const intents: ProgressIntent[] = [];
  const journal = { record: async (_entity: unknown, intent: ProgressIntent) => { intents.push(intent); return {} as never; }, flush: async () => ({} as never) };
  const recorder = new ListeningPlaybackRecorder(); recorder.begin({ kind: 'books', id: 'book' }, journal, ['a', 'b']);
  const metadata = [{ ...queue[0]!, durationSeconds: 7245 }, { ...queue[1]!, durationSeconds: 120 }];
  await recorder.checkpoint({ ...state(7245.012), queue: metadata, durationSeconds: 7245.012 });
  await recorder.checkpoint({ ...state(120.012, 1), queue: metadata, durationSeconds: 7245.012 }, 'seek');
  assert.deepEqual(intents, [{ action: 'advance', partId: 'a', positionMs: 7245000 }, { action: 'seek', partId: 'b', positionMs: 120000 }]);
});
test('RSS checkpoints ignore the publisher estimate but honor a known decoded duration and global bound', async () => {
  const intents: ProgressIntent[] = [];
  const journal = { record: async (_entity: unknown, intent: ProgressIntent) => { intents.push(intent); return {} as never; }, flush: async () => ({} as never) };
  const recorder = new ListeningPlaybackRecorder(); recorder.begin({ kind: 'rss', id: 'episode' }, journal, ['a'], new Map([['a', 2069]]));
  const metadata = [{ id: 'a', title: 'RSS episode', mediaKind: 'podcast' as const, durationSeconds: 2069, durationKind: 'estimate' as const }];
  await recorder.checkpoint({ ...state(2080), queue: metadata, durationSeconds: 2088 });
  await recorder.checkpoint({ ...state(2088.012), queue: metadata, durationSeconds: 2088 });
  await recorder.checkpoint({ ...state(2081), queue: metadata, durationSeconds: 0 });
  await recorder.checkpoint({ ...state(40_000_000), queue: metadata, durationSeconds: 0 });
  assert.deepEqual(intents.map(value => value.positionMs), [2080000, 2088000, 2081000, 31536000000]);
  assert.ok(intents.every(value => value.action !== 'complete'));
});
