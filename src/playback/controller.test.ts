/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaQueueItem, PlaybackControls, RepeatMode, SleepTimerRequest } from '../contracts/playback';
import { DEFAULT_CONTROLS } from './controls';
import { browseSnapshotReader } from './browse-snapshot';
import { createPlaybackController, type NativePlaybackDriver, type NativePlaybackStatus } from './controller';

const NOW = Date.parse('2026-11-17T12:00:00Z');
const item = (id = 'one'): MediaQueueItem => ({ id, title: `Song ${id}`, mediaKind: 'music',
  source: { uri: `https://music.example.test/api/mobile/v1/tracks/00000000-0000-0000-0000-${id === 'one' ? '000000000001' : '000000000002'}/stream`,
    headers: { Authorization: `Bearer secret-${id}` }, expiresAt: new Date(NOW + 60_000).toISOString() } });

test('resuming a prepared book retains its decoder and a changed grant opens a new source', async () => {
  const driver = new NativeFake();
  const controller = createPlaybackController(driver, () => NOW);
  const book: MediaQueueItem = { ...item(), mediaKind: 'audiobook' };
  await controller.setQueue([book], 0, 41);
  const original = driver.queue;
  const rich = { ...book, artist: 'Book author', albumTitle: 'Exact book',
    bookTiming: { firstChapter: 1, starts: [0, 60], totalChapters: 2, duration: 130 } };
  await controller.setQueue([rich], 0, 41, true);
  assert.equal(driver.queue, original);
  assert.equal(controller.getSnapshot().queue[0]?.artist, 'Book author');
  assert.deepEqual(controller.getSnapshot().queue[0]?.bookTiming?.starts, [0, 60]);
  assert.deepEqual(driver.seekTargets, []);
  await controller.setQueue([book], 0, 65, true);
  assert.deepEqual(driver.seekTargets, [65]);
  await controller.setQueue([{ ...book, source: { ...book.source, headers: { Authorization: 'Bearer replacement' } } }], 0, 65, true);
  assert.notEqual(driver.queue, original);
});

test('music clock updates reach player controls without invalidating the library on each half-second tick', async () => {
  const driver = new NativeFake();
  const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([item()]);
  const browse = browseSnapshotReader(controller.getSnapshot);
  const liveScreens = new Set(), browseScreens = new Set();
  for (let tick = 0; tick <= 120; tick++) {
    driver.emit({ playing: true, positionSeconds: tick / 2 });
    liveScreens.add(controller.getSnapshot());
    browseScreens.add(browse());
  }
  assert.equal(liveScreens.size, 121);
  assert.equal(browseScreens.size, 2);
  assert.equal(controller.getSnapshot().positionSeconds, 60);
  await controller.setShuffle(true);
  assert.equal(browse().controls?.shuffle, true);
  await controller.setQueue([{ ...item(), mediaKind: 'audiobook' }]);
  const bookScreens = new Set();
  for (const positionSeconds of [1, 1.5, 2]) {
    driver.emit({ playing: true, positionSeconds });
    bookScreens.add(browse());
    assert.equal(controller.getSnapshot().positionSeconds, positionSeconds);
  }
  assert.equal(bookScreens.size, 1);
});

test('selecting an item plays it within the native queue and rejects a stale row', async () => {
  const driver = new NativeFake();
  const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([item(), item('two')]);
  const original = driver.queue;
  await controller.selectQueueItem(1, 'two');
  assert.equal(driver.queue, original);
  assert.equal(driver.index, 1);
  assert.equal(driver.plays, 1);
  await assert.rejects(controller.selectQueueItem(0, 'two'));
  assert.equal(driver.index, 1);
  assert.equal(driver.plays, 1);
  await controller.selectQueueItem(0, 'one', false, 160);
  assert.equal(driver.index, 0);
  assert.deepEqual(driver.seekTargets, [160]);
  assert.equal(driver.plays, 1);
  assert.equal(controller.getSnapshot().status, 'paused');
});

