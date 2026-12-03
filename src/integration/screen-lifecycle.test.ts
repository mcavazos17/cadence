import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { SessionClient, SessionError, trackItem, type SavedSession, type TokenEnvelope } from '../session/client';
import type { ProofScreenProps } from '../ui/ProofScreen';
import type { MediaQueueItem, PlaybackSnapshot } from '../contracts/playback';
import { CatalogPager, parseCatalogPage, musicCreditDestination } from '../session/catalog';
import { mergeRecentListens, resumeRecentSpoken } from '../listening/recent';
import { MusicHistoryRecorder, recentPlayableMusic } from '../session/music-history';
import { ALBUM_REVIEW_CAPABILITY } from '../music-requests/types';
import { OfflineRequestGate, parseOfflineRequest } from '../listening/offline-request';
import { OfflineSpokenError, type OfflineSpokenPlan } from '../listening/offline-spoken';
import { DownloadError } from '../offline/model';
import { PlaybackCommandError } from '../playback/controller';
import { musicContinuation } from '../playback/music-continuation';

// Exercise the real route's exported callbacks without importing React Native in
// Node. This deterministic hook facade retains state/ref/callback identity across
// explicit renders. Startup effects can be run once; it does not model React/native
// scheduling, layout, gestures, or hardware playback acceptance.
const source = readFileSync(new URL('../../app/index.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
} }).outputText;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});
const originA = 'https://a.example';
const originB = 'https://b.example';
const idA = '11111111-1111-1111-1111-111111111111';
const idB = '22222222-2222-2222-2222-222222222222';
function page(origin: string) {
  return { items: [{ id: origin === originA ? idA : idB, title: `Synthetic track ${origin === originA ? 'A' : 'B'}`, available: true }], total: 1 };
}
function token(origin: string): TokenEnvelope {
  return { tokenType: 'Bearer', accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh',
    accessExpiresUtc: new Date(Date.now() + 900000).toISOString(), refreshExpiresUtc: new Date(Date.now() + 86400000).toISOString(),
    sessionId: 'synthetic-session', serverId: origin, principalId: 'synthetic-owner', libraryId: 'synthetic-library' };
}

