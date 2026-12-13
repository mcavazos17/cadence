/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaQueueItem, PlaybackController, PlaybackSnapshot, SavedQueueControls } from '../contracts/playback';
import { journalDescriptor, parseJournal, restoreSavedQueue } from './queue-model';

const id = '00000000-0000-0000-0000-000000000001';
const item: MediaQueueItem = { id, title: 'Transient metadata', mediaKind: 'music', source: {
  uri: `https://cadence.invalid/api/mobile/v1/tracks/${id}/stream`, headers: { Authorization: 'Bearer never-persist' }, expiresAt: '2030-01-01' } };
const saved = () => parseJournal({ items: [{ id, kind: 'track', trackId: id, mediaKind: 'music' }], index: 0,
  positionSeconds: 120, rate: 1.5, repeat: 'all', shuffle: true, skipBackwardSeconds: 15, skipForwardSeconds: 30 });
function controller(durationSeconds = 0) {
  const calls: string[] = [];
  let snapshot: PlaybackSnapshot = { queue: [], index: 0, status: 'idle', positionSeconds: 0, durationSeconds };
  const fake = { getSnapshot: () => snapshot,
    async restoreQueue(items: MediaQueueItem[], index: number, position: number, controls: SavedQueueControls, current: () => boolean) {
      await fake.setQueue(items, index, position, false, controls);
      return current();
    },
    async setQueue(items: MediaQueueItem[], index: number, position = 0, _reuse?: boolean, controls?: SavedQueueControls) {
      calls.push('queue'); snapshot = { ...snapshot, queue: items, index, status: 'paused', positionSeconds: position,
        ...(controls && { controls: { ...controls, sleep: { mode: 'off' } } }) };
    },
    async pause() { calls.push('pause'); }, async setSleepTimer() { calls.push('sleep-off'); },
    async setRate() { calls.push('rate'); }, async setSkipIntervals() { calls.push('skips'); },
    async setRepeat() { calls.push('repeat'); }, async setShuffle() { calls.push('shuffle'); },
    async seek(seconds: number) { calls.push(`seek:${seconds}`); }, async play() { calls.push('PLAY'); },
  } as unknown as PlaybackController;
  return { fake, calls };
}
test('journal bridge omits secrets and saved-state parser strips extra properties', () => {
  const bridge = journalDescriptor([item]);
  assert.ok(!bridge.includes('never-persist')); assert.ok(!bridge.includes('expiresAt')); assert.ok(!bridge.includes('Transient metadata'));
  const restored = parseJournal({ ...saved(), token: 'secret', items: [{ ...saved().items[0], uri: 'https://other.invalid', Authorization: 'private' }] });
  assert.ok(!JSON.stringify(restored).includes('https:')); assert.ok(!JSON.stringify(restored).includes('private'));
  assert.throws(() => parseJournal({ ...saved(), index: 1 }));
  assert.throws(() => parseJournal({ ...saved(), items: [{ ...saved().items[0], trackId: '../track' }] }));
});
test('the first installed queue is paused at its saved position with durable controls and sleep off', async () => {
  const { fake, calls } = controller();
  assert.equal(await restoreSavedQueue(saved(), fake, async () => item, () => true), true);
  assert.deepEqual(calls, ['queue']);
  assert.equal(fake.getSnapshot().positionSeconds, 120);
  assert.equal(fake.getSnapshot().status, 'paused');
  assert.deepEqual(fake.getSnapshot().controls, { rate: 1.5, skipBackwardSeconds: 15, skipForwardSeconds: 30,
    repeat: 'all', shuffle: true, sleep: { mode: 'off' } });
});
test('logout or a user-selected queue during resolution prevents stale restore', async () => {
  const { fake, calls } = controller(); let active = true;
  assert.equal(await restoreSavedQueue(saved(), fake, async () => { active = false; return item; }, () => active), false);
  assert.deepEqual(calls, []);
  assert.equal(await restoreSavedQueue(saved(), fake, async () => { await fake.setQueue([item]); return item; }, () => true), false);
  assert.deepEqual(calls, ['queue']);
});
test('unavailable source leaves the existing journal for retry without starting partial playback', async () => {
  const { fake, calls } = controller();
  await assert.rejects(restoreSavedQueue(saved(), fake, async () => { throw new Error('offline'); }, () => true));
  assert.deepEqual(calls, []);
});