class NativeFake implements NativePlaybackDriver {
  renewsSourceAuthorization = false;
  queue: readonly MediaQueueItem[] = [];
  index = 0;
  startSeconds = 0;
  restoredCheckpoints = 0;
  stops = 0;
  plays = 0;
  seekTargets: number[] = [];
  initializePromise = Promise.resolve();
  controls: PlaybackControls = DEFAULT_CONTROLS;
  sleepRequests: SleepTimerRequest[] = [];
  listener: (status: NativePlaybackStatus) => void = () => {};
  initialize() { return this.initializePromise; }
  setQueue(items: readonly MediaQueueItem[], index: number, startSeconds = 0) { this.queue = items; this.index = index; this.startSeconds = startSeconds; }
  confirmRestoredQueue() { this.restoredCheckpoints++; }
  subscribe(listener: (status: NativePlaybackStatus) => void) { this.listener = listener; return () => {}; }
  play() { this.plays++; this.emit({ playing: true }); }
  pause() { this.emit({ playing: false }); }
  async seek(seconds: number) { this.seekTargets.push(seconds); this.emit({ positionSeconds: seconds }); }
  skipTo(index: number) { this.index = index; this.emit({ index, positionSeconds: 0 }); }
  next() { this.skipTo(Math.min(this.index + 1, this.queue.length - 1)); }
  previous() { this.skipTo(Math.max(this.index - 1, 0)); }
  setRate(rate: number) { this.controls = { ...this.controls, rate }; this.emit(); }
  setSkipIntervals(backward: number, forward: number) { this.controls = { ...this.controls, skipBackwardSeconds: backward, skipForwardSeconds: forward }; this.emit(); }
  skip(forward: boolean) { this.seekTargets.push(forward ? this.controls.skipForwardSeconds : -this.controls.skipBackwardSeconds); }
  setRepeat(repeat: RepeatMode) { this.controls = { ...this.controls, repeat }; this.emit(); }
  setShuffle(shuffle: boolean) { this.controls = { ...this.controls, shuffle }; this.emit(); }
  setSleepTimer(timer: SleepTimerRequest) { this.sleepRequests.push({ ...timer }); this.controls = { ...this.controls, sleep: { mode: timer.mode } }; this.emit(); }
  stop() { this.stops++; this.queue = []; }
  emit(partial: Partial<NativePlaybackStatus> = {}) {
    this.listener({ index: this.index, positionSeconds: 12, durationSeconds: 120,
      playing: false, buffering: false, loaded: true, controls: this.controls, ...partial });
  }
}

test('a delayed native prepare failure preserves the checkpoint and a second restore waits for ready', async () => {
  const driver = new NativeFake(), player = createPlaybackController(driver, () => NOW);
  const songs = [item(), item('two'), item()];
  const restore = () => player.restoreQueue(songs, 2, 21.625, DEFAULT_CONTROLS, () => true);
  const failed = restore();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(player.getSnapshot().status, 'loading');
  assert.equal(driver.startSeconds, 21.625);
  driver.emit({ error: { httpStatus: 403 } });
  await assert.rejects(failed, { code: 'access_denied' });
  assert.deepEqual(player.getSnapshot().queue, []);
  assert.equal(driver.restoredCheckpoints, 0);
  const retried = restore();
  await new Promise(resolve => setImmediate(resolve));
  driver.emit({ index: 2, positionSeconds: 21.625 });
  assert.equal(await retried, true);
  assert.equal(driver.restoredCheckpoints, 1);
  const restored = player.getSnapshot();
  assert.deepEqual(restored.queue.map(song => song.id), songs.map(song => song.id));
  assert.equal(restored.status, 'paused'); assert.equal(restored.index, 2); assert.equal(restored.positionSeconds, 21.625);
  assert.equal(driver.plays, 0);
});

test('a newer selection with identical IDs wins even between a decoder error and its rejection handler', async () => {
  const driver = new NativeFake(), player = createPlaybackController(driver, () => NOW);
  const songs = [item(), item('two')];
  const pending = player.restoreQueue(songs, 1, 21, DEFAULT_CONTROLS, () => true);
  await new Promise(resolve => setImmediate(resolve));
  driver.emit({ error: { httpStatus: 403 } });
  const next = player.setQueue(songs, 0, 61);
  assert.equal(await pending, false);
  await next;
  assert.equal(driver.restoredCheckpoints, 0);
  assert.equal(player.getSnapshot().index, 0);
  assert.equal(driver.startSeconds, 61);
  assert.equal(driver.queue.length, 2);
});

test('a stalled provisional restore times out without committing its journal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const driver = new NativeFake(), player = createPlaybackController(driver, () => NOW);
  const pending = player.restoreQueue([item()], 0, 33, DEFAULT_CONTROLS, () => true);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(30_000);
  await assert.rejects(pending, { code: 'native_error' });
  assert.deepEqual(player.getSnapshot().queue, []);
  assert.equal(driver.restoredCheckpoints, 0);
});

