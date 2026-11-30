import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CarArtwork, itemCovers, type CarCover } from './artwork';

const id = '20000000-0000-4000-8000-000000000001';
const album = '20000000-0000-4000-8000-000000000002';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
test('the car issues stable scoped descriptors without fetching or exposing album and track IDs', async () => {
  let scope: string | undefined = 'account A';
  const requests: CarCover[] = [];
  const artwork = new CarArtwork(() => scope, hash, async (_, cover) => {
    requests.push(cover); return cover.kind === 'albums' ? 'file:///current/album.cover' : undefined;
  });
  const refs = itemCovers({id,mediaKind:'music',title:'Song',artworkAlbumId:album});
  const first = artwork.key(refs)!;
  assert.equal(artwork.key(refs),first);
  assert.match(first,/^[0-9a-f]{64}$/);
  assert.deepEqual(requests,[]);
  assert.equal(await artwork.file(first),'file:///current/album.cover');
  assert.deepEqual(requests,[{kind:'tracks',id},{kind:'albums',id:album}]);
  scope = 'account B';
  assert.equal(await artwork.file(first),undefined);
  assert.notEqual(artwork.key(refs),first);
  assert.equal(await artwork.file('file:///current/album.cover'),undefined);
  assert.equal(artwork.key([{kind:'tracks',id:'https://other.invalid/cover'}]),undefined);
  scope = undefined;
  assert.equal(artwork.key(refs),undefined);
});

test('late artwork from a previous device account cannot be returned to the car', async () => {
  let scope = 'A', finish!: (uri: string) => void;
  const artwork = new CarArtwork(() => scope,hash,() => new Promise(resolve => { finish = resolve; }));
  const key = artwork.key([{kind:'books',id}])!;
  const pending = artwork.file(key);
  scope = 'B'; finish('file:///old/device/cover');
  assert.equal(await pending,undefined);
  assert.equal(await artwork.file(key),undefined);
});
