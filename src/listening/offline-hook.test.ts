import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ListeningJournal } from './journal';
import { ListeningPlaybackRecorder } from './playback-recorder';
import { resumeSpokenSelection } from './selection';
import * as recovery from './recovery';
import { boundedPositionMs, MAX_POSITION_SECONDS, resumePositionMs } from './position';
import { OfflineSpokenError, offlineSpokenPlan, parseOfflinePlayback } from './offline-spoken';
import type { NativeProgressContext } from './native-checkpoint';
import { EMPTY_PROGRESS, type ProgressPoint } from './types';
import type { PlaybackSnapshot } from '../contracts/playback';
import type { SpokenSelection } from '../session/spoken';
import type { useSpokenProgress } from './use-spoken-progress';
const part = '11111111-1111-1111-1111-111111111111', book = '22222222-2222-2222-2222-222222222222';
const last = '33333333-3333-3333-3333-333333333333', downloadId = 'a'.repeat(64);
const entity = { kind: 'books' as const, id: book };
const compiled = ts.transpileModule(readFileSync(new URL('./use-spoken-progress.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function plan(linked = true) {
  return offlineSpokenPlan(parseOfflinePlayback({ downloadId, trackId: book, assetId: part, resourceKind: 'track', mediaKind: 'audiobook',
    title: 'Saved part', durationSeconds: 120, spoken: linked ? { entity, lastPartId: last } : undefined,
    source: { kind: 'offline', uri: `content://com.cadence.mobile.offline/media/${downloadId}`, headers: {} } }, downloadId));
}
function fixture(runEffects = false, getPlaybackBook: () => Promise<SpokenSelection | undefined> = async () => undefined, journalAvailable = true) {
  const scope = { origin: 'https://fixture.invalid', serverId: 'server', libraryId: 'library', principalId: 'owner', deviceSessionId: 'device' };
  let sequence = 0, point: ProgressPoint = { ...EMPTY_PROGRESS }; const disk = new Map<string, string>();
  const journal = new ListeningJournal(scope, { currentScope: async () => scope,
    get: async () => { throw Error('Offline prepare must not fetch progress'); },
    post: async (_entity, write) => {
      if (write.baseRevision !== point.revision || write.epoch !== point.epoch) return { kind: 'conflict', current: point };
      point = { revision: point.revision + 1, epoch: point.epoch + (write.action === 'reopen' ? 1 : 0), partId: write.partId,
        positionMs: write.positionMs, completed: write.action === 'complete' };
      return { kind: 'accepted', point };
    },
  }, { read: async key => disk.get(key) ?? null, write: async (key, value) => { disk.set(key, value); } },
  () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`);
  const snapshot: PlaybackSnapshot = { queue: [], index: 0, positionSeconds: 0, durationSeconds: 0, status: 'idle' };
  const contexts: (NativeProgressContext | null)[] = [], retried: SpokenSelection[] = [];
  const listeners = new Set<() => void>();
  const playback = { getSnapshot: () => snapshot, subscribe: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
    pause: async () => { snapshot.status = 'paused'; }, seek: async () => undefined };
  const slots: unknown[] = []; let index = 0;
  const hooks = {
    useState(initial: unknown) {
      const i = index++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], (value: unknown) => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
    },
    useRef(initial: unknown) { const i = index++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const i = index++;
      const previous = slots[i] as { deps: readonly unknown[]; cleanup?: () => void } | undefined;
      if (!runEffects || previous && deps.every((dep, j) => Object.is(dep, previous.deps[j]))) return;
      previous?.cleanup?.();
      slots[i] = { deps, cleanup: effect() };
    },
  };
  const module = { exports: {} as { useSpokenProgress: typeof useSpokenProgress } };
  const imports: Record<string, unknown> = { react: hooks, 'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
    '../playback': { playback }, './native': { getListeningJournal: async () => journalAvailable ? journal : undefined, getPlaybackBook }, './playback-recorder': { ListeningPlaybackRecorder },
    './selection': { resumeSpokenSelection }, './recovery': recovery, './offline-spoken': { OfflineSpokenError }, './position': { boundedPositionMs, MAX_POSITION_SECONDS, resumePositionMs },
    '../offline/queue-journal': { readQueueJournal: async () => undefined, setQueueSpokenContext: (value: NativeProgressContext | null) => { contexts.push(value); return true; } } };
  runInNewContext(compiled, { module, exports: module.exports, require: (name: string) => { assert.ok(name in imports, name); return imports[name]; } });
  const render = () => {
    index = 0;
    const hook = module.exports.useSpokenProgress(snapshot, true, async () => { throw Error('Offline action must not use remote playback'); });
    return { ...hook, presentation: { ...hook.presentation, ...hook.presentation.atPosition?.(snapshot) } };
  };
  return { journal, snapshot, contexts, render, retried, retry: async (selection: SpokenSelection) => { retried.push(selection); }, remote: (value: ProgressPoint) => { point = value; } };
}
test('actual progress hook resumes a fresh offline part and binds its true collection end', async () => {
  const f = fixture(); await f.journal.record(entity, { action: 'seek', partId: part, positionMs: 23000 }); await f.journal.flush(entity);
  const selected = plan(); const prepared = await f.render().prepareOffline(selected, f.retry);
  assert.equal(prepared!.selection.startSeconds, 23);
  f.snapshot.queue = [selected.item]; f.snapshot.positionSeconds = 23;
  await f.render().activate(prepared!);
  const context = f.contexts.at(-1)!;
  assert.equal(context!.entity.id, book); assert.deepEqual(Array.from(context!.partIds), [part]); assert.equal(context!.lastPartId, last);
  assert.equal(f.render().presentation.markComplete, undefined, 'a non-final downloaded part cannot complete the book');
});
test('a downloaded chapter starts at its own offset even when the progress journal is unavailable', async () => {
  const f = fixture(false, undefined, false), selected = plan();
  const chosen = { ...selected.selection!, resume: false, startSeconds: 60 };
  const hook = f.render();
  assert.equal((await hook.prepareOffline(selected, f.retry, chosen))?.selection.startSeconds, 60);
  await assert.rejects(hook.prepareOffline(selected, f.retry, { ...chosen, startSeconds: 125 }), /outside this downloaded part/);
});
test('cold restored single-file book exposes its embedded chapter, author and full duration without a progress binding', async () => {
  const selected = plan();
  const entry = { ...selected.selection!.entry, chapters: [{ title: 'Arrival', startSeconds: 0 }, { title: 'Return', startSeconds: 60 }] };
  const rich = { ...selected.selection!, entry, allParts: [entry], collectionTitle: 'The book', collectionAuthor: 'The author',
    collectionNarrator: 'The narrator', completeBook: true };
  const f = fixture(true, async () => rich);
  f.snapshot.queue = [selected.item]; f.snapshot.positionSeconds = 70;
  f.render(); await new Promise(resolve => setImmediate(resolve));
  const view = f.render().presentation;
  assert.equal(view.book?.collectionAuthor, 'The author');
  assert.equal(view.book?.collectionNarrator, 'The narrator');
  assert.equal(view.book?.completeBook, true);
  assert.equal(view.chapter?.title, 'Return');
  assert.equal(view.chapter?.endSeconds, 120);
  assert.equal(view.atPosition?.({ ...f.snapshot, positionSeconds: 20 }).chapter?.title, 'Arrival');
  f.snapshot.queue = [{ ...selected.item, id: last, mediaKind: 'music' }];
  assert.equal(f.render().presentation.book, undefined);
});
test('actual progress hook keeps legacy unlinked books playable with a visible progress limit', async () => {
  const f = fixture(), selected = plan(false);
  const prepared = await f.render().prepareOffline(selected, f.retry);
  assert.ok(prepared); assert.equal(prepared.journal, undefined);
  f.snapshot.queue = [selected.item]; await f.render().activate(prepared);
  assert.match(f.render().presentation.message!, /listening position is not linked/);
  assert.equal(f.contexts.some(value => value !== null), false);
});
test('offline playback continues locally; trying an alternate in an unavailable part leaves playback intact', async () => {
  const f = fixture();
  await f.journal.record(entity, { action: 'seek', partId: part, positionMs: 23000 });
  f.remote({ revision: 5, epoch: 0, partId: last, positionMs: 5000, completed: false }); await f.journal.flush(entity);
  const selected = plan();
  const prepared = await f.render().prepareOffline(selected, f.retry);
  assert.equal(prepared!.selection.startSeconds, 23);
  f.snapshot.queue = [selected.item]; f.snapshot.positionSeconds = 23; f.snapshot.status = 'playing';
  await f.render().activate(prepared!);
  const history = f.render().presentation.savedPlaces!;
  assert.equal(history.alternatives.length, 1);
  await assert.rejects(history.alternatives[0]!.restore(), /download the other part/);
  assert.equal(f.retried.length, 0);
  assert.equal(f.journal.getSnapshot(entity)!.local.partId, part);
  assert.equal(f.snapshot.status, 'playing');
});
test('a book can resume while the previous song is paused; optional place switching remembers this phone', async () => {
  const f = fixture(true);
  f.snapshot.queue = [{ id: 'song', title: 'Previous song', mediaKind: 'music' }];
  f.snapshot.status = 'paused';
  await f.journal.record(entity, { action: 'seek', partId: part, positionMs: 23000 });
  f.remote({ revision: 2, epoch: 0, partId: part, positionMs: 5000, completed: false });
  await f.journal.flush(entity);
  const selected = plan();
  assert.equal((await f.render().prepare(selected.selection!))?.selection.startSeconds, 23);
  const offline = await f.render().prepareOffline(selected, f.retry);
  f.snapshot.queue = [selected.item]; f.snapshot.positionSeconds = 24;
  await f.render().activate(offline!);
  const places = f.render().presentation.savedPlaces!;
  assert.equal(places.alternatives[0]!.source, 'Server');
  await places.alternatives[0]!.restore();
  assert.equal(f.retried[0]?.startSeconds, 5);
  assert.equal(f.retried[0]?.resume, false);
  assert.equal(f.journal.getSnapshot(entity)?.savedPlaces.some(place => place.source === 'device' && place.point.positionMs === 24000), true);
});
test('actual mark-complete and bookmark callbacks bound decoder EOF to the correct catalog part', async () => {
  const f = fixture(), selected = plan();
  selected.item.durationSeconds = 7245; selected.lastPartId = part;
  selected.selection!.entry.durationSeconds = 7245;
  const prepared = await f.render().prepareOffline(selected, f.retry);
  f.snapshot.queue = [selected.item]; f.snapshot.positionSeconds = 7245.012; f.snapshot.durationSeconds = 7245.012;
  await f.render().activate(prepared!);
  assert.equal(f.journal.getSnapshot(entity)!.local.completed, false);
  const presentation = f.render().presentation;
  assert.equal(presentation.bookmarks!.partId, part);
  assert.equal(presentation.bookmarks!.positionMs, 7245000);
  await presentation.markComplete!();
  assert.equal(f.journal.getSnapshot(entity)!.acknowledged.partId, part);
  assert.equal(f.journal.getSnapshot(entity)!.acknowledged.positionMs, 7245000);
  assert.equal(f.journal.getSnapshot(entity)!.acknowledged.completed, true);
});
test('old pending EOF overshoot can prepare offline resume without rewriting the queued operation', async () => {
  const f = fixture(), selected = plan();
  selected.item.durationSeconds = 7245; selected.selection!.entry.durationSeconds = 7245;
  await f.journal.record(entity, { action: 'advance', partId: part, positionMs: 7245012 });
  const original = f.journal.getSnapshot(entity)!.pending[0]!;
  const prepared = await f.render().prepareOffline(selected, f.retry);
  assert.equal(prepared!.selection.startSeconds, 7245);
  assert.deepEqual(f.journal.getSnapshot(entity)!.pending[0], original);
  assert.equal(original.positionMs, 7245012);
});
test('legacy downloaded RSS resumes and bookmarks beyond its estimate, with completion bounded by decoded duration', async () => {
  const f = fixture(); const rss = { kind: 'rss' as const, id: part };
  const selected = offlineSpokenPlan(parseOfflinePlayback({ downloadId, trackId: part, assetId: part, resourceKind: 'episode', mediaKind: 'podcast',
    title: 'Publisher fixture', durationSeconds: 2069,
    source: { kind: 'offline', uri: `content://com.cadence.mobile.offline/media/${downloadId}`, headers: {} } }, downloadId));
  await f.journal.record(rss, { action: 'advance', partId: part, positionMs: 2080000 }); await f.journal.flush(rss);
  const prepared = await f.render().prepareOffline(selected, f.retry);
  assert.equal(prepared!.selection.startSeconds, 2080);
  f.snapshot.queue = [selected.item]; f.snapshot.positionSeconds = 2080; f.snapshot.durationSeconds = 2088;
  await f.render().activate(prepared!);
  assert.equal(f.journal.getSnapshot(rss)!.local.positionMs, 2080000);
  assert.equal(f.render().presentation.bookmarks!.positionMs, 2080000);
  f.snapshot.positionSeconds = 2088.012;
  const presentation = f.render().presentation;
  assert.equal(presentation.bookmarks!.positionMs, 2088000);
  await presentation.markComplete!();
  assert.equal(f.journal.getSnapshot(rss)!.acknowledged.positionMs, 2088000);
  assert.equal(f.journal.getSnapshot(rss)!.acknowledged.completed, true);
});
