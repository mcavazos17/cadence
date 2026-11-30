import test from 'node:test';
import assert from 'node:assert/strict';
import { artistRecordings, artistReleasePage, searchArtistPage } from './provider';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const group = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const artist = { id, name: 'Two Names', detail: '' };
test('artist search preserves separate namesakes and advances by raw result count', async () => {
  const page = await searchArtistPage(async url => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('offset'), '10');
    assert.equal(params.get('query'), 'artist:"Two Names"');
    return { count: 20, offset: 10, artists: [{ id, name: 'Two Names', country: 'GB' }, { id: group, name: 'Two Names', country: 'US' }, {}] };
  }, artist.name, 10);
  assert.equal(page.nextOffset, 13);
  assert.deepEqual(page.items.map(row => row.detail), ['GB', 'US']);
});
test('discography pages keep release identity and type across short pages', async () => {
  const page = await artistReleasePage(async url => {
    assert.equal(new URL(url).searchParams.get('artist'), id);
    return { 'release-group-count': 4, 'release-group-offset': 1, 'release-groups': [
      { id: group, title: 'Single', 'primary-type': 'Single', 'first-release-date': '2019-06-01' }, { title: 'Invalid' }] };
  }, artist, 1);
  assert.equal(page.nextOffset, 3);
  assert.deepEqual(page.items, [{ groupId: group, album: 'Single', type: 'Single', year: '2019', artist: artist.name, song: '' }]);
  await assert.rejects(artistReleasePage(async () => ({ 'release-groups': [], 'release-group-offset': 0 }), artist, 20));
});
test('artist songs use exact artist identity and retain the release to review', async () => {
  const page = await artistRecordings(async url => {
    assert.equal(new URL(url).searchParams.get('query'), 'arid:' + id);
    return { count: 1, recordings: [{ title: 'Title', 'artist-credit': [{ name: 'Two Names' }],
      releases: [{ title: 'EP', status: 'Official', 'release-group': { id: group } }] }] };
  }, id);
  assert.equal(page.items[0]?.groupId, group);
  assert.equal(page.nextOffset, undefined);
  await assert.rejects(artistRecordings(async () => assert.fail('unexpected network'), 'Two Names'));
});