type Handler = (url: URL, init: RequestInit) => Promise<Response>;
function harness(capabilities = ['device-sessions'], initialSession: SavedSession | null = null) {
  const slots: unknown[] = [];
  const effects: (() => unknown)[] = [];
  let hookIndex = 0;
  const hooks = {
    useState<T>(initial: T | (() => T)) {
      const index = hookIndex++;
      if (!(index in slots)) {
        const state = { value: typeof initial === 'function' ? (initial as () => T)() : initial, set(next: T | ((previous: T) => T)) {
          state.value = typeof next === 'function' ? (next as (previous: T) => T)(state.value) : next;
        } };
        slots[index] = state;
      }
      const state = slots[index] as { value: T; set(next: T | ((previous: T) => T)): void };
      return [state.value, state.set] as const;
    },
    useRef<T>(initial: T) {
      const index = hookIndex++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index] as { current: T };
    },
    useMemo<T>(read: () => T, dependencies: unknown[]) {
      const index = hookIndex++, previous = slots[index] as { value: T; dependencies: unknown[] } | undefined;
      if (!previous || previous.dependencies.length !== dependencies.length || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        slots[index] = { value: read(), dependencies: [...dependencies] };
      }
      return (slots[index] as { value: T }).value;
    },
    useCallback<T>(callback: T, dependencies: unknown[]) {
      const index = hookIndex++;
      const previous = slots[index] as { callback: T; dependencies: unknown[] } | undefined;
      if (!previous || previous.dependencies.length !== dependencies.length ||
        dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        slots[index] = { callback, dependencies: [...dependencies] };
      }
      return (slots[index] as { callback: T }).callback;
    },
    useEffect(effect: () => unknown, dependencies?: unknown[]) {
      const index = hookIndex++, previous = slots[index] as unknown[] | undefined;
      if (!previous || !dependencies || previous.length !== dependencies.length || dependencies.some((item, i) => !Object.is(item, previous[i]))) {
        slots[index] = dependencies ? [...dependencies] : []; effects.push(effect);
      }
    },
    useSyncExternalStore<T>(_subscribe: unknown, getSnapshot: () => T) { hookIndex++; return getSnapshot(); },
  };
  let stored: SavedSession | null = initialSession;
  const handlers = new Map<string, Handler>();
  const requests: URL[] = [];
  const session = new SessionClient(async (raw, init) => {
    const url = new URL(raw);
    requests.push(url);
    const path = url.pathname.replace('/api/mobile/v1', '');
    const handler = handlers.get(path);
    if (handler) return handler(url, init);
    if (path === '/capabilities') return json({ apiVersion: 1, serverId: url.origin, name: `Synthetic ${url.hostname}`,
      capabilities, mediaTypes: ['music'] });
    if (path === '/sessions/enroll' || path === '/sessions/refresh') return json(token(url.origin));
    if (path === '/session') return new Response(null, { status: 204 });
    if (path === '/tracks') return json(page(url.origin));
    throw new Error(`Unexpected synthetic route: ${path}`);
  }, { read: async () => stored, write: async value => { stored = value; }, clear: async () => { stored = null; } });
  const snapshot: PlaybackSnapshot = { queue: [], index: 0, status: 'idle', positionSeconds: 0, durationSeconds: 0 };
  let stop: () => Promise<void> = async () => undefined;
  const playbackCalls = { queues: [] as (readonly MediaQueueItem[])[], queueStarts: [] as number[], seeks: [] as number[], plays: 0 };
  const deletionCalls: string[] = [];
  const offlineCalls = { clears: 0, enqueued: [] as string[], routes: [] as string[], assets: [] as unknown[], episodes: [] as unknown[] };
  let clearDownloads = async () => { offlineCalls.clears++; };
  const route: Record<string, unknown> = {};
  const resolvedOffline: string[] = [];
  let setupQueue: () => Promise<void> = async () => {};
  let persistStart: () => Promise<void> = async () => {};
  let resolveOffline = async (_id: string): Promise<OfflineSpokenPlan> => { throw new DownloadError('not_found'); };
  const playback = { getSnapshot: () => snapshot, stop: () => stop(), removeServerTrack: async (id: string) => { deletionCalls.push('queue:' + id); },
    setQueue: async (items: readonly MediaQueueItem[], _index = 0, startSeconds = 0) => {
    playbackCalls.queues.push(items); playbackCalls.queueStarts.push(startSeconds); await setupQueue();
  },
    play: async () => { playbackCalls.plays++; }, pause: async () => undefined, seek: async (seconds: number) => { playbackCalls.seeks.push(seconds); },
    next: async () => undefined, previous: async () => undefined };
  const module = { exports: {} as { default: () => ProofScreenProps } };
  const imports: Record<string, unknown> = {
    '../src/car/phone-controls': { attachPhoneProgress: () => () => undefined },
    react: hooks, './downloads': { DownloadsScreen: 'DownloadsScreen' },
    './saved': { SavedPane: 'SavedPane' }, './discovery': { DiscoveryPane: 'DiscoveryPane' },
    'react/jsx-runtime': { jsx: (_type: unknown, props: ProofScreenProps) => props },
    '../src/ui/AppearancePreferences': { useAppearancePreference: () => ({ theme: 'system', setTheme: async () => {} }) },
    'expo-secure-store': { getItemAsync: async () => null, setItemAsync: async () => undefined },
    'expo-router': { useLocalSearchParams: () => route, router: { push: (route: string) => { offlineCalls.routes.push(route); }, setParams: (params: Record<string, unknown>) => Object.assign(route, params) } },
    expo: { uuid: { v4: () => idA } },
    '../src/artwork/cache': { clearArtwork: async () => undefined },
    '../src/metadata/native': { clearMusicMetadata: () => undefined },
    '../src/library/native': { requestLibraryPage: (path: string) => session.requestCatalog(path), clearLibraryCache: async () => undefined,
      libraryCatalogChanged: () => { deletionCalls.push('mirror'); } },
    '../src/offline/queue-restore': { restoreQueueJournal: async () => false,
      resolveQueueReference: (ref: { id: string; assetId: string }) => session.queueAsset({ id: ref.id, mediaKind: 'music', title: 'Fixture track' }, ref.assetId) },
    '../src/offline/queue-journal': { clearQueueJournal: async () => undefined, readQueueScope: async () => undefined },
    '../src/listening/book-cache-native': { cachedBook: async () => undefined, forgetCachedBook: async (_scope: unknown, id: string) => deletionCalls.push('cached:' + id) },
    '../src/playback/preferences-native': { clearPlaybackPreferences: async () => undefined },
    '../src/playback/controller': { PlaybackCommandError },
    '../src/playback/music-continuation': { musicContinuation },
    '../src/offline/model': { DownloadError },
    '../src/listening/offline-request': { OfflineRequestGate, parseOfflineRequest },
    '../src/listening/offline-spoken': { OfflineSpokenError },
    '../src/listening/recent-native': { useRecentListens: () => [], clearRecentListens: async () => {},
      forgetRecentListen: async (_scope: string, id: string) => { deletionCalls.push('recent:' + id); } },
    '../src/listening/native': { readShelfProgress: session.getProgress.bind(session) },
    '../src/listening/recent': { mergeRecentListens, resumeRecentSpoken },
    '../src/session/music-history': { MusicHistoryRecorder, recentPlayableMusic },
    // This fixture exercises routes without listening-progress advertised. The
    // journal/recorder/resume behavior is covered by its separate focused tests.
    '../src/listening/use-spoken-progress': { useSpokenProgress: () => ({ forgetBook: (id: string) => { deletionCalls.push('progress:' + id); return []; }, prepare: async (selection: unknown) => ({ selection }), persistStart: () => persistStart(), activate: async () => undefined,
      prepareOffline: async (plan: OfflineSpokenPlan) => ({ selection: { ...plan.selection!, startSeconds: 23 } }),
      clear: async () => undefined, recover: async () => undefined, reattach: async () => undefined,
      presentation: {}, pause: playback.pause, seek: playback.seek }) },
    '../src/offline/native': { downloads: { available: true, clear: () => clearDownloads(), enqueueTrack: async (id: string) => { offlineCalls.enqueued.push(id); },
      resolveSpoken: async (id: string) => { resolvedOffline.push(id); return resolveOffline(id); },
      enqueueAsset: async (part: unknown) => { offlineCalls.assets.push(part); }, enqueueEpisode: async (episode: unknown) => { offlineCalls.episodes.push(episode); } } },
    '../src/playback': { playback, usePlayback: () => snapshot },
    '../src/session/native': { session },
    '../src/music-requests/types': { ALBUM_REVIEW_CAPABILITY },
    '../src/session/client': { SessionError, trackItem },
    '../src/session/catalog': { CatalogPager, parseCatalogPage, musicCreditDestination },
    '../src/ui/ProofScreen': { ProofScreen: () => undefined },
  };
  runInNewContext(compiled, { module, exports: module.exports, require(name: string) {
    assert.ok(name in imports, `Unmocked route import: ${name}`);
    return imports[name];
  } }, { filename: 'app/index.tsx' });
  const render = () => { hookIndex = 0; return module.exports.default(); };
  const settle = async () => { for (let i = 0; i < 12; i++) { render(); for (const effect of effects.splice(0)) effect(); await new Promise(resolve => setImmediate(resolve)); } };
  return {
    render, session, handlers, requests, playbackCalls, offlineCalls, route, resolvedOffline, settle, snapshot, deletionCalls,
    setQueueSetup(handler: () => Promise<void>) { setupQueue = handler; },
    setStartPersistence(handler: () => Promise<void>) { persistStart = handler; },
    start: settle,
    setOfflineResolver(handler: (id: string) => Promise<OfflineSpokenPlan>) { resolveOffline = handler; },
    setDownloadClear(handler: () => Promise<void>) { clearDownloads = handler; },
    setStop(handler: () => Promise<void>) { stop = handler; },
    async enroll(origin: string) {
      await render().onConnect(origin);
      assert.equal(render().connection.phase, 'approval');
      await render().onEnroll('synthetic-code', 'Synthetic phone');
    },
  };
}