test('mixed queue restoration overlaps four remote reads, serializes file checks and retains original order', async () => {
  const { fake } = controller();
  const queue = saved();
  const refs = Array.from({ length: 100 }, (_, i) => {
    const key = String(i);
    return i % 7 === 0 ? { id: key, kind: 'offline' as const, mediaKind: 'music' as const, downloadId: key }
      : { id: key, kind: 'track' as const, mediaKind: 'music' as const, trackId: key };
  });
  const active = { track: 0, offline: 0 }, peaks = { ...active };
  await restoreSavedQueue({ ...queue, items: refs, index: 21 }, fake, async ref => {
    const kind = ref.kind === 'offline' ? 'offline' : 'track';
    peaks[kind] = Math.max(peaks[kind], ++active[kind]);
    await new Promise<void>(done => setImmediate(done));
    active[kind]--;
    return { ...item, id: ref.id };
  }, () => true);
  assert.deepEqual(peaks, { track: 4, offline: 1 });
  assert.deepEqual(fake.getSnapshot().queue.map(track => track.id), refs.map(ref => ref.id));
  assert.equal(fake.getSnapshot().index, 21);
});
test('spoken queue checkpoint is ID-bound and strips arbitrary persisted source metadata', () => {
  const state = saved();
  const spoken = { bindingId: id, entity: { kind: 'books', id }, playbackSessionId: id, baseRevision: 3, epoch: 1,
    partIds: [id], lastPartId: id, sequence: 8, partId: id, positionMs: 120000, action: 'seek', token: 'private' };
  const parsed = parseJournal({ ...state, items: [{ ...state.items[0], mediaKind: 'audiobook' }], spoken });
  assert.equal(parsed.spoken?.sequence, 8); assert.ok(!JSON.stringify(parsed).includes('private'));
  assert.throws(() => parseJournal({ ...state, spoken })); // A music queue cannot inherit a book lane.
  assert.throws(() => parseJournal({ ...state, items: [{ ...state.items[0], mediaKind: 'audiobook' }], spoken: { ...spoken, action: 'complete' } }));
});

test('journal carries bounded catalog duration without changing legacy queue references', () => {
  assert.equal(JSON.parse(journalDescriptor([{ ...item, durationSeconds: 7245 }])).items[0].durationMs, 7245000);
  assert.equal(JSON.parse(journalDescriptor([{ ...item, durationSeconds: 1.2345 }])).items[0].durationMs, 1235);
  assert.ok(!Object.hasOwn(JSON.parse(journalDescriptor([item])).items[0], 'durationMs'));
  const state = saved();
  assert.equal(parseJournal({ ...state, items: [{ ...state.items[0], durationMs: 7245000 }] }).items[0]?.durationMs, 7245000);
  assert.ok(!Object.hasOwn(state.items[0]!, 'durationMs'));
  for (const durationMs of [-1, 1.5, '7245000', null, 31536000001]) {
    assert.throws(() => parseJournal({ ...state, items: [{ ...state.items[0], durationMs }] }));
  }
  for (const durationSeconds of [NaN, Infinity, -1, 31536001]) {
    assert.throws(() => journalDescriptor([{ ...item, durationSeconds }]));
  }
});

test('cold restore bounds a legacy EOF overshoot using freshly resolved catalog metadata', async () => {
  const { fake } = controller();
  assert.equal(await restoreSavedQueue({ ...saved(), positionSeconds: 7245.012 }, fake,
    async () => ({ ...item, durationSeconds: 7245 }), () => true), true);
  assert.equal(fake.getSnapshot().positionSeconds, 7245);
});

test('RSS descriptors omit estimated bounds and legacy RSS references drop publisher duration', () => {
  const rss = { ...item, mediaKind: 'podcast' as const, durationSeconds: 2069, durationKind: 'estimate' as const };
  const descriptor = JSON.parse(journalDescriptor([rss])).items[0];
  assert.equal(descriptor.durationKind, 'estimate'); assert.ok(!Object.hasOwn(descriptor, 'durationMs'));
  const state = saved();
  const episode = parseJournal({ ...state, items: [{ id, kind: 'episode', episodeId: id, mediaKind: 'podcast', durationMs: 2069000 }] }).items[0]!;
  assert.equal(episode.durationKind, 'estimate'); assert.ok(!Object.hasOwn(episode, 'durationMs'));
  const oldOffline = { id, kind: 'offline', downloadId: 'a'.repeat(64), mediaKind: 'podcast', durationMs: 2069000 };
  const migrated = parseJournal({ ...state, items: [oldOffline] }).items[0]!;
  assert.equal(migrated.durationKind, 'estimate'); assert.ok(!Object.hasOwn(migrated, 'durationMs'));
  const imported = parseJournal({ ...state, items: [{ ...oldOffline, durationKind: 'exact' }] }).items[0]!;
  assert.equal(imported.durationKind, 'exact'); assert.equal(imported.durationMs, 2069000);
  assert.throws(() => parseJournal({ ...state, items: [{ ...oldOffline, durationKind: 'untrusted' }] }));
});

test('RSS cold restore never clamps a native start position to the shorter publisher estimate', async () => {
  const { fake } = controller();
  assert.equal(await restoreSavedQueue({ ...saved(), positionSeconds: 2088.012 }, fake,
    async () => ({ ...item, mediaKind: 'podcast', durationSeconds: 2069, durationKind: 'estimate' }), () => true), true);
  assert.equal(fake.getSnapshot().positionSeconds, 2088.012);
});
