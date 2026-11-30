import test from 'node:test';
import assert from 'node:assert/strict';
import { directoryCoverUrl, searchDirectory } from './public-podcasts';

const show = { kind: 'podcast', collectionName: 'Signal & Sound', artistName: 'Studio', feedUrl: 'https://studio.example/feed.xml',
  collectionViewUrl: 'https://podcasts.apple.com/us/podcast/signal/id123' };
const json = (payload: unknown) => new Response(JSON.stringify(payload));

test('directory thumbnails use only identified shows and fixed Apple artwork hosts', async () => {
  const url = 'https://is1-ssl.mzstatic.com/image/thumb/Podcasts/abc/100x100bb.jpg';
  const [result] = await searchDirectory(async () => json({ results: [{ ...show, collectionId: 123, artworkUrl100: url }] }), 'Signal');
  assert.deepEqual(result?.artwork, { url, id: 123 });
  for (const bad of [url + '?subscriber=private', url.replace('.com/', '.com.other.example/'), url.replace('https:', 'http:')]) {
    assert.equal(directoryCoverUrl(bad), undefined);
  }
});

test('search sends only a bounded public query and deduplicates usable shows by feed URL', async () => {
  const list = await searchDirectory(async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://itunes.apple.com/search');
    assert.equal(url.searchParams.get('term'), 'Signal & Sound');
    assert.equal(url.searchParams.get('entity'), 'podcast');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(init.headers, { Accept: 'application/json' });
    return json({ results: [show, show, { ...show, feedUrl: 'http://insecure.example' },
      { ...show, kind: 'podcast-episode', feedUrl: 'https://studio.example/episode' }] });
  }, 'Signal & Sound');
  assert.deepEqual(list, [{ title: show.collectionName, publisher: show.artistName, feedUrl: show.feedUrl, appleUrl: show.collectionViewUrl }]);
});

test('personal feed URLs stay out of directory search and result links cannot point off Apple', async () => {
  await assert.rejects(searchDirectory(async () => { assert.fail('Must not transmit a private feed address'); }, 'https://studio.example/feed?key=private'), /Add RSS/);
  const [result] = await searchDirectory(async () => json({ results: [{ ...show, collectionViewUrl: 'https://elsewhere.example/' }] }), 'Signal');
  assert.equal(result?.appleUrl, undefined);
});

test('cancellation reaches transport, malformed and oversized directory responses fail', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(searchDirectory(async (_, init) => { assert.ok(init.signal?.aborted); throw new Error('aborted'); }, 'Signal', controller.signal), /aborted/);
  await assert.rejects(searchDirectory(async () => json({}), 'Signal'), /unreadable/);
  await assert.rejects(searchDirectory(async () => new Response(' '.repeat(400 * 1024)), 'Signal'), /too large/);
});