test('only an accepted delete refreshes the library and a retained confirmation cannot target another account', async () => {
  const f = harness(['device-sessions', 'music-deletion', 'music-deletion-eligibility', 'torrent-protected-deletion']);
  await f.start(); await f.enroll(originA); await f.settle();
  const action = f.render().browser!.musicDeletion!;
  f.handlers.set('/tracks/' + idA + '/deletion-eligibility', async () => json({ status:'deletable' }));
  assert.equal(await action.eligibility(idA), 'deletable');
  f.handlers.set('/tracks/' + idA, async () => json({}, 409));
  await assert.rejects(action.remove(idA), { code: 'track_not_deletable' });
  assert.deepEqual(f.deletionCalls, []);
  let attempts = 0; let removed = false;
  f.handlers.set('/tracks/' + idA, async (_url, init) => {
    assert.equal(init.method, 'DELETE'); removed = true; attempts++; return new Response(null, { status: 204 });
  });
  f.handlers.set('/tracks', async () => json(removed ? { items: [], total: 0 } : page(originA)));
  await action.remove(idA);
  assert.deepEqual(f.deletionCalls, ['mirror', 'queue:' + idA, 'recent:' + idA]);
  assert.equal(f.render().browser?.snapshot.total, 0);
  await f.render().onDisconnect(); await f.enroll(originB);
  await assert.rejects(action.remove(idA), { code: 'superseded' }); assert.equal(attempts, 1);
});

test('opening book options discovers a server upgrade and requests the current device grant on the selected book', async () => {
  const capabilities=['device-sessions','spoken-collections'];
  const f=harness(capabilities);
  await f.start(); await f.enroll(originA); await f.settle();
  const options=f.render().spoken!.bookDeletion!;
  const checks=() => f.requests.filter(url=>url.pathname.endsWith('/deletion-eligibility')).length;
  assert.equal(checks(),0);
  await assert.rejects(options.eligibility(idA),{code:'incompatible'}); assert.equal(checks(),0);
  capabilities.push('music-deletion','music-deletion-eligibility','torrent-protected-deletion');
  let granted=false;
  f.handlers.set('/books/'+idA+'/deletion-eligibility',async (_url, init) => {
    assert.equal(init.method,undefined);
    return granted ? json({status:'deletable'}) : json({errorCode:'music_deletion_denied'},403);
  });
  await assert.rejects(options.eligibility(idA),{code:'music_deletion_denied'}); assert.equal(checks(),1);
  granted=true;
  assert.equal(await options.eligibility(idA),'deletable'); assert.equal(checks(),2);
  assert.deepEqual(f.deletionCalls,[]);
});