test('ready RSS restore bounds a saved position by the decoded length before its first new checkpoint', async () => {
  const driver = new NativeFake(), player = createPlaybackController(driver, () => NOW);
  const episode = { ...item(), mediaKind: 'podcast' as const, durationKind: 'estimate' as const, durationSeconds: 2069 };
  const pending = player.restoreQueue([episode], 0, 2088.012, DEFAULT_CONTROLS, () => true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(driver.startSeconds, 2088.012);
  driver.emit({ durationSeconds: 2088, positionSeconds: 2088.012 });
  assert.equal(await pending, true);
  assert.deepEqual(driver.seekTargets, [2088]);
  assert.equal(driver.restoredCheckpoints, 1);
});

test('observer state excludes credentials and caller mutations cannot change native sources', async () => {
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  const command = item(); await controller.setQueue([command]);
  command.source.headers.Authorization = 'Bearer changed';
  assert.equal(driver.queue[0]!.source.headers.Authorization, 'Bearer secret-one');
  assert.ok(!JSON.stringify(controller.getSnapshot()).includes('secret'));
  assert.ok(!('source' in controller.getSnapshot().queue[0]!));
  assert.ok(Object.isFrozen(controller.getSnapshot().queue[0]));
});

test('whole book removal drops its remote parts and preserves other books and their playback position', async () => {
  const player = createPlaybackController(new NativeFake(), () => NOW);
  const id = '00000000-0000-0000-0000-000000000099';
  const part = { ...item(), mediaKind:'audiobook' as const, artworkRef:{kind:'books' as const,id} };
  const older = { ...item('two'), id:'legacy-part', mediaKind:'audiobook' as const };
  const different = { ...part, id:'other', artworkRef:{kind:'books' as const,id:'00000000-0000-0000-0000-000000000098'} };
  await player.setQueue([part, older, different],2,35);
  assert.equal(await player.removeServerTrack(id,'audiobook',['legacy-part']),false);
  assert.deepEqual(player.getSnapshot().queue.map(q=>q.id),['other']);
  assert.equal(player.getSnapshot().positionSeconds,35);
  assert.equal(await player.removeServerTrack(different.artworkRef.id,'audiobook'),true);
  assert.deepEqual(player.getSnapshot().queue,[]);
});
test('deleting a server song removes every remote occurrence, preserves the current clock and keeps local downloads', async () => {
  const driver = new NativeFake(), player = createPlaybackController(driver, () => NOW);
  const first = item('one'), second = item('two');
  const id = first.source.uri.split('/').at(-2)!;
  const offline = { ...first, id, source: { kind: 'offline' as const,
    uri: 'content://com.cadence.mobile.offline/media/' + 'a'.repeat(64), headers: {} } };
  await player.setQueue([first, first, second, offline], 2);
  driver.emit({ playing: true, positionSeconds: 33 });
  await player.removeServerTrack(id);
  assert.deepEqual(player.getSnapshot().queue.map(q => q.id), [second.id, id]);
  assert.equal(driver.index, 0); assert.equal(driver.startSeconds, 33);
  assert.equal(player.getSnapshot().status, 'playing');
  await player.pause(); await player.removeServerTrack(second.source.uri.split('/').at(-2)!);
  assert.deepEqual(player.getSnapshot().queue.map(q => q.id), [id]);
  assert.equal(driver.startSeconds, 0); assert.equal(driver.plays, 1);
});

test('queue retains per-item credentials and advances one authoritative native index', async () => {
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([item('one'), item('two')]); await controller.play(); await controller.next();
  assert.equal(driver.queue[1]!.source.headers.Authorization, 'Bearer secret-two');
  assert.equal(controller.getSnapshot().index, 1);
  await controller.previous(); assert.equal(controller.getSnapshot().index, 0);
});
test('protected artwork references survive snapshots without arbitrary fields or mutable identity', async () => {
  const driver = new NativeFake(), controller = createPlaybackController(driver, () => NOW);
  const ref = { kind: 'podcast-episodes' as const, id: '00000000-0000-0000-0000-000000000001', privateUrl: 'secret' };
  await controller.setQueue([{ ...item(), artworkRef: ref }]);
  const result = controller.getSnapshot().queue[0]!.artworkRef!;
  assert.deepEqual(result, { kind: ref.kind, id: ref.id }); assert.ok(Object.isFrozen(result));
  ref.id = '00000000-0000-0000-0000-000000000002'; assert.notEqual(result.id, ref.id);
  await assert.rejects(controller.setQueue([{ ...item(), artworkRef: { kind: 'tracks', id: 'https://publisher.example/image' } }]), { code: 'invalid_source' });
});
test('RSS publisher duration stays display-only until the native decoder supplies a playback bound', async () => {
  const driver = new NativeFake(), controller = createPlaybackController(driver, () => NOW);
  const episode: MediaQueueItem = { ...item(), mediaKind: 'podcast', durationSeconds: 2069,
    source: { ...item().source, uri: 'https://music.example.test/api/mobile/v1/podcasts/episodes/00000000-0000-0000-0000-000000000001/stream' } };
  await controller.setQueue([episode]);
  assert.equal(controller.getSnapshot().queue[0]!.durationSeconds, 2069);
  assert.equal(controller.getSnapshot().queue[0]!.durationKind, 'estimate');
  assert.equal(controller.getSnapshot().durationSeconds, 0);
  await controller.seek(2080);
  assert.equal(driver.seekTargets[0], 2080, 'an estimate cannot truncate a cold resume');
  driver.emit({ durationSeconds: 2088, positionSeconds: 2080 });
  await controller.seek(2100);
  assert.equal(driver.seekTargets.at(-1), 2088);
  driver.emit({ durationSeconds: 0 });
  assert.equal(controller.getSnapshot().durationSeconds, 0, 'unknown decoder duration does not fall back to publisher estimate');
  await controller.seek(40_000_000);
  assert.equal(driver.seekTargets.at(-1), 31_536_000);
});

test('rejects HTTP, cross-origin queue, infrastructure keys and remote artwork before native loading', async () => {
  for (const bad of [
    { ...item(), source: { ...item().source, uri: 'http://music.example.test/a' } },
    { ...item(), source: { ...item().source, headers: { 'X-StreamBox-Key': 'owner' } } },
    { ...item(), artworkUri: 'https://music.example.test/art?token=secret' },
    { ...item(), artworkUri: 'file://remote-host/path/art.jpg' },
    { ...item(), source: { ...item().source, uri: 'https://music.example.test/playlist.m3u8' } },
    { ...item(), source: { ...item().source, uri: `${item().source.uri}?token=secret` } },
    { ...item(), source: { ...item().source, headers: { Authorization: 'Bearer one', authorization: 'Bearer two' } } },
  ]) {
    const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
    await assert.rejects(controller.setQueue([bad]), { code: 'invalid_source' });
    assert.equal(driver.queue.length, 0);
  }
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  const other = item('two'); other.source.uri = 'https://other.example.test/a';
  await assert.rejects(controller.setQueue([item(), other]), { code: 'invalid_source' });
});

test('expiry is terminal on next native event and cannot restart through play', async () => {
  let time = NOW; const driver = new NativeFake(); const controller = createPlaybackController(driver, () => time);
  await controller.setQueue([item()]); time += 60_001; driver.emit({ playing: true });
  assert.equal(controller.getSnapshot().error?.code, 'reauth_required');
  assert.equal(driver.queue.length, 0);
  await assert.rejects(controller.play(), { code: 'reauth_required' });
  assert.equal(driver.plays, 0);
});

test('native renewal preserves queue position across copied-token expiry while denials remain terminal', async () => {
  let time = NOW;
  const driver = new NativeFake(); driver.renewsSourceAuthorization = true;
  const controller = createPlaybackController(driver, () => time);
  await controller.setQueue([item('one'), item('two')]);
  time += 900_001;
  driver.emit({ playing: true, positionSeconds: 83 });
  assert.equal(controller.getSnapshot().status, 'playing');
  assert.equal(controller.getSnapshot().positionSeconds, 83);
  await controller.next(); assert.equal(controller.getSnapshot().index, 1);
  await controller.seek(42); assert.equal(controller.getSnapshot().positionSeconds, 42);
  driver.emit({ error: { httpStatus: 401 } });
  assert.equal(controller.getSnapshot().error?.code, 'reauth_required');
  assert.equal(driver.queue.length, 0);
});

test('spoken sources retain exact assets and podcast streams use only the dedicated episode route', async () => {
  const book: MediaQueueItem = { ...item(), mediaKind: 'audiobook', source: { ...item().source,
    uri: item().source.uri + '?asset=11111111-1111-1111-1111-111111111111' } };
  const episode: MediaQueueItem = { ...item('two'), mediaKind: 'podcast', source: { ...item('two').source,
    uri: 'https://music.example.test/api/mobile/v1/podcasts/episodes/22222222-2222-2222-2222-222222222222/stream' } };
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([book, episode]);
  assert.equal(driver.queue[0]!.source.uri, book.source.uri);
  await controller.next(); assert.equal(controller.getSnapshot().queue[1]!.mediaKind, 'podcast');
  await assert.rejects(controller.setQueue([{ ...episode, source: { ...episode.source, uri: episode.source.uri + '?asset=11111111-1111-1111-1111-111111111111' } }]), { code: 'invalid_source' });
});

test('offline commands contain no credentials and allow only the private-provider URI shape', async () => {
  const offline: MediaQueueItem = { ...item(), source: { kind: 'offline',
    uri: 'content://com.cadence.mobile.offline/media/' + 'a'.repeat(64), headers: {} } };
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW + 90_000);
  await controller.setQueue([offline]); await controller.play();
  assert.deepEqual(driver.queue[0]!.source.headers, {});
  for (const source of [
    { ...offline.source, uri: 'file:///private/file' },
    { ...offline.source, uri: 'content://arbitrary/media/' + 'a'.repeat(64) },
    { ...offline.source, uri: offline.source.uri + '?token=secret' },
    { ...offline.source, headers: { Authorization: 'Bearer secret' } },
    { ...offline.source, uri: 'content://com.cadence.mobile.offline/media/../private' },
  ]) await assert.rejects(controller.setQueue([{ ...offline, source }]), { code: 'invalid_source' });
});

