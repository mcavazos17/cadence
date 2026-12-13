import assert from 'node:assert/strict';
import test from 'node:test';
import type { ListeningScope } from '../listening/types';
import { DEFAULT_PREFERENCES, PlaybackPreferenceStore } from './preferences';

const scope = (id = 'one'): ListeningScope => ({ origin: 'https://fixture.invalid', serverId: 'server', principalId: 'owner', libraryId: 'library', deviceSessionId: id });
function memory() {
  let data: string | null = null;
  return { read: async () => data, write: async (value: string) => { data = value; }, clear: async () => { data = null; } };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }

test('spoken speed and skip preferences survive restart while music retains its separate rate', async () => {
  const disk = memory(); const first = new PlaybackPreferenceStore(() => scope(), disk);
  await first.update({ spokenRate: 1.5, skipBackwardSeconds: 10, musicShuffle: true });
  const restored = await new PlaybackPreferenceStore(() => scope(), disk).load();
  assert.equal(restored.spokenRate, 1.5); assert.equal(restored.musicRate, 1);
  assert.equal(restored.skipBackwardSeconds, 10); assert.equal(restored.musicShuffle, true);
  assert.equal((await new PlaybackPreferenceStore(() => scope('replacement'), disk).load()).spokenRate, 1);
  await first.clear(); assert.deepEqual(await first.load(), DEFAULT_PREFERENCES);
});

test('a delayed preference read cannot apply to another listener', async () => {
  let current: ListeningScope | undefined = scope(); const disk = memory();
  const initial = new PlaybackPreferenceStore(() => current, disk); await initial.update({ spokenRate: 2 });
  const gate = deferred<string | null>(); const store = new PlaybackPreferenceStore(() => current, { ...disk, read: () => gate.promise });
  const pending = store.load(); await Promise.resolve(); current = scope('other'); gate.resolve(await disk.read());
  await assert.rejects(pending); assert.deepEqual(await new PlaybackPreferenceStore(() => current, disk).load(), DEFAULT_PREFERENCES);
});

test('explicit logout clearing wins over an in-flight settings write', async () => {
  let current: ListeningScope | undefined = scope(); const disk = memory(); const entered = deferred<void>(); const release = deferred<void>();
  const store = new PlaybackPreferenceStore(() => current, { ...disk, write: async value => { entered.resolve(); await release.promise; await disk.write(value); } });
  const pending = store.update({ spokenRate: 1.75 }); await entered.promise;
  current = undefined; const cleared = store.clear(); release.resolve();
  await assert.rejects(pending); await cleared; assert.equal(await disk.read(), null);
});

test('invalid preferences and storage failure preserve the previous durable settings', async () => {
  const disk = memory(); const store = new PlaybackPreferenceStore(() => scope(), disk); await store.update({ spokenRate: 1.5 });
  await assert.rejects(store.update({ spokenRate: NaN }));
  const broken = new PlaybackPreferenceStore(() => scope(), { ...disk, write: async () => { throw Error('private storage path'); } });
  await assert.rejects(broken.update({ skipBackwardSeconds: 5 }), { message: 'Playback preferences could not be saved.' });
  assert.equal((await store.load()).spokenRate, 1.5); assert.equal((await store.load()).skipBackwardSeconds, 15);
});

test('retained native scope restores and updates preferences without a connected JS session', async () => {
  const disk = memory(); let reads = 0;
  const nativeScope = async () => { ++reads; return scope(); };
  const first = new PlaybackPreferenceStore(nativeScope, disk);
  await first.update({ spokenRate: 1.5, skipForwardSeconds: 45 });
  const cold = new PlaybackPreferenceStore(nativeScope, disk);
  const restored = await cold.load();
  assert.equal(restored.spokenRate, 1.5);
  assert.equal(restored.skipForwardSeconds, 45);
  await cold.update({ musicRepeat: 'all' });
  assert.equal((await cold.load()).musicRepeat, 'all');
  assert.ok(reads >= 8, 'native scope is revalidated around storage operations');
});
test('a delayed native scope capture cannot adopt the account that replaced its caller', async () => {
  const disk = memory(), delayed = deferred<ListeningScope | undefined>();
  let first = true;
  const store = new PlaybackPreferenceStore(() => { if (first) { first = false; return delayed.promise; } return Promise.resolve(scope('replacement')); }, disk);
  const pending = store.update({ spokenRate: 2 });
  delayed.resolve(scope());
  await assert.rejects(pending);
  assert.equal(await disk.read(), null);
});

test('successive queue starts reuse scoped preferences and clearing or switching scope reloads them', async () => {
  const disk = memory();
  let current = scope(), reads = 0;
  const store = new PlaybackPreferenceStore(() => current, { ...disk, read: async () => { ++reads; return disk.read(); } });
  for (let start = 0; start < 100; start++) assert.equal((await store.load()).spokenRate, 1);
  assert.equal(reads, 1);
  await store.update({spokenRate: 2});
  assert.equal((await store.load()).spokenRate, 2);
  assert.equal(reads, 1);
  current = scope('second');
  assert.equal((await store.load()).spokenRate, 1);
  current = scope();
  assert.equal((await store.load()).spokenRate, 2);
  assert.equal(reads, 3);
  await store.clear();
  assert.equal((await store.load()).spokenRate, 1);
  assert.equal(reads, 4);
});
