import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movePlaylistEntry, PlaylistDetails, resolveMusicEntries, type Playlist } from './collections';
import { musicQueueWindow } from '../playback/music-continuation';
const playlist: Playlist = { id: 'playlist', name: 'List', revision: 7, entries: [{ id: 'a', trackId: 'song' }, { id: 'b', trackId: 'song' }, { id: 'c', trackId: 'other' }] };
test('playlist reorder anchors use entry IDs and current revision, retaining repeated songs', () => {
  assert.deepEqual(movePlaylistEntry(playlist, 'b', -1), { action: 'move', baseRevision: 7, entryId: 'b' });
  assert.deepEqual(movePlaylistEntry(playlist, 'b', 1), { action: 'move', baseRevision: 7, entryId: 'b', after: 'c' });
  assert.deepEqual(movePlaylistEntry(playlist, 'c', -1), { action: 'move', baseRevision: 7, entryId: 'c', after: 'a' });
  assert.equal(movePlaylistEntry(playlist, 'a', -1), undefined); assert.equal(movePlaylistEntry(playlist, 'c', 1), undefined);
});
test('metadata resolution preserves list order and duplicate entries while retaining an unavailable row', async () => {
  const calls: string[] = [];
  const result = await resolveMusicEntries(playlist.entries.map(entry => ({ key: entry.id, trackId: entry.trackId })), async id => {
    calls.push(id); if (id === 'other') throw new Error('unavailable'); return { id, title: 'Song', available: true };
  });
  assert.deepEqual(calls.sort(), ['other', 'song']); assert.deepEqual(result.map(row => row.key), ['a', 'b', 'c']);
  assert.equal(result[0]?.track?.title, 'Song'); assert.equal(result[1]?.track?.title, 'Song'); assert.equal(result[2]?.track, undefined);
});

test('a 2,000-song playlist reads only visible misses and a warm reorder performs no lookups', async () => {
  const entries = Array.from({length: 2000}, (_, i) => ({id: 'entry-' + i, trackId: String(i)}));
  entries[11]!.trackId = entries[3]!.trackId;
  const batches: string[][] = [], reads: string[] = [];
  const song = (id: string) => ({id, title: 'Title ' + id, available: true});
  const details = new PlaylistDetails({
    cachedTracks: async ids => {
      batches.push([...ids]);
      return ids.filter(id => id !== '8' && id !== '5').map(song);
    },
    track: async id => { reads.push(id); if (id === '8') throw Error('missing'); return song(id); },
  });
  const visible = entries.slice(0, 12);
  await details.fill(visible, () => true);
  assert.equal(batches.length, 1); assert.equal(batches[0]!.length, 11);
  assert.deepEqual(reads.sort(), ['5','8']);
  const reordered = [visible[11]!, ...visible.slice(0, 11)];
  await details.fill(reordered, () => true);
  assert.equal(batches.length, 1); assert.equal(reads.length, 2);
  assert.deepEqual(details.rows(reordered).map(row => row.key), reordered.map(entry => entry.id));
  assert.equal(details.rows(reordered)[0]?.track?.id, '3');
  assert.equal(details.rows(reordered)[9]?.track, undefined);
});

test('playback keeps its duplicate selection and fills the queue through unavailable songs', async () => {
  const entries = Array.from({length: 220}, (_, i) => ({id: 'entry-' + i, trackId: String(i)}));
  entries[111]!.trackId = '110';
  const song = (id: string) => ({id, title: id, available: Number(id) % 3 !== 0});
  const details = new PlaylistDetails({track: async id => song(id)});
  const expected = entries.map(entry => song(entry.trackId)).map(item => item.available ? item : undefined);
  for (const selected of [1, 110, 111, 218]) {
    assert.deepEqual(await details.queue({...playlist, entries}, selected, () => true), musicQueueWindow(expected, selected));
  }
  await assert.rejects(details.queue({...playlist, entries}, 3, () => true), /unavailable/);
});

test('leaving during the local lookup prevents detail reads for the old playlist', async () => {
  let current = true, reads = 0;
  const details = new PlaylistDetails({
    cachedTracks: async () => { current = false; return []; },
    track: async id => { reads++; return {id, title: id, available: true}; },
  });
  await details.fill(playlist.entries, () => current);
  assert.equal(reads, 0);
});

test('batch detail fills only local misses, caps batches and retains omitted playlist entries', async () => {
  const entries = Array.from({length: 205}, (_, i) => ({id: 'entry-' + i, trackId: String(i)}));
  const calls: number[] = [];
  const song = (id: string) => ({id, title: id, available: true});
  const details = new PlaylistDetails({
    cachedTracks: async ids => ids.filter(id => Number(id) < 3).map(song),
    resolveTracks: async ids => { calls.push(ids.length); return ids.filter(id => id !== '4').map(song); },
    track: async () => { throw Error('unexpected individual request'); },
  });
  await details.fill(entries, () => true); await details.fill(entries, () => true);
  assert.deepEqual(calls, [100, 100, 2]);
  assert.equal(details.rows(entries)[4]?.track, undefined);
  assert.equal(details.rows(entries)[204]?.track?.id, '204');
});
