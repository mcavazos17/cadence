import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CatalogError, CatalogPager, catalogPath, musicCreditDestination, parseCatalogPage } from './catalog';
import { trackItem } from './client';

const one = '11111111-1111-1111-1111-111111111111';
const two = '22222222-2222-2222-2222-222222222222';
const track = (id = one, title = 'Track') => ({ id, title, artist: 'Artist', available: true });
test('an album queue retains its exact sleeve identity when an older server omits albumId from a member row', () => {
  const source = parseCatalogPage({ items: [track()], total: 1 }, { kind:'albumTracks', id:two }).items[0];
  assert.ok(source?.kind === 'track');
  assert.equal(trackItem(source).artworkAlbumId,two);
  const unrelated = parseCatalogPage({ items: [track()], total: 1 }, { kind:'tracks', query:'' }).items[0];
  assert.ok(unrelated?.kind === 'track');
  assert.equal(trackItem(unrelated).artworkAlbumId,undefined);
});
const page = (items: unknown[], nextCursor?: string | null) => ({ items, total: 2, nextCursor });
test('player artist and album links resolve the credited entity on the selected track', () => {
  const value = { ...track(), artistId: two, album: 'Release', albumId: one };
  assert.deepEqual(musicCreditDestination(value, one, 'artist'), { title: 'Artist', scope: { kind: 'artistTracks', id: two } });
  assert.deepEqual(musicCreditDestination(value, one, 'album'), { title: 'Release', scope: { kind: 'albumTracks', id: one } });
  assert.throws(() => musicCreditDestination(value, two, 'artist'), CatalogError);
  assert.throws(() => musicCreditDestination({ ...value, artistId: undefined }, one, 'artist'), CatalogError);
});
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test('search encodes literal query and keeps it unchanged with opaque cursors', () => {
  const query = 'A&B / 100% + café?';
  const first = new URL(catalogPath({ kind: 'tracks', query: ` ${query} ` }), 'https://example.test');
  assert.equal(first.searchParams.get('q'), query);
  assert.equal(first.searchParams.get('cursor'), '');
  const next = new URL(catalogPath({ kind: 'tracks', query }, 'opaque+/=&cursor'), first.origin);
  assert.equal(next.searchParams.get('q'), query);
  assert.equal(next.searchParams.get('cursor'), 'opaque+/=&cursor');
  assert.equal(next.searchParams.get('available'), 'true');
  assert.throws(() => catalogPath({ kind: 'tracks', query: 'x'.repeat(161) }), CatalogError);
  assert.throws(() => catalogPath({ kind: 'albumTracks', id: '../../owner' }), CatalogError);
});

test('a new search resets cursor and ignores a previous page arriving late', async () => {
  const late = deferred<unknown>(), calls: string[] = [];
  const pager = new CatalogPager(async path => {
    calls.push(path); const q = new URL(path, 'https://example.test').searchParams;
    if (q.get('q') === 'old' && q.get('cursor')) return late.promise;
    return q.get('q') === 'old' ? page([track()], 'old-page-2') : page([track(two, 'New')]);
  });
  await pager.select({ kind: 'tracks', query: 'old' });
  const more = pager.loadMore();
  await pager.select({ kind: 'tracks', query: 'new' });
  late.resolve(page([track(one, 'Stale')], 'old-page-3')); await more;
  assert.deepEqual(pager.getSnapshot().items.map(item => item.id), [two]);
  assert.equal(pager.getSnapshot().nextCursor, undefined);
  assert.equal(new URL(calls.at(-1)!, 'https://example.test').searchParams.get('cursor'), '');
});

test('stale failure cannot replace the new results or produce an error banner', async () => {
  const stale = deferred<unknown>();
  const pager = new CatalogPager(path => path.includes('q=old') ? stale.promise : Promise.resolve(page([track(two)])));
  const previous = pager.select({ kind: 'tracks', query: 'old' });
  await pager.select({ kind: 'tracks', query: 'current' });
  stale.reject(new Error('Untrusted arbitrary URL or diagnostic')); await previous;
  assert.equal(pager.getSnapshot().error, undefined);
  assert.deepEqual(pager.getSnapshot().items.map(item => item.id), [two]);
});

test('page failure preserves current rows and cursor for retry, and duplicate requests are suppressed', async () => {
  const pending = deferred<unknown>(); let requests = 0;
  const pager = new CatalogPager(async () => ++requests === 1 ? page([track()], 'next') : pending.promise);
  await pager.refresh(); const loading = pager.loadMore(); await pager.loadMore();
  assert.equal(requests, 2); pending.reject(new Error('secret transport details'));
  await assert.rejects(loading);
  assert.equal(pager.getSnapshot().nextCursor, 'next');
  assert.equal(pager.getSnapshot().items.length, 1);
  assert.equal(pager.getSnapshot().error, 'Your library could not be loaded. Try again.');
});