test('whole-book deletion leaves local state intact if a part starts seeding and evicts only the confirmed book', async () => {
  const f = harness(['device-sessions','music-deletion','music-deletion-eligibility','torrent-protected-deletion']);
  await f.start(); await f.enroll(originA); await f.settle();
  const action = f.render().spoken!.bookDeletion!;
  f.handlers.set('/books/'+idA+'/deletion-eligibility', async () => json({status:'seeding'}));
  assert.equal(await action.eligibility(idA), 'seeding');
  f.handlers.set('/books/'+idA, async () => json({errorCode:'torrent_seeding'},409));
  await assert.rejects(action.remove(idA),{code:'torrent_seeding'});
  assert.deepEqual(f.deletionCalls, []); assert.equal(f.render().spoken?.deletedBook,undefined);
  f.handlers.set('/books/'+idA, async (_url, init) => { assert.equal(init.method,'DELETE'); return new Response(null,{status:204}); });
  await action.remove(idA);
  assert.deepEqual(f.deletionCalls,['mirror','progress:'+idA,'queue:'+idA,'cached:'+idA,'recent:'+idA]);
  assert.equal(f.render().spoken?.deletedBook?.id,idA);
  await f.render().onDisconnect(); assert.equal(f.render().spoken?.bookDeletion,undefined);
  await assert.rejects(action.remove(idA),{code:'superseded'});
});
test('Music shelves settle independently when history is unavailable and the album collection is empty', async () => {
  const f = harness(['device-sessions', 'music-collections']);
  await f.start();
  const history = deferred<Response>(), albums = deferred<Response>();
  f.handlers.set('/history', () => history.promise);
  f.handlers.set('/albums', () => albums.promise);
  await f.enroll(originA);
  await f.settle();
  assert.equal(f.render().catalog.recentLoading, true);
  assert.equal(f.render().catalog.albumsLoading, true);
  assert.equal(f.render().catalog.homeLoading, false);
  history.resolve(json({}, 503));
  await f.settle();
  assert.equal(f.render().catalog.recentLoading, false);
  assert.equal(f.render().catalog.albumsLoading, true);
  albums.resolve(json({ items: [], total: 0 }));
  await f.settle();
  assert.equal(f.render().catalog.albumsLoading, false);
});

test('import receipt plays the exact asset first and keeps the distinct upcoming music with its exact asset', async () => {
  const f = harness(); await f.enroll(originA);
  const importedAsset = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const nextAsset = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  f.handlers.set('/assets/' + importedAsset + '/identity', async () => json({ trackId: idA, assetId: importedAsset }));
  const next = { id: idB, title: 'Next recording', mediaKind: 'music' as const, catalogSource: { trackId: idB, assetId: nextAsset } };
  f.snapshot.queue = [{ id: idA, title: 'Original', mediaKind: 'music' }, next, next,
    { id: idA, title: 'Duplicate of seed', mediaKind: 'music', catalogSource: { trackId: idA } }];
  await f.render().onPlayImported!(idA, importedAsset);
  const queue = f.playbackCalls.queues[0]!;
  assert.deepEqual(Array.from(queue, item => item.id), [idA, idB]);
  assert.deepEqual(Array.from(queue, item => new URL(item.source.uri).searchParams.get('asset')), [importedAsset, nextAsset]);
  assert.equal(f.playbackCalls.plays, 1);
});

test('the artist album grid pages independently of tracks and reopens on Back from an album', async () => {
  const f = harness(); await f.enroll(originA);
  const album = (id: string, title: string) => ({ id, title, artist: 'Atlas', artistId: idA, available: true, trackCount: 2 });
  f.handlers.set('/albums', async url => {
    assert.equal(url.searchParams.get('artistId'), idA);
    return json(url.searchParams.get('cursor') === 'second'
      ? { items: [album(idB, 'Two')], total: 2 }
      : { items: [album(idA, 'One')], total: 2, nextCursor: 'second' });
  });
  f.handlers.set('/artists/' + idA + '/tracks', async () => json({ items: [{ id: idB, title: 'Song', available: true }], total: 1 }));
  f.handlers.set('/albums/' + idB + '/tracks', async () => json({ items: [], total: 0 }));
  await f.render().browser!.onBrowse({ kind: 'artistTracks', id: idA }, 'Atlas');
  await f.settle();
  f.render().browser!.onArtistTab!('Albums');
  f.render().browser!.artistShelf!.more!(); await f.settle();
  assert.deepEqual(Array.from(f.render().browser!.artistShelf!.albums, row => row.title), ['One', 'Two']);
  await f.render().browser!.onBrowse({ kind: 'albumTracks', id: idB }, 'Two'); await f.settle();
  await f.render().browser!.onBack(); await f.settle();
  const artist = f.render().browser!;
  assert.equal(artist.title, 'Atlas'); assert.equal(artist.artistTab, 'Albums');
  assert.deepEqual(Array.from(artist.artistShelf!.albums, row => row.id), [idA, idB]);
  await artist.onBack(); await f.settle();
  assert.equal(f.render().browser!.artistTab, 'Tracks');
});

