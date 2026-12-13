import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaQueueItem } from '../contracts/playback';
import type { DownloadItem } from '../offline/model';
import { downloadedMixTracks, loadGatefold, mixSources, serverMixTracks } from './fold-listening';

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const track = (n: number) => ({id: id(n), title: 'Song ' + n, mediaKind: 'music' as const, available: true});
const source = (n: number): MediaQueueItem => ({...track(n), catalogSource: {trackId: id(n)},
  source: {uri: 'https://test.invalid/track', headers: {}}});

test('gatefold resolves the exact album for a restored track, preserves printed order and unavailable tracks', async () => {
  const item = {...track(2), id: 'restored', artworkTrackId: id(2)};
  const album = await loadGatefold(item, async path => {
    if (path === '/tracks/' + id(2)) return {...track(2), albumId: id(1), album: 'Jacket'};
    if (path === '/albums/' + id(1)) return {id: id(1), title: 'Jacket', artist: 'Group', available: true, trackCount: 2};
    assert.ok(path.startsWith('/albums/' + id(1) + '/tracks?'));
    assert.ok(!path.includes('available=true'));
    const first = !path.includes('cursor=next');
    return { total: 2, nextCursor: first ? 'next' : null,
      items: [{...track(first ? 2 : 3), artist: first ? 'Original' : 'Guest', discNumber: first ? 1 : 2,
        trackNumber: 1, available: first, durationMs: 1500}] };
  }, () => true, (artist, title) => artist === 'Group' && title === 'Jacket' ? 'Release facts' : undefined);
  assert.equal(album.notes, 'Release facts');
  assert.deepEqual(album.credits, ['Original','Guest']);
  assert.deepEqual(album.tracks.map(t => [t.disc,t.number,t.available,t.durationSeconds]), [[1,1,true,1.5],[2,1,false,1.5]]);
});

test('catalog scan detects repeated cursors and stops paging when the screen closes', async () => {
  let calls = 0;
  const page = async () => { calls++; return {items: [], total: 2, nextCursor: 'one'}; };
  await assert.rejects(serverMixTracks(page, () => true), /repeated page/);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(serverMixTracks(page, () => calls === 0), /session changed/);
  assert.equal(calls, 1);
});

test('only completed music is offered offline, source preparation preserves preview order and detects a changed download', async () => {
  const saved: DownloadItem = {id: 'local', trackId: id(2), assetId: id(3), title: 'Local', durationSeconds: 3.5,
    state: 'complete', downloadedBytes: 10, totalBytes: 10};
  const tracks = downloadedMixTracks([saved, {...saved, state: 'waiting'}, {...saved, mediaKind: 'audiobook'}, {...saved, resourceKind: 'episode'}]);
  assert.deepEqual(tracks.map(t => [t.id,t.durationMs,t.downloadId]), [[id(2),3500,'local']]);
  const mixed = await mixSources([...tracks,track(1)], async items => { assert.deepEqual(items.map(t => t.id),[id(1)]); return [source(1)]; },
    async key => { assert.equal(key, 'local'); return source(2); }, () => true);
  assert.deepEqual(mixed.map(t => t.id), [id(2),id(1)]);
  await assert.rejects(mixSources(tracks, async () => [], async () => source(99), () => true), /downloaded song changed/);
});