test('401, 403 and redirects produce safe terminal errors with no automated replay', async () => {
  for (const [httpStatus, code] of [[401, 'reauth_required'], [403, 'access_denied'], [302, 'redirect_rejected']] as const) {
    const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
    await controller.setQueue([item()]); driver.emit({ error: { httpStatus } });
    driver.emit({ playing: true });
    assert.equal(controller.getSnapshot().error?.code, code);
    assert.equal(controller.getSnapshot().status, 'error');
    assert.equal(driver.queue.length, 0);
  }
});

test('logout during native initialization prevents a delayed queue from reviving playback', async () => {
  let finish!: () => void;
  const driver = new NativeFake(); driver.initializePromise = new Promise(resolve => { finish = resolve; });
  const controller = createPlaybackController(driver, () => NOW);
  const pending = controller.setQueue([item()]); await Promise.resolve();
  await controller.stop(); finish(); await pending;
  driver.emit({ playing: true });
  assert.equal(driver.queue.length, 0); assert.equal(controller.getSnapshot().status, 'idle');
});

test('newer queue selection supersedes an initializing older selection', async () => {
  let finish!: () => void;
  const driver = new NativeFake(); driver.initializePromise = new Promise(resolve => { finish = resolve; });
  const controller = createPlaybackController(driver, () => NOW);
  const first = controller.setQueue([item('one')]); await Promise.resolve();
  const second = controller.setQueue([item('two')]); finish(); await Promise.all([first, second]);
  assert.equal(driver.queue[0]!.id, 'two');
});