test('library continuations prefer matching artists, keep recent order within that group, and stop after twelve alternatives', () => {
  const seed = { id: idA, title: 'Seed', artist: 'Music Artist', mediaKind: 'music' as const };
  const candidates = Array.from({ length: 16 }, (_, i) => ({ ...seed, id: String(i), title: 'Song ' + i, artist: i === 3 || i === 9 ? 'Music Artist' : 'Other' }));
  const queue = musicContinuation(seed, { queue: [], index: 0, positionSeconds: 0, durationSeconds: 0, status: 'idle' },
    [seed, ...candidates, ...candidates]);
  assert.deepEqual(queue.map(item => item.id), ['3', '9', '0', '1', '2', '4', '5', '6', '7', '8', '10', '11']);
});

test('a one-song library search continues with available music, never borrows from a book, and an explicit album stays bounded', async () => {
  const f = harness(); await f.enroll(originA);
  const unavailable = { id: '33333333-3333-3333-3333-333333333333', title: 'Missing', available: false };
  const first = { id: idA, title: 'Search match', available: true };
  const next = { id: idB, title: 'Another track', available: true };
  f.snapshot.queue = [{ id: 'part-one', title: 'First chapter', mediaKind: 'audiobook' },
    { id: 'part-two', title: 'Next chapter', mediaKind: 'audiobook' }];
  f.handlers.set('/tracks', async u => json(u.searchParams.get('q') ? { items: [first], total: 1 }
    : { items: [first, unavailable, next], total: 3 }));
  await f.render().browser!.onBrowse({ kind: 'tracks', query: 'Search match' }, 'Search match');
  await f.render().onPlayTrack(idA);
  assert.deepEqual(Array.from(f.playbackCalls.queues[0]!, item => item.id), [idA, idB]);
  f.handlers.set('/albums/' + idA + '/tracks', async () => json({ items: [first], total: 1 }));
  await f.render().browser!.onBrowse({ kind: 'albumTracks', id: idA }, 'Album');
  await f.render().onPlayTrack(idA);
  assert.deepEqual(Array.from(f.playbackCalls.queues[1]!, item => item.id), [idA]);
});

test('a failed optional library lookup still plays the imported asset and a changed session cancels an in-flight continuation', async () => {
  const f = harness(); await f.enroll(originA);
  f.handlers.set('/assets/' + idA + '/identity', async () => json({ trackId: idA, assetId: idA }));
  f.handlers.set('/tracks', async () => { throw Error('temporary catalog failure'); });
  await f.render().onPlayImported!(idA, idA);
  assert.equal(f.playbackCalls.queues[0]!.length, 1);
  const started = deferred<void>(), pending = deferred<Response>();
  f.handlers.set('/tracks', () => { started.resolve(); return pending.promise; });
  const importPlayback = f.render().onPlayImported!(idA, idA).catch(() => {});
  await started.promise;
  await f.render().onDisconnect();
  pending.resolve(json(page(originA)));
  await importPlayback;
  assert.equal(f.playbackCalls.plays, 1);
});

test('pending catalog A cannot suppress the first catalog load after enrolling B', { timeout: 3000 }, async () => {
  const f = harness();
  await f.enroll(originA);
  const pendingA = deferred<Response>();
  f.handlers.set('/tracks', async url => url.origin === originA ? pendingA.promise : json(page(originB)));
  const refreshA = f.render().onRefresh();
  await f.render().onDisconnect();
  await f.enroll(originB);
  pendingA.resolve(json(page(originA)));
  await refreshA;
  assert.equal(f.render().connection.phase, 'connected');
  assert.equal(f.render().connection.serverUrl, originB);
  assert.deepEqual(Array.from(f.render().catalog.tracks, item => item.id), [idB]);
  assert.equal(f.requests.filter(url => url.origin === originB && url.pathname.endsWith('/tracks')).length, 1);
});

test('cold offline connection retry preserves downloads; deliberate changed-origin replacement clears retained scope', async () => {
  const initial = { ...token(originA), origin: originA };
  const f = harness(['device-sessions'], initial);
  f.handlers.set('/capabilities', async () => { throw new Error('offline'); });
  await f.start();
  assert.equal(f.render().connection.phase, 'error');
  assert.equal(f.session.isConnected, false);
  await f.render().onConnect(originA);
  assert.equal(f.render().connection.phase, 'error');
  assert.equal(f.offlineCalls.clears, 0);
  await f.render().onRefresh();
  assert.equal(f.render().connection.phase, 'error');
  assert.equal(f.offlineCalls.clears, 0);
  assert.equal(f.requests.some(url => url.pathname.endsWith('/session')), false);
  f.handlers.delete('/capabilities');
  await f.render().onRefresh();
  assert.equal(f.render().connection.phase, 'connected');
  assert.equal(f.offlineCalls.clears, 0);
  const replacement = harness(['device-sessions'], initial);
  replacement.handlers.set('/capabilities', async () => { throw new Error('offline'); });
  await replacement.start();
  replacement.handlers.delete('/capabilities');
  await replacement.render().onConnect(originB);
  assert.equal(replacement.offlineCalls.clears, 1);
  assert.equal(replacement.render().connection.phase, 'approval');
  assert.equal(replacement.render().connection.serverUrl, originB);
});

