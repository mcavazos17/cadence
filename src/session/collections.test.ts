import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movePlaylistEntry, resolveMusicEntries, type Playlist } from './collections';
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
