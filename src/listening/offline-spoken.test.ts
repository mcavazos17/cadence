import test from 'node:test';
import assert from 'node:assert/strict';
import { offlineSpokenPlan, parseOfflinePlayback } from './offline-spoken';
import { bookDocument } from './book-details';
import { bookTimeline } from './book-timeline';
import { parseSpoken } from '../session/spoken';
import { OfflineRequestGate, parseOfflineRequest } from './offline-request';
import type { NativeProgressCheckpoint } from './native-checkpoint';
const track = '11111111-1111-1111-1111-111111111111', part = '22222222-2222-2222-2222-222222222222';
const book = '33333333-3333-3333-3333-333333333333', last = '44444444-4444-4444-4444-444444444444';
const downloadId = 'a'.repeat(64);
const raw = () => ({ id: track, downloadId, trackId: track, assetId: part, resourceKind: 'track', mediaKind: 'audiobook',
  title: 'Part one', albumTitle: 'Saved book', durationSeconds: 300,
  source: { kind: 'offline', uri: `content://com.cadence.mobile.offline/media/${downloadId}`, headers: {} } });
test('spoken download preserves exact asset identity and true last-part provenance', () => {
  const entry = parseOfflinePlayback({ ...raw(), spoken: { entity: { kind: 'books', id: book }, lastPartId: last } }, downloadId);
  const plan = offlineSpokenPlan(entry);
  assert.equal(plan.item.id, part);
  assert.equal(plan.selection!.entity!.id, book);
  assert.equal(plan.selection!.entry.id, part);
  assert.equal(plan.lastPartId, last);
  assert.equal(plan.item.source.kind, 'offline');
});
test('cached book detail restores 67 embedded chapters, real credits and timeline to the exact downloaded M4B', () => {
  const starts = Array.from({ length: 67 }, (_, i) => ({ title: `Chapter ${i + 1}`, startMs: i * 4000 }));
  const document = bookDocument(book, { id: book, kind: 'books', title: 'Book', author: 'Author', narrator: 'Narrator', secret: 'private',
    parts: [{ assetId: part, trackId: track, title: 'M4B file', durationMs: 300000, chapters: starts, uri: 'private path' }] });
  assert.doesNotMatch(document, /private/);
  const page = parseSpoken(JSON.parse(document), { kind: 'book', id: book });
  const entry = parseOfflinePlayback({ ...raw(), spoken: { entity: { kind: 'books', id: book }, lastPartId: part } }, downloadId);
  const plan = offlineSpokenPlan(entry, undefined, page);
  assert.equal(plan.item.artist, 'Author'); assert.equal(plan.item.albumTitle, 'Book');
  assert.equal(plan.selection!.collectionNarrator, 'Narrator');
  const timeline = bookTimeline(plan.selection);
  assert.equal(timeline.chapters.length, 67);
  assert.equal(timeline.duration, 300);
  assert.equal(timeline.chapters[21]!.start, 84);
  assert.equal(plan.item.bookTiming?.totalChapters, 67);
  const replacement = offlineSpokenPlan(entry, undefined, { ...page, items: [{ ...page.items[0]!, id: last }] });
  assert.equal(replacement.item.bookTiming, undefined);
  const multipart = parseOfflinePlayback({ ...raw(), spoken: { entity: { kind: 'books', id: book }, lastPartId: last } }, downloadId);
  const partial = offlineSpokenPlan(multipart, undefined, { ...page, items: [page.items[0]!, { ...page.items[0]!, id: last }] });
  assert.equal(partial.selection?.parts?.length, 1);
  assert.equal(bookTimeline(partial.selection).duration, 600);
  assert.equal(bookTimeline(partial.selection).chapters.at(-1)?.available, false);
});
test('legacy podcasts infer only their exact imported or RSS identity', () => {
  const imported = offlineSpokenPlan(parseOfflinePlayback({ ...raw(), mediaKind: 'podcast' }, downloadId));
  assert.deepEqual(imported.provenance, { entity: { kind: 'episodes', id: part }, lastPartId: part });
  const rss = offlineSpokenPlan(parseOfflinePlayback({ ...raw(), resourceKind: 'episode', mediaKind: 'podcast', assetId: track }, downloadId));
  assert.deepEqual(rss.provenance, { entity: { kind: 'rss', id: track }, lastPartId: track });
  assert.equal(rss.item.durationKind, 'estimate', 'old downloads derive semantics from exact resource identity, not an optional new field');
  assert.equal(imported.item.durationKind, 'exact');
});
test('legacy books retain audio and disclose progress limits unless a scoped checkpoint proves membership', () => {
  const entry = parseOfflinePlayback(raw(), downloadId);
  const unbound = offlineSpokenPlan(entry);
  assert.equal(unbound.selection, undefined);
  assert.match(unbound.notice!, /can play offline/);
  assert.equal(unbound.item.source.uri, raw().source.uri);
  const checkpoint: NativeProgressCheckpoint = { bindingId: track, playbackSessionId: book, entity: { kind: 'books', id: book },
    baseRevision: 4, epoch: 0, partIds: [part], lastPartId: last, sequence: 4, partId: part, positionMs: 23000, action: 'seek' };
  assert.equal(offlineSpokenPlan(entry, checkpoint).selection!.entity!.id, book);
  assert.equal(offlineSpokenPlan(entry, { ...checkpoint, partIds: [last], partId: last }).selection, undefined);
});
test('route metadata and private credentials cannot enter offline playback metadata', () => {
  assert.throws(() => parseOfflinePlayback({ ...raw(), downloadId: 'b'.repeat(64) }, downloadId));
  assert.throws(() => parseOfflinePlayback({ ...raw(), source: { ...raw().source, headers: { Authorization: 'secret' } } }, downloadId));
  assert.throws(() => parseOfflinePlayback({ ...raw(), source: { ...raw().source, uri: 'https://fixture.invalid/audio' } }, downloadId));
  assert.throws(() => parseOfflinePlayback({ ...raw(), mediaKind: 'podcast', spoken: { entity: { kind: 'episodes', id: book }, lastPartId: part } }, downloadId));
  const value = parseOfflinePlayback({ ...raw(), bearer: 'secret', extraEntity: book }, downloadId);
  assert.equal(JSON.stringify(value).includes('secret'), false);
});
test('opaque route request waits for initialization, consumes once, and cancels across account generation', () => {
  const gate = new OfflineRequestGate(), request = parseOfflineRequest(downloadId, track)!;
  assert.equal(parseOfflineRequest([downloadId], track), undefined);
  assert.equal(parseOfflineRequest(downloadId, 'not-an-id'), undefined);
  assert.equal(gate.accept(request, 1), true);
  assert.equal(gate.take(1, false), undefined);
  assert.deepEqual(gate.take(1, true), request);
  assert.equal(gate.take(1, true), undefined);
  assert.equal(gate.accept(request, 1), false);
  assert.equal(gate.accept({ ...request, requestId: part }, 1), true);
  assert.equal(gate.take(2, true), undefined);
});