test('spoken downloads retain asset versus RSS episode identity and hide without managed capability', async () => {
  const unsupported = harness(); await unsupported.enroll(originA);
  assert.equal(unsupported.render().spoken!.download, undefined);
  const f = harness(['device-sessions', 'managed-downloads']); await f.enroll(originA);
  const spoken = { entity: { kind: 'books' as const, id: idB }, lastPartId: idA };
  await f.render().spoken!.download!({ id: idA, kind: 'part', title: 'Part two', durationSeconds: 120 }, 'audiobook', 'Book', spoken);
  await f.render().spoken!.download!({ id: idB, kind: 'episode', title: 'RSS episode' }, 'podcast', 'Show', { entity: { kind: 'rss', id: idB }, lastPartId: idB });
  assert.deepEqual(JSON.parse(JSON.stringify(f.offlineCalls.assets)), [{ id: idA, title: 'Part two', durationSeconds: 120, mediaKind: 'audiobook', collectionTitle: 'Book', spoken }]);
  assert.deepEqual(JSON.parse(JSON.stringify(f.offlineCalls.episodes)), [{ id: idB, title: 'RSS episode', showTitle: 'Show' }]);
});

test('book chapter selection resolves exact ordered assets and seeks relative to its selected part', async () => {
  const f = harness(); await f.enroll(originA);
  for (const asset of [idA, idB]) f.handlers.set(`/assets/${asset}/identity`, async () => json({ trackId: idA, assetId: asset }));
  const first = { kind: 'part' as const, id: idA, title: 'Part one', durationSeconds: 120 };
  const second = { kind: 'part' as const, id: idB, title: 'Part two', durationSeconds: 180 };
  await f.render().spoken!.play({ entry: first, parts: [first, second], mediaKind: 'audiobook', collectionTitle: 'Synthetic book', startSeconds: 50 });
  const queue = f.playbackCalls.queues[0]!;
  assert.equal(queue.length, 2);
  assert.deepEqual(Array.from(queue, item => new URL(item.source.uri).searchParams.get('asset')), [idA, idB]);
  assert.ok(queue.every(item => item.mediaKind === 'audiobook'));
  assert.deepEqual(f.playbackCalls.queueStarts, [50]); assert.deepEqual(f.playbackCalls.seeks, []); assert.equal(f.playbackCalls.plays, 1);
});

test('RSS episode playback uses the protected episode route without a direct feed enclosure', async () => {
  const f = harness(); await f.enroll(originA);
  await f.render().spoken!.play({ entry: { kind: 'episode', id: idB, title: 'Synthetic episode' }, mediaKind: 'podcast', collectionTitle: 'Feed', startSeconds: 0 });
  assert.equal(f.playbackCalls.queues[0]?.[0]?.source.uri, `${originA}/api/mobile/v1/podcasts/episodes/${idB}/stream`);
  assert.deepEqual(f.playbackCalls.seeks, []); assert.equal(f.playbackCalls.plays, 1);
});

test('failed progress storage waits for pending native setup before stopping and admitting a retry', async () => {
  const f = harness(); await f.enroll(originA);
  const setup = deferred<void>(), began = deferred<void>();
  let stops = 0;
  f.setQueueSetup(() => { began.resolve(); return setup.promise; });
  f.setStartPersistence(async () => { throw Error('failed storage'); });
  f.setStop(async () => { stops++; });
  const selection = {entry: { kind: 'part' as const, id: idA, trackId: idB, title: 'Part' }, mediaKind: 'audiobook' as const, collectionTitle: 'Book', startSeconds: 0};
  const failed = assert.rejects(f.render().spoken!.play(selection), /failed storage/);
  await began.promise;
  assert.equal(f.render().openingBook, 'Book');
  await f.render().spoken!.play(selection);
  assert.equal(f.playbackCalls.queues.length, 1);
  assert.equal(stops, 0);
  setup.resolve(); await failed;
  assert.equal(f.render().openingBook, undefined);
  assert.equal(stops, 1);
  assert.equal(f.playbackCalls.plays, 0);
  f.setStartPersistence(async () => {});
  await f.render().spoken!.play(selection);
  assert.equal(f.playbackCalls.plays, 1);
});

test('explicit sign-out waits for download removal before revoking the account', async () => {
  const f = harness(); await f.enroll(originA);
  const clearing = deferred<void>(), started = deferred<void>();
  f.setDownloadClear(async () => { started.resolve(); await clearing.promise; });
  const logout = f.render().onDisconnect(); await started.promise;
  assert.equal(f.session.isConnected, true);
  assert.equal(f.requests.filter(url => url.pathname.endsWith('/session')).length, 0);
  clearing.resolve(); await logout;
  assert.equal(f.session.isConnected, false);
  f.render().downloads!.open(); assert.deepEqual(f.offlineCalls.routes, ['/downloads']);
});

