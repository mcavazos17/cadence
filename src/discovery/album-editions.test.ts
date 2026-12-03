import test from 'node:test';
import assert from 'node:assert/strict';
import { findAlbumEditions, editionTracks, type AlbumEdition } from './album-editions';

const album = {wrapperType: 'collection', collectionType: 'Album', collectionId: 11, collectionName: 'Fixture - EP',
  artistName: 'Fixture', trackCount: 3, releaseDate: '2016-12-03T08:00:00Z'};
const version = {...album, collectionId: 12, collectionName: 'Fixture (Deluxe Edition)', collectionExplicitness: 'explicit'};
const reply = (results: unknown[]) => new Response(JSON.stringify({results}), {status: 200});
test('album lookup matches artist and title, preserves distinct editions and sends no account identity', async () => {
  const editions = await findAlbumEditions(async (raw, init) => {
    const url = new URL(raw);
    assert.equal(url.origin + url.pathname, 'https://itunes.apple.com/search');
    assert.equal(url.searchParams.get('term'), 'Fixture');
    assert.equal(init.credentials, 'omit');
    assert.equal(new Headers(init.headers).has('authorization'), false);
    return reply([version, album, {...album, artistName: 'Other'}, {...album, collectionId: 33, collectionName: 'Fixture Tribute'}, version]);
  }, 'Fixture', 'Fixture');
  assert.deepEqual(editions.map(e => [e.id, e.title, e.date, e.rating]), [[11, 'Fixture - EP', '2016-12-03', undefined],
    [12, 'Fixture (Deluxe Edition)', '2016-12-03', 'Explicit']]);
  const exact = await findAlbumEditions(async () => reply([album, version]), 'Fixture', 'Fixture (Deluxe Edition)');
  assert.equal(exact.length, 1);
  assert.equal(exact[0]?.id, 12);
});
const edition: AlbumEdition = {id: 11, title: album.collectionName, artist: album.artistName, trackCount: 3};
const song = (discNumber: number, trackNumber: number, trackName: string) => ({
  wrapperType: 'track', kind: 'song', collectionId: 11, discNumber, trackNumber, trackName,
});
test('an edition returns the complete disc and track order, including repeated titles', async () => {
  const ordered = await editionTracks(async (raw, init) => {
    assert.equal(new URL(raw).searchParams.get('id'), '11');
    assert.equal(init.method, 'GET');
    return reply([album, song(2, 1, 'Echo'), song(1, 1, 'Intro'), song(1, 2, 'Echo'), {...song(8, 8, 'Unrelated'), collectionId: 25}]);
  }, edition);
  assert.deepEqual(ordered, ['Intro','Echo','Echo']);
});
test('missing audio tracks, changed album identity and duplicate positions disable catalogue confirmation', async () => {
  const songs = [song(1, 1, 'First'), song(1, 2, 'Second'), song(1, 3, 'Third')];
  for (const rows of [[album, ...songs.slice(0, 2)], [{...album, artistName: 'Changed artist'}, ...songs],
    [{...album, collectionName: 'Different edition'}, ...songs], [album, songs[0], songs[0], songs[2]], [album, songs[0], songs[1], song(1, 5, 'Gap')], [album, songs[0], songs[1], song(1, 3, 'x'.repeat(301))]]) {
    await assert.rejects(editionTracks(async () => reply(rows), edition));
  }
});