test('a rejected old initialization cannot replace the idle state after logout', async () => {
  let reject!: (error: Error) => void;
  const driver = new NativeFake(); driver.initializePromise = new Promise((_, fail) => { reject = fail; });
  const controller = createPlaybackController(driver, () => NOW);
  const pending = controller.setQueue([item()]); await Promise.resolve();
  await controller.stop(); reject(new Error('stale native failure')); await pending;
  await controller.play();
  assert.equal(controller.getSnapshot().status, 'idle');
  assert.equal(driver.plays, 0);
});

test('queued controls from a replaced queue cannot operate on its replacement', async () => {
  let finish!: () => void;
  const driver = new NativeFake(); driver.initializePromise = new Promise(resolve => { finish = resolve; });
  const controller = createPlaybackController(driver, () => NOW);
  const oldQueue = controller.setQueue([item('one')]); await Promise.resolve();
  const oldPlay = controller.play();
  const newQueue = controller.setQueue([item('two')]); finish();
  await Promise.all([oldQueue, oldPlay, newQueue]);
  assert.equal(driver.queue[0]!.id, 'two');
  assert.equal(driver.plays, 0);
});

test('seeks are bounded and native non-finite timings do not enter UI', async () => {
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([item()]); driver.emit();
  await controller.seek(999); await controller.seek(-12);
  assert.deepEqual(driver.seekTargets, [120, 0]);
  driver.emit({ durationSeconds: Infinity, positionSeconds: NaN });
  assert.equal(controller.getSnapshot().positionSeconds, 0);
  assert.equal(controller.getSnapshot().durationSeconds, 0);
});