test('network catalog failure keeps offline files and account scope; failed explicit clear keeps sign-out retryable', async () => {
  const f = harness(); await f.enroll(originA);
  f.handlers.set('/tracks', async () => { throw new Error('Synthetic unreachable network'); });
  await f.render().onRefresh();
  assert.equal(f.session.isConnected, true); assert.equal(f.offlineCalls.clears, 0);
  f.setDownloadClear(async () => { throw new Error('Synthetic storage failure'); });
  await assert.rejects(async () => f.render().onDisconnect());
  assert.equal(f.session.isConnected, true); assert.equal(f.render().connection.phase, 'connected');
});

test('a stale catalog finally cannot release the newer connection fetch lock', { timeout: 3000 }, async () => {
  const f = harness();
  await f.enroll(originA);
  const pendingA = deferred<Response>();
  const pendingB = deferred<Response>();
  const requestedB = deferred<void>();
  f.handlers.set('/tracks', async url => {
    if (url.origin === originA) return pendingA.promise;
    requestedB.resolve();
    return pendingB.promise;
  });
  const refreshA = f.render().onRefresh();
  await f.render().onDisconnect();
  await f.render().onConnect(originB);
  const enrollB = f.render().onEnroll('synthetic-code', 'Synthetic phone');
  await requestedB.promise;
  pendingA.resolve(json(page(originA)));
  await refreshA;
  const redundantRefresh = f.render().onRefresh();
  pendingB.resolve(json(page(originB)));
  await Promise.all([enrollB, redundantRefresh]);
  assert.equal(f.requests.filter(url => url.origin === originB && url.pathname.endsWith('/tracks')).length, 1);
  assert.deepEqual(Array.from(f.render().catalog.tracks, item => item.id), [idB]);
  assert.equal(f.render().catalog.loading, false);
});

test('an older sign-out completion cannot replace a newly connected B state', { timeout: 3000 }, async () => {
  const f = harness();
  await f.enroll(originA);
  const pendingRevoke = deferred<Response>();
  const revokeStarted = deferred<void>();
  f.handlers.set('/session', async () => { revokeStarted.resolve(); return pendingRevoke.promise; });
  const firstSignOut = f.render().onDisconnect();
  await revokeStarted.promise;
  assert.equal(f.render().connection.phase, 'connecting');
  await f.render().onDisconnect();
  await f.enroll(originB);
  pendingRevoke.resolve(new Response(null, { status: 204 }));
  await firstSignOut;
  assert.equal(f.session.isConnected, true);
  assert.equal(f.session.serverOrigin, originB);
  assert.equal(f.render().connection.phase, 'connected');
  assert.equal(f.render().connection.serverUrl, originB);
  assert.deepEqual(Array.from(f.render().catalog.tracks, item => item.id), [idB]);
});

test('stale approval recovery cannot sign out B after delayed playback cleanup', { timeout: 3000 }, async () => {
  const f = harness();
  await f.enroll(originA);
  const pendingStop = deferred<void>();
  const stopStarted = deferred<void>();
  let stops = 0;
  f.setStop(async () => {
    if (++stops === 1) { stopStarted.resolve(); await pendingStop.promise; }
  });
  f.handlers.set('/tracks', async url => url.origin === originA ? json({}, 401) : json(page(originB)));
  f.handlers.set('/sessions/refresh', async () => json({}, 401));
  const refreshA = f.render().onRefresh();
  await stopStarted.promise;
  await f.render().onDisconnect();
  await f.enroll(originB);
  pendingStop.resolve();
  await refreshA;
  assert.equal(f.session.isConnected, true);
  assert.equal(f.session.serverOrigin, originB);
  assert.equal(f.render().connection.phase, 'connected');
  assert.deepEqual(Array.from(f.render().catalog.tracks, item => item.id), [idB]);
});

