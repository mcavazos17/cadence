import test from 'node:test';
import assert from 'node:assert/strict';
import { AudiobookRequestsClient } from './client';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const stamp = '2026-11-22T12:30:00Z';
const edition = {
  provider: 'audiobooks',
  kind: 'audiobook',
  title: 'The crossing, unabridged',
  artist: '',
  candidateId: id(1),
  sizeBytes: 123,
  seeders: 0,
  publishedUtc: stamp,
};
const queued = { ...edition, id: id(2), status: 'queued', updatedUtc: stamp };

test('books use opt-in options, distinct paged history and an encoded edition search', async () => {
  const calls: string[] = [];
  const api = new AudiobookRequestsClient(async (path) => {
    calls.push(path);
    if (path.includes('/options'))
      return { allowed: true, pollAfterSeconds: 30, providers: [{ id: 'audiobooks', kinds: ['audiobook'] }] };
    if (path.includes('/search')) return { items: [edition], expiresUtc: stamp, nextOffset: 40 };
    return { items: [queued], nextCursor: id(3) };
  });
  assert.deepEqual(await api.options(), { configured: true, allowed: true, pollAfterSeconds: 30 });
  const page = await api.search(' Name & 2nd ', 20);
  assert.deepEqual(page.items[0], {
    title: edition.title,
    candidateId: id(1),
    sizeBytes: 123,
    seeders: 0,
    publishedUtc: stamp,
  });
  assert.equal(page.nextOffset, 40);
  assert.equal((await api.list(id(4))).nextCursor, id(3));
  assert.deepEqual(calls, [
    '/music-requests/options?kind=audiobook',
    '/music-requests/search?provider=audiobooks&kind=audiobook&q=Name+%26+2nd&offset=20',
    '/music-requests?kind=audiobook&take=50&after=' + id(4),
  ]);
});

test('legacy server without books is distinguishable from missing device approval', async () => {
  for (const allowed of [true, false]) {
    const api = new AudiobookRequestsClient(async () => ({
      allowed,
      providers: [{ id: 'lidarr', kinds: ['album'] }],
      pollAfterSeconds: 15,
    }));
    assert.deepEqual(await api.options(), { allowed, configured: false, pollAfterSeconds: 15 });
  }
});

test('create sends opaque IDs only and resolves the spoken book for available audio', async () => {
  const bodies: unknown[] = [];
  const api = new AudiobookRequestsClient(async (path, init) => {
    assert.equal(path, '/music-requests');
    assert.equal(init?.method, 'POST');
    bodies.push(JSON.parse(String(init.body)));
    return {
      ...queued,
      artist: 'An Author',
      status: 'available',
      playable: { bookId: id(5), tracks: [{ trackId: id(6), assetId: id(7) }] },
    };
  });
  const result = await api.create(id(8), id(1));
  assert.equal(result.bookId, id(5));
  assert.equal(result.author, 'An Author');
  assert.deepEqual(bodies, [{ operationId: id(8), candidateId: id(1) }]);
});

test('legacy music or malformed fulfillment never opens as a book', async () => {
  for (const invalid of [
    { ...queued, kind: 'album', provider: 'lidarr' },
    { ...queued, status: 'available', playable: { tracks: [] } },
    { ...queued, status: 'available', playable: { bookId: id(3), tracks: [{ trackId: '', assetId: id(2) }] } },
  ]) {
    await assert.rejects(new AudiobookRequestsClient(async () => ({ items: [invalid] })).list());
  }
  const api = new AudiobookRequestsClient(async () => {
    throw Error('transport should never run');
  });
  await assert.rejects(api.search('a'), /invalid_audiobook_response/);
  await assert.rejects(api.create('private-url', id(1)), /invalid_audiobook_response/);
});
