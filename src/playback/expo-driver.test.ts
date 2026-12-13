import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { MediaQueueItem } from '../contracts/playback';
import { PlaybackCommandError, type NativePlaybackDriver } from './controller';
import { controlsFromNative } from './controls';
import { createLockScreenMetadataSync } from './lock-screen';
import { DEFAULT_PREFERENCES, type PlaybackPreferences } from './preferences';

const source = ts.transpileModule(readFileSync(new URL('./expo-driver.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const item = (id: string, mediaKind: MediaQueueItem['mediaKind']): MediaQueueItem => ({ id, title: id, mediaKind,
  source: { uri: 'https://fixture.invalid/protected', headers: { Authorization: 'Bearer synthetic' } } });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
function harness(load: () => Promise<PlaybackPreferences>, update: (patch: Partial<PlaybackPreferences>) => Promise<PlaybackPreferences>,
  bulkInstall?: (sources: { uri: string; headers: Record<string, string>; name: string }[], index: number, startMs: number) => void) {
  const created: { currentIndex: number; preferences: unknown[][]; kinds: string[]; teardown: string[]; destroy(): void; [key: string]: unknown }[] = [];
  const journals: string[] = [];
  const audioModes: unknown[] = [];
  const exports: { createExpoPlaybackDriver?: () => NativePlaybackDriver } = {};
  const modules: Record<string, unknown> = {
    'expo-audio': { setAudioModeAsync: async (mode: unknown) => { audioModes.push(mode); }, createAudioPlaylist: () => {
      let listener: ((value: unknown) => void) | undefined; let added = 0;
      const player = { currentIndex: 0, preferences: [] as unknown[][], kinds: [] as string[], teardown: [] as string[],
        addListener: (_: string, callback: (value: unknown) => void) => { listener = callback; return { remove() {} }; },
        add() { assert.ok(!bulkInstall); added++; }, skipTo(index: number) { assert.ok(!bulkInstall); this.currentIndex = index; },
        cadenceSetSources: bulkInstall && ((sources: { uri: string; headers: Record<string, string>; name: string }[], index: number, startMs: number) => {
          assert.ok(listener, 'Subscribe before native preparation');
          bulkInstall(sources, index, startMs); added = sources.length; player.currentIndex = index;
        }),
        setActiveForLockScreen() { assert.ok(added > 0, 'Do not activate OS controls for an empty queue during preference restore'); },
        updateLockScreenMetadata() {}, pause() {}, clearLockScreenControls() {}, clear() {},
        destroy() { this.teardown.push('destroy'); }, release() { this.teardown.push('release'); },
        cadenceControlStatus() { return {}; }, cadenceSetMediaKinds(kinds: string[]) { this.kinds = kinds; },
        cadenceSetPreferences(...values: unknown[]) { this.preferences.push(values); listener?.({ currentIndex: this.currentIndex, currentTime: 0, duration: 0, playing: false, isLoaded: false, isBuffering: false }); } };
      created.push(player); return player;
    } },
    'react-native': { Platform: { OS: 'android' } },
    './controller': { PlaybackCommandError }, './controls': { controlsFromNative },
    './lock-screen': { createLockScreenMetadataSync }, '../session/android-authority': { nativeSessionAuthority: {} },
    '../offline/queue-journal': { queueJournalAttach: () => journals.push('attach'), queueJournalDetach: () => journals.push('detach') },
    './preferences': { DEFAULT_PREFERENCES }, './preferences-native': { playbackPreferences: { load, update } },
  };
  runInNewContext(source, { exports, require: (name: string) => { assert.ok(name in modules, `Unmocked driver import ${name}`); return modules[name]; } });
  return { driver: exports.createExpoPlaybackDriver!(), created, journals, audioModes };
}

test('Android initializes long-form media focus without selecting a communication device', async () => {
  const h = harness(async () => DEFAULT_PREFERENCES, async () => DEFAULT_PREFERENCES);
  await h.driver.initialize();
  assert.deepEqual(JSON.parse(JSON.stringify(h.audioModes)), [{ shouldPlayInBackground: true, playsInSilentMode: true,
    interruptionMode: 'doNotMixPersistent', allowsBackgroundRecording: false }]);
});

test('logout during preference restore cannot create or attach a late native queue', async () => {
  const ready = deferred<PlaybackPreferences>(); const h = harness(() => ready.promise, async () => DEFAULT_PREFERENCES);
  const loading = h.driver.setQueue([item('one', 'music')], 0);
  h.driver.stop(); ready.resolve(DEFAULT_PREFERENCES); await loading;
  assert.equal(h.created.length, 0); assert.deepEqual(h.journals, []);
});

test('native queue gets separate rates before loading and journal detaches during teardown', async () => {
  const prefs = { ...DEFAULT_PREFERENCES, spokenRate: 1.5, skipBackwardSeconds: 10 };
  const h = harness(async () => prefs, async () => prefs);
  await h.driver.setQueue([item('book', 'audiobook')], 0);
  assert.deepEqual([...h.created[0]!.preferences[0]!], [1, 1.5, 10, 30, 'off', false]);
  assert.deepEqual([...h.created[0]!.kinds], ['audiobook']);
  h.driver.stop(); h.driver.stop();
  assert.deepEqual(h.journals, ['attach', 'detach']);
  assert.deepEqual(h.created[0]!.teardown, ['destroy', 'release']);
});

test('one native replacement begins at the selected item with every exact source and header', async () => {
  const queue = [item('one', 'music'), item('two', 'music'), item('three', 'music')];
  let calls = 0;
  const h = harness(async () => DEFAULT_PREFERENCES, async () => DEFAULT_PREFERENCES, (sources, index, startMs) => {
    calls++; assert.equal(index, 1); assert.equal(startMs, 38625);
    assert.deepEqual(JSON.parse(JSON.stringify(sources)), queue.map(i => ({ ...i.source, name: i.title })));
  });
  await h.driver.setQueue(queue, 1, 38.625);
  assert.equal(calls, 1); assert.equal(h.created[0]!.currentIndex, 1);
  assert.deepEqual(h.journals, ['attach']);
});

test('a failure unregistering a playlist still releases its native player exactly once', async () => {
  const h = harness(async () => DEFAULT_PREFERENCES, async () => DEFAULT_PREFERENCES);
  await h.driver.setQueue([item('one', 'music')], 0);
  const old = h.created[0]!;
  old.destroy = () => { old.teardown.push('destroy'); throw Error('registry teardown'); };
  assert.throws(() => h.driver.stop(), /registry teardown/);
  h.driver.stop();
  assert.deepEqual(old.teardown, ['destroy', 'release']);
});

test('cold restore installs the paused position and saved controls even if preference storage is unavailable', async () => {
  const queue = [item('one', 'music'), item('two', 'music'), item('one', 'music')];
  let writes = 0;
  const h = harness(async () => { throw Error('storage read'); }, async () => { writes++; throw Error('storage write'); },
    (sources, index, position) => {
      assert.deepEqual(Array.from(sources, s => s.name), ['one', 'two', 'one']);
      assert.equal(index, 2); assert.equal(position, 38625);
    });
  await h.driver.setQueue(queue, 2, 38.625, { rate: 1.25, repeat: 'one', shuffle: true, skipBackwardSeconds: 10, skipForwardSeconds: 60 });
  assert.equal(writes, 0);
  assert.deepEqual(h.created[0]!.preferences[0], [1.25, 1, 10, 60, 'one', true]);
  assert.deepEqual(h.journals, [], 'Native prepare may still fail; retain the previous journal.');
  h.driver.confirmRestoredQueue?.();
  h.driver.confirmRestoredQueue?.();
  assert.deepEqual(h.journals, ['attach']);
});

test('a native item change during persistence applies a rate table rather than the old item rate', async () => {
  const saved = deferred<PlaybackPreferences>(); let patch: Partial<PlaybackPreferences> | undefined;
  const h = harness(async () => DEFAULT_PREFERENCES, value => { patch = value; return saved.promise; });
  await h.driver.setQueue([item('book', 'audiobook'), item('song', 'music')], 0);
  const changing = h.driver.setRate(1.75); h.created[0]!.currentIndex = 1;
  saved.resolve({ ...DEFAULT_PREFERENCES, spokenRate: 1.75 }); await changing;
  assert.equal(patch?.spokenRate, 1.75); assert.equal(patch?.musicRate, undefined);
  assert.deepEqual([...h.created[0]!.preferences.at(-1)!], [1, 1.75, 15, 30, 'off', false]);
});

test('settings read failure uses defaults, and delayed changes cannot mutate a replacement queue', async () => {
  const saved = deferred<PlaybackPreferences>(); const h = harness(async () => { throw Error('storage'); }, () => saved.promise);
  await h.driver.setQueue([item('one', 'music')], 0);
  const changing = h.driver.setRate(1.25); h.driver.stop();
  await h.driver.setQueue([item('two', 'music')], 0);
  saved.resolve({ ...DEFAULT_PREFERENCES, musicRate: 1.25 }); await changing;
  assert.equal(h.created[1]!.preferences.length, 1);
  assert.equal(h.created[1]!.preferences[0]![0], 1);
});