const savedDownloadId = 'a'.repeat(64);
function savedSpoken(): OfflineSpokenPlan {
  const item: MediaQueueItem = { id: idA, title: 'Saved part', albumTitle: 'Saved book', mediaKind: 'audiobook', durationSeconds: 120,
    source: { kind: 'offline', uri: `content://com.cadence.mobile.offline/media/${savedDownloadId}`, headers: {} } };
  return { downloadId: savedDownloadId, trackId: idB, assetId: idA, resourceKind: 'track', item,
    lastPartId: idB, selection: { entry: { id: idA, kind: 'part', title: item.title, durationSeconds: 120 }, entity: { kind: 'books', id: idB },
      mediaKind: 'audiobook', collectionTitle: 'Saved book', startSeconds: 0, resume: true } };
}
test('cold spoken offline route waits for initialization and consumes its opaque request exactly once', async () => {
  const f = harness(); f.setOfflineResolver(async () => savedSpoken());
  Object.assign(f.route, { offlineId: savedDownloadId, offlineRequest: idA, entity: 'untrusted-route-entity' });
  await f.start();
  assert.deepEqual(f.resolvedOffline, [savedDownloadId]);
  assert.equal(f.playbackCalls.queues[0]![0]!.id, idA);
  assert.deepEqual(f.playbackCalls.queueStarts, [23]); assert.deepEqual(f.playbackCalls.seeks, []);
  assert.equal(f.playbackCalls.plays, 1);
  Object.assign(f.route, { offlineId: savedDownloadId, offlineRequest: idA }); await f.settle();
  assert.equal(f.playbackCalls.plays, 1);
  assert.equal(f.requests.length, 0, 'native saved playback needs no catalog request');
});
test('logout fences a delayed native offline resolution and prevents its old playback', async () => {
  const f = harness(); await f.start();
  const pending = deferred<OfflineSpokenPlan>(); f.setOfflineResolver(() => pending.promise);
  Object.assign(f.route, { offlineId: savedDownloadId, offlineRequest: idA }); await f.settle();
  await f.render().onDisconnect();
  pending.resolve(savedSpoken()); await f.settle();
  assert.equal(f.playbackCalls.queues.length, 0);
  assert.equal(f.playbackCalls.plays, 0);
  assert.equal(f.render().connection.phase, 'disconnected');
});
test('deleted offline media produces a visible recoverable message without touching playback', async () => {
  const f = harness(); await f.start();
  Object.assign(f.route, { offlineId: savedDownloadId, offlineRequest: idA }); await f.settle();
  assert.equal(f.playbackCalls.plays, 0);
  assert.equal(f.render().connection.message, new DownloadError('not_found').message);
});

test('a ready request plays the indexed asset, and a changed asset cannot replace the playing queue', async () => {
  const f = harness(['device-sessions', 'music-requests']); await f.enroll(originA);
  const action = f.render().browser!.musicRequests!;
  assert.equal(action.enabled, true);
  const request = { id: idB, provider: 'lidarr' as const, kind: 'album' as const, title: 'Release', artist: 'Band',
    status: 'available' as const, createdUtc: new Date().toISOString(), updatedUtc: new Date().toISOString(),
    playable: { tracks: [{ trackId: idA, assetId: idB }] } };
  const lookup = '/assets/' + idB + '/identity';
  f.handlers.set(lookup, () => Promise.resolve(json({ trackId: idA, assetId: idB })));
  await action.onPlayReady(request);
  assert.equal(f.playbackCalls.queues[0]?.[0]?.id, idA);
  assert.ok(f.playbackCalls.queues[0]?.[0]?.source.uri.endsWith('/tracks/' + idA + '/stream?asset=' + idB));
  f.handlers.set(lookup, () => Promise.resolve(json({ trackId: idB, assetId: idB })));
  await assert.rejects(action.onPlayReady(request));
  assert.equal(f.playbackCalls.queues.length, 1);
});

test('recent history plays the selected recording outside the catalog page and fences a late prior account', async () => {
  const f = harness(['device-sessions', 'music-collections']);
  const stale = deferred<Response>(), historyPage = (id: string) => ({ items: [{ trackId: id, playedUtc: '2026-11-23T10:20:00Z' }] });
  f.handlers.set('/history', async url => url.origin === originA ? stale.promise : json(historyPage(idA)));
  f.handlers.set('/tracks/' + idA, async () => json({ id: idA, available: true, title: 'History only' }));
  await f.start(); await f.enroll(originA); await f.settle();
  await f.render().onDisconnect();
  await f.enroll(originB); await f.settle();
  assert.equal(f.render().catalog.recentListens?.[0]?.title, 'History only');
  assert.notEqual(f.render().catalog.homeSongs?.[0]?.id, idA);
  stale.resolve(json(historyPage(idB))); await f.settle();
  assert.equal(f.render().catalog.recentListens?.[0]?.id, idA);
  await f.render().catalog.onPlayRecent!(f.render().catalog.recentListens![0]!);
  assert.equal(f.playbackCalls.queues.at(-1)?.[0]?.source.uri, originB + '/api/mobile/v1/tracks/' + idA + '/stream');
  assert.equal(f.playbackCalls.plays, 1);
});

test('a slow recent book lookup cannot replace the song selected afterward', async () => {
  const f = harness(['device-sessions', 'spoken-collections']);
  await f.enroll(originA);
  const started = deferred<void>(), detail = deferred<Response>();
  f.handlers.set('/spoken/books/' + idB, () => { started.resolve(); return detail.promise; });
  const opening = f.render().catalog.onPlayRecent!({ id: idB, title: 'Morning Star', mediaKind: 'audiobook',
    partId: idB, playedAt: 123, positionSeconds: 139, progressKind: 'books' });
  await started.promise;
  await f.render().onPlayTrack(idA);
  detail.resolve(json({ id: idB, kind: 'books', title: 'Morning Star', parts: [{ assetId: idB, trackId: idB, title: 'Part one', chapters: [] }] }));
  await opening;
  assert.equal(f.playbackCalls.queues.length, 1);
  assert.equal(f.playbackCalls.queues[0]?.[0]?.id, idA);
});