test('logout clear prevents a pending response from restoring account content', async () => {
  const pending = deferred<unknown>(), pager = new CatalogPager(() => pending.promise);
  const load = pager.refresh(); pager.clear(); pending.resolve(page([track()])); await load;
  assert.equal(pager.getSnapshot().items.length, 0);
  assert.equal(pager.getSnapshot().loading, false);
});

test('returning to an album keeps its loaded rows and cursor through a slow revalidation', async () => {
  let now = 1, reads = 0;
  const pending = deferred<unknown>();
  const pager = new CatalogPager(async path => {
    reads++;
    if (path.includes(two + '/tracks')) return page([]);
    if (path.includes('cursor=next')) return page([track(two, now === 1 ? 'Old second' : 'New second')], 'third');
    if (now > 30_000) return pending.promise;
    return page([track()], 'next');
  }, () => now);
  const album = {kind: 'albumTracks' as const, id: one};
  const other = {kind: 'albumTracks' as const, id: two};
  await pager.select(album); await pager.loadMore(); await pager.select(other); await pager.select(album);
  assert.equal(reads, 3);
  assert.deepEqual(pager.getSnapshot().items.map(item => item.id), [one,two]);
  assert.equal(pager.getSnapshot().nextCursor, 'third');
  now = 30_002;
  const refreshing = pager.select(album);
  const titles = () => pager.getSnapshot().items.map(item => item.kind === 'track' ? item.title : undefined);
  assert.equal(titles()[1], 'Old second');
  assert.equal(pager.getSnapshot().loading, true);
  pending.resolve(page([track(one, 'New first')], 'next')); await refreshing;
  assert.deepEqual(titles(), ['New first', 'New second']);
  assert.equal(reads, 5);
  pager.clear(); await pager.select(other);
  assert.equal(reads, 6);
});

test('artist and album navigation keeps typed metadata, filters and nullable terminal cursors', () => {
  const albums = parseCatalogPage(page([{ id: one, title: 'Album', artist: null, artistId: null, trackCount: 3, available: true }], null), { kind: 'albums' });
  assert.equal(albums.items[0]?.kind, 'album'); assert.equal(albums.nextCursor, undefined);
  const artists = parseCatalogPage(page([{ id: two, name: 'Artist', albumCount: 2, trackCount: 3, available: true }]), { kind: 'artists' });
  assert.equal(artists.items[0]?.kind, 'artist');
  const path = new URL(catalogPath({ kind: 'albums', artistId: two }), 'https://example.test');
  assert.equal(path.searchParams.get('artistId'), two);
  assert.equal(new URL(catalogPath({ kind: 'albumTracks', id: one }), path.origin).pathname, `/albums/${one}/tracks`);
  assert.throws(() => parseCatalogPage(page([{ id: one, name: {}, albumCount: 2, trackCount: 3, available: true }]), { kind: 'artists' }), CatalogError);
});

test('repeated cursor and malformed or duplicate metadata stop pagination', async () => {
  const pager = new CatalogPager(async () => page([track()], 'unchanged'));
  await pager.refresh(); await assert.rejects(pager.loadMore(), CatalogError);
  assert.equal(pager.getSnapshot().items.length, 1);
  assert.throws(() => parseCatalogPage(page([track(), track()]), { kind: 'tracks', query: '' }), CatalogError);
  assert.throws(() => parseCatalogPage(page([{ ...track(), durationMs: -1 }]), { kind: 'tracks', query: '' }), CatalogError);
});

test('refreshing a shelf beyond the navigation cache keeps loaded rows and cursor during a failed request', async () => {
  const pending = deferred<unknown>();
  let received = 0;
  const pager = new CatalogPager(async () => {
    if (received === 13) return pending.promise;
    const start = received++ * 100;
    const tracks = Array.from({length:100}, (_, i) => track('00000000-0000-4000-8000-' + String(start+i+1).padStart(12,'0')));
    return {items:tracks,total:1700,nextCursor:String(received)};
  });
  await pager.select({kind:'tracks',query:''});
  for (let page = 1; page < 13; page++) await pager.loadMore();
  const shelf = pager.getSnapshot();
  assert.equal(shelf.items.length, 1300);
  pager.invalidate(true);
  const refresh = pager.refresh();
  assert.equal(pager.getSnapshot().items, shelf.items);
  pending.reject(Error('Disconnected')); await assert.rejects(refresh);
  assert.equal(pager.getSnapshot().items, shelf.items);
  assert.equal(pager.getSnapshot().nextCursor, shelf.nextCursor);
});