test('arbitrary native exceptions are sanitized', async () => {
  const driver = new NativeFake(); driver.initializePromise = Promise.reject(new Error('https://secret/?token=secret'));
  const controller = createPlaybackController(driver, () => NOW);
  await assert.rejects(controller.setQueue([item()]), { code: 'native_error' });
  assert.ok(!JSON.stringify(controller.getSnapshot()).includes('secret'));
});

test('speed, skip preferences and timer commands reach the existing native driver', async () => {
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([{ ...item(), mediaKind: 'audiobook' }]); driver.emit();
  const stopped = driver.stops;
  await controller.setRate(1.5); await controller.setSkipIntervals(10, 45);
  await controller.skipBackward(); await controller.skipForward();
  await controller.setRepeat('all'); await controller.setShuffle(true);
  await controller.setSleepTimer({ mode: 'chapter', endSeconds: 90 });
  assert.deepEqual(driver.seekTargets, [-10, 45]);
  assert.equal(controller.getSnapshot().controls?.rate, 1.5);
  assert.equal(controller.getSnapshot().controls?.repeat, 'all');
  assert.equal(controller.getSnapshot().controls?.shuffle, true);
  assert.deepEqual(driver.sleepRequests, [{ mode: 'chapter', endSeconds: 90 }]);
  assert.equal(driver.stops, stopped);
});

test('invalid control inputs preserve ongoing playback and are never sent to native', async () => {
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([item()]); await controller.play(); driver.emit({ playing: true });
  const stopped = driver.stops;
  for (const invalid of [() => controller.setRate(NaN), () => controller.setRate(3),
    () => controller.setSkipIntervals(0, 30), () => controller.setSkipIntervals(15, 15.5),
    () => controller.setSleepTimer({ mode: 'after', seconds: Infinity }),
    () => controller.setSleepTimer({ mode: 'chapter', endSeconds: 10 }),
    () => controller.setSleepTimer({ mode: 'chapter', endSeconds: 121 })]) {
    await assert.rejects(invalid(), { code: 'invalid_control' });
  }
  assert.equal(controller.getSnapshot().status, 'playing');
  assert.equal(driver.stops, stopped); assert.equal(driver.sleepRequests.length, 0);
});

test('native next and previous own shuffle order instead of JS sequential indices', async () => {
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([item('one'), item('two'), { ...item('two'), id: 'three' }]);
  driver.next = () => driver.skipTo(2);
  driver.previous = () => driver.skipTo(0);
  await controller.setShuffle(true); await controller.next();
  assert.equal(controller.getSnapshot().index, 2);
  await controller.previous(); assert.equal(controller.getSnapshot().index, 0);
});

test('rapid restart and previous are serialized while paused, including at the queue start', async () => {
  const driver = new NativeFake();
  const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([item(), item('two')], 1, 45);
  let completeSeek!: () => void;
  const pending = new Promise<void>(resolve => { completeSeek = resolve; });
  const seek = driver.seek.bind(driver);
  driver.seek = async seconds => { await pending; await seek(seconds); };
  const restart = controller.seek(0);
  const previous = controller.previous();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(driver.index, 1);
  completeSeek();
  await Promise.all([restart, previous]);
  assert.equal(controller.getSnapshot().index, 0);
  assert.equal(controller.getSnapshot().positionSeconds, 0);
  await controller.seek(0);
  await controller.previous();
  assert.equal(controller.getSnapshot().index, 0);
  assert.equal(controller.getSnapshot().status, 'paused');
  assert.equal(driver.plays, 0);
  assert.deepEqual(driver.seekTargets, [0, 0]);
});

test('queued timer command cannot revive a timer after logout or queue replacement', async () => {
  const driver = new NativeFake(); const controller = createPlaybackController(driver, () => NOW);
  await controller.setQueue([item()]);
  const timer = controller.setSleepTimer({ mode: 'after', seconds: 900 });
  await controller.stop(); await timer;
  assert.deepEqual(driver.sleepRequests, []);
  assert.equal(controller.getSnapshot().controls?.sleep.mode, 'off');
});
