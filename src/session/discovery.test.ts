import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveryRediscovery } from './discovery-wire';
import { SessionClient, SessionError, type SavedSession } from './client';
import { discoveryAcquisition, discoveryMood, discoveryPage, discoveryPlaylist, discoverySlot, discoveryWeek, savedTracksId, type MixMood } from './discovery-wire';
import { DiscoveryBrowser, discoveryQueue, likedSongLink, type DiscoveryApi, type DiscoveryView } from '../ui/discovery-browser';

const id = (i: number) => '00000000-0000-4000-8000-' + i.toString().padStart(12, '0');
const playlist = { id: 'a'.repeat(64), name: 'A playlist', description: 'From the export', trackCount: 3 };
const track = { key: 'fixture', title: 'Signal', artist: 'Artist', album: 'Album', status: 'matched' as const, trackId: id(6), assetId: id(7) };
const missing = { key: 'absent', title: 'Other', artist: 'Artist', status: 'missing' as const };
const counts = { playlists: 1, matched: 1, missing: 1, ambiguous: 0, savedTracks: 0, savedAlbums: 1, followedArtists: 2, history: 3 };
const week = { weekOf: '2026-11-16', timeZone: 'America/New_York', items: [{ ...track, reason: 'A favorite artist' }] };
const api: DiscoveryApi = {
  discoveryPlaylists: async () => ({ items: [playlist] }), discoveryPlaylistTracks: async () => ({ items: [track, missing, track] }),
  discoveryMissing: async () => ({ items: [missing] }), discoveryWeek: async () => week, discoverySummary: async () => counts,
  discoveryMood: async mood => ({ mood, items: week.items }),
  discoverySuggestions: async () => ({ ...week, status: 'no_seeds', items: [] }),
  discoveryAcquisition: async () => ({ enabled: true, allowAlbums: false, queued: 1, submitted: 0, review: 0 }),
};
test('rediscovery decodes exact playable assets and history dates; rejects duplicate or invalid recordings',()=>{
  const pick={...week.items[0],historyPlays:38,historyMinutes:93.7,lastPlayedAt:'2019-04-06T18:02:21Z'};
  const mix={coverageEnd:'2026-11-01T00:00:00.0000000Z',cutoffDate:'2024-11-01',eligible:10,items:[pick]};
  assert.equal(discoveryRediscovery(mix).items[0]!.assetId,track.assetId);
  for(const items of [[pick,pick],[{...pick,assetId:null}],[{...pick,lastPlayedAt:'unknown'}],[{...pick,historyMinutes:-1}]]){
    assert.throws(()=>discoveryRediscovery({...mix,items}));
  }
  assert.deepEqual(discoveryRediscovery({coverageEnd:null,cutoffDate:null,eligible:0,items:[]}).items,[]);
});
test('playlist and next-page parsing rejects invalid IDs, cyclic cursors and playable unresolved recordings', () => {
  assert.equal(discoveryPlaylist(playlist).id, playlist.id);
  assert.throws(() => discoveryPlaylist({ ...playlist, id: '../capabilities' }));
  assert.deepEqual(discoveryPage({ items: [track, track], nextOffset: 52 }, 50, discoverySlot).items, [track, track]);
  assert.throws(() => discoveryPage({ items: [track], nextOffset: 50 }, 50, discoverySlot));
  assert.throws(() => discoverySlot({ ...track, status: 'ambiguous' }));
  assert.throws(() => discoverySlot({ ...track, assetId: null }));
  assert.throws(() => discoveryWeek({ ...week, items: [{ ...track, reason: 'because', trackId: 'external' }] }));
});
test('weekly and playlist playback preserve edition, order and repeated tracks, skipping unresolved rows', async () => {
  const list = new DiscoveryBrowser({ kind: 'playlist', playlist }, api);
  await list.load();
  const first = discoveryQueue(list.getSnapshot().rows, 0);
  assert.deepEqual(first.items.map(t => t.assetId), [id(7), id(7)]);
  assert.equal(first.index, 0);
  assert.deepEqual(discoveryQueue(list.getSnapshot().rows, 2), { items: first.items, index: 1 });
  const weekly = new DiscoveryBrowser({ kind: 'weekly' }, api);
  await weekly.load();
  assert.equal(weekly.getSnapshot().week, week.weekOf);
  assert.equal(discoveryQueue(weekly.getSnapshot().rows, 0).items[0]!.title, 'Signal');
});
const likedView: DiscoveryView = { kind: 'playlist', playlist: { ...playlist, id: savedTracksId, kind: 'savedTracks', trackCount: 1262 } };
test('server-filtered likes follow sparse source offsets with one read per action', async () => {
  const calls: number[] = [];
  const browser = new DiscoveryBrowser(likedView, { ...api, capabilities: ['spotify-playable-pages'],
    discoveryPlaylistTracks: async (_, offset = 0, take = 50, playable) => {
      assert.equal(playable, true);
      calls.push(offset);
      return discoveryPage({ items: [{ ...track, key: 's' + offset }], nextOffset: offset === 0 ? 1179 : null },
        offset, discoverySlot, take, true);
    } });
  await browser.selectPlayableOnly(true);
  assert.deepEqual(calls, [0]);
  await browser.load(true);
  assert.deepEqual(calls, [0, 1179]);
  assert.equal(browser.getSnapshot().rows.length, 2);
});
test('playable likes scans across the entire collection on demand and reuses both views until refresh', async () => {
  const wanted = [10, 98, 289, 511, 732, 999, 1261];
  const likes = Array.from({ length: 1262 }, (_, n) => wanted.includes(n)
    ? { ...track, key: 's' + n, trackId: id(n + 100), assetId: id(n + 500) }
    : { ...missing, key: 's' + n });
  const offsets: number[] = [];
  const browser = new DiscoveryBrowser(likedView, { ...api, discoveryPlaylistTracks: async (_, offset = 0, take = 50) => {
    offsets.push(offset);
    assert.ok(take <= 100, 'v20 mobile endpoint rejects larger pages');
    return discoveryPage({ items: likes.slice(offset, offset + take), nextOffset: offset + take < likes.length ? offset + take : null },
      offset, discoverySlot, take);
  } });
  await browser.load();
  assert.deepEqual(offsets, [0]);
  await browser.selectPlayableOnly(true);
  const result = browser.getSnapshot();
  assert.equal(result.checked, likes.length);
  assert.equal(result.next, undefined);
  assert.deepEqual(discoveryQueue(result.rows, 0).items.map(t => t.assetId), wanted.map(n => id(n + 500)));
  assert.deepEqual(offsets, [0, 50, 150, 250, 350, 450, 550, 650, 750, 850, 950, 1050, 1150, 1250]);
  await browser.selectPlayableOnly(false);
  assert.equal(browser.getSnapshot().rows.length, 50);
  await browser.selectPlayableOnly(true);
  assert.equal(offsets.length, 14);
  likes[98] = { ...missing, key: 's98' };
  await browser.refresh();
  assert.equal(browser.getSnapshot().rows.length, 6);
});
test('a playable scan keeps exact matches during failure and resumes at the failed offset', async () => {
  const offsets: number[] = [];
  const browser = new DiscoveryBrowser(likedView, { ...api, discoveryPlaylistTracks: async (_, offset = 0) => {
    offsets.push(offset);
    if (offsets.length === 2) throw Error('fixture offline');
    return offset === 0 ? { items: [missing, track], nextOffset: 2 } : { items: [{ ...track, key: 'other' }] };
  } });
  await browser.selectPlayableOnly(true);
  assert.equal(browser.getSnapshot().failedMore, true);
  assert.equal(browser.getSnapshot().rows.length, 1);
  await browser.load(true);
  assert.deepEqual(offsets, [0, 2, 2]);
  assert.equal(browser.getSnapshot().rows.length, 2);
});
test('closing a playable scan ignores its in-flight page and makes no further calls', async () => {
  let calls = 0;
  let finish!: () => void;
  const browser = new DiscoveryBrowser(likedView, { ...api, discoveryPlaylistTracks: async () => {
    calls++;
    await new Promise<void>(resolve => { finish = resolve; });
    return { items: [track], nextOffset: 1 };
  } });
  const progress = browser.selectPlayableOnly(true);
  browser.dispose(); finish(); await progress;
  assert.equal(calls, 1);
  assert.equal(browser.getSnapshot().rows.length, 0);
});
test('large sparse collections pause after a bounded scan and continue on demand', async () => {
  const offsets: number[] = [];
  const browser = new DiscoveryBrowser(likedView, { ...api, discoveryPlaylistTracks: async (_, offset = 0, take = 50) => {
    offsets.push(offset);
    return offset < 1600 ? { items: Array.from({ length: take }, (_, i) => ({ ...missing, key: String(offset + i) })), nextOffset: offset + take }
      : { items: [track] };
  } });
  await browser.selectPlayableOnly(true);
  assert.equal(offsets.length, 16);
  assert.equal(browser.getSnapshot().next, 1600);
  assert.equal(browser.getSnapshot().rows.length, 0);
  await browser.load(true);
  assert.equal(browser.getSnapshot().next, undefined);
  assert.equal(browser.getSnapshot().rows.length, 1);
});
test('Liked Songs opens the exact exported Spotify track for missing and ambiguous rows, and keeps local matches playable', () => {
  const liked: DiscoveryView = { kind: 'playlist', playlist: { ...playlist, id: savedTracksId, kind: 'savedTracks' } };
  const spotifyId = '0123456789aBcDeFgHiJkL';
  const spotifyUri = 'spotify:track:' + spotifyId;
  for (const status of ['missing', 'ambiguous']) {
    const row = { type: 'slot' as const, item: discoverySlot({ ...missing, spotifyUri, status }) };
    assert.equal(likedSongLink(liked, row), 'https://open.spotify.com/track/' + spotifyId);
    assert.deepEqual(discoveryQueue([row], 0).items, []);
    assert.equal(likedSongLink({ kind: 'playlist', playlist: { ...playlist, name: 'Liked Songs' } }, row), undefined);
    assert.equal(likedSongLink({ kind: 'missing' }, row), undefined);
  }
  const local = { type: 'slot' as const, item: discoverySlot({ ...track, spotifyUri }) };
  assert.equal(likedSongLink(liked, local), undefined);
  assert.equal(discoveryQueue([local], 0).items[0]?.assetId, track.assetId);
  for (const invalid of [undefined, 123, 'https://open.spotify.com/track/' + spotifyId, 'spotify:local:' + spotifyId,
    spotifyUri + '\n', spotifyUri + '?si=share', spotifyUri.slice(0, -1), spotifyUri.slice(0, -1) + '/', 'spotify:track:' + 'é'.repeat(22)]) {
    const slot = discoverySlot({ ...missing, spotifyUri: invalid });
    assert.equal(slot.status, 'missing');
    assert.equal(likedSongLink(liked, { type: 'slot', item: slot }), undefined);
  }
});
test('mood mixes preserve ranked order and begin playback at the selected song', async () => {
  const selections: MixMood[] = [];
  const items = [week.items[0]!, { ...week.items[0]!, trackId: id(9), assetId: id(10) }];
  const model = new DiscoveryBrowser({ kind: 'mood', mood: 'focus' }, { ...api, discoveryMood: async mood => {
    selections.push(mood);
    return discoveryMood({ mood, items }, mood);
  } });
  await model.load();
  assert.deepEqual(selections, ['focus']);
  const rows = model.getSnapshot().rows;
  assert.deepEqual(discoveryQueue(rows, 0).items.map(row => row.trackId), [id(6), id(9)]);
  const selected = discoveryQueue(rows, 1);
  assert.deepEqual(selected.items.map(row => row.assetId), [id(7), id(10)]);
  assert.equal(selected.index, 1);
  assert.deepEqual(discoveryMood({ mood: 'energize', items: [] }, 'energize').items, []);
  assert.throws(() => discoveryMood({ mood: 'chill', items }, 'focus'));
  assert.throws(() => discoveryMood({ mood: 'focus', items: [{ ...items[0], assetId: null }] }, 'focus'));
  assert.throws(() => discoveryMood({ mood: 'focus', items: Array(26).fill(items[0]) }, 'focus'));
});
test('imports page lazily loads, keeps prior rows on failure, retries the same offset, and fetches summary once', async () => {
  const offsets: number[] = [];
  let summaries = 0;
  const browser = new DiscoveryBrowser({ kind: 'imports' }, { ...api, discoverySummary: async () => { summaries++; return counts; },
    discoveryPlaylists: async (offset = 0) => {
      offsets.push(offset);
      if (offsets.length === 2) throw new Error('fixture outage');
      return offset === 0 ? { items: [playlist], nextOffset: 1 } : { items: [{ ...playlist, id: 'b'.repeat(64) }] };
    } });
  await browser.load(); await browser.load(true);
  assert.equal(browser.getSnapshot().rows.length, 1); assert.equal(browser.getSnapshot().failedMore, true);
  await Promise.all([browser.load(true), browser.load(true)]);
  assert.equal(browser.getSnapshot().rows.length, 2); assert.deepEqual(offsets, [0, 1, 1]); assert.equal(summaries, 1);
});
test('a disposed view ignores a stale discovery response', async () => {
  let finish!: (value: typeof week) => void;
  const browser = new DiscoveryBrowser({ kind: 'weekly' }, { ...api, discoveryWeek: () => new Promise(resolve => { finish = resolve; }) });
  const started = browser.load(); browser.dispose(); finish(week); await started;
  assert.equal(browser.getSnapshot().rows.length, 0);
});
test('Liked Songs and other playlists are immediately available while summary is slow or fails', async () => {
  let rejectSummary!: (reason: Error) => void;
  let count = 0;
  const virtual = discoveryPlaylist({ ...playlist, id: savedTracksId, name: 'Liked Songs', trackCount: 2 });
  const sameName = discoveryPlaylist({ ...playlist, name: 'Liked Songs' });
  const browser = new DiscoveryBrowser({ kind: 'imports' }, { ...api,
    discoverySummary: () => ++count === 1 ? new Promise((_, reject) => { rejectSummary = reject; }) : Promise.resolve(counts),
    discoveryPlaylists: async () => ({ items: [virtual, sameName] }) });
  await browser.load();
  assert.equal(browser.getSnapshot().summaryLoading, true);
  assert.equal(browser.getSnapshot().likedSongs?.id, savedTracksId);
  assert.deepEqual(browser.getSnapshot().rows, [{ type: 'playlist', item: sameName }]);
  rejectSummary(new Error('slow summary')); await new Promise(resolve => setImmediate(resolve));
  assert.equal(browser.getSnapshot().summaryFailed, true);
  assert.equal(browser.getSnapshot().error, undefined);
  assert.equal(browser.getSnapshot().likedSongs?.trackCount, 2);
  await browser.loadSummary();
  assert.equal(browser.getSnapshot().summaryFailed, false);
  assert.deepEqual(browser.getSnapshot().summary, counts);
});
test('automatic request scope supports liked-only and older servers with no scope field', () => {
  const acquisition = { enabled: true, allowAlbums: true, queued: 4, submitted: 2, review: 1 };
  assert.equal(discoveryAcquisition(acquisition).likedOnly, undefined);
  assert.equal(discoveryAcquisition({ ...acquisition, likedOnly: true }).likedOnly, true);
  assert.equal(discoveryAcquisition({ ...acquisition, likedOnly: false }).likedOnly, false);
  assert.throws(() => discoveryAcquisition({ ...acquisition, likedOnly: 'false' }));
});
test('protected discovery uses the enrolled server, capability checks, and exact asset stream URLs without requests on browse', async () => {
  let saved: SavedSession | null = null;
  let enabled = false;
  const calls: { url: URL; init: RequestInit }[] = [];
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
  const session = new SessionClient(async (raw, init) => {
    const url = new URL(raw); calls.push({ url, init });
    if (url.pathname.endsWith('/capabilities')) return json({ apiVersion: 1, serverId: id(1), name: 'Fixture',
      mediaTypes: ['music'], capabilities: ['device-sessions', 'spotify-discovery', ...(enabled ? ['mood-mixes'] : [])] });
    if (url.pathname.endsWith('/sessions/enroll')) return json({ tokenType: 'Bearer', accessToken: 'fixture-token', refreshToken: 'fixture-renew',
      accessExpiresUtc: new Date(Date.now() + 600000).toISOString(), refreshExpiresUtc: new Date(Date.now() + 86400000).toISOString(),
      serverId: id(1), libraryId: id(2), principalId: id(3), sessionId: id(4) });
    if (url.pathname.endsWith('/weekly')) return json(week);
    if (url.pathname.endsWith('/playlists/' + savedTracksId)) return new Response(null, { status: 404 });
    if (url.pathname.endsWith('/moods/chill')) return json({ mood: 'chill', items: week.items });
    if (url.pathname.endsWith('/suggestions')) return json({ ...week, status: 'ready', items: [{ title: 'Other release', artist: 'Artist', reason: 'Related', releaseGroupId: id(8) }] });
    return json({ items: [track], nextOffset: null });
  }, { read: async () => saved, write: async v => { saved = v; }, clear: async () => { saved = null; } });
  await session.connect('https://fixture.example');
  const before = calls.length;
  await assert.rejects(session.discoveryMood('chill'), (e: unknown) => e instanceof SessionError && e.code === 'incompatible');
  assert.equal(calls.length, before);
  enabled = true; await session.connect('https://fixture.example'); await session.enroll('fixture', 'Device'); calls.length = 0;
  await session.discoveryPlaylistTracks(playlist.id, 50, 100); await session.discoveryWeek(); await session.discoverySuggestions();
  assert.equal((await session.discoveryMood('chill')).items[0]?.reason, 'A favorite artist');
  assert.equal(calls[3]!.url.pathname, '/api/mobile/v1/discovery/moods/chill');
  assert.equal(calls[0]!.url.pathname, '/api/mobile/v1/discovery/playlists/' + playlist.id);
  assert.equal(calls[0]!.url.searchParams.get('offset'), '50');
  assert.equal(calls[0]!.url.searchParams.get('take'), '100');
  await assert.rejects(session.discoveryPlaylistTracks(playlist.id, 0, 101));
  assert.ok(calls.every(c => new Headers(c.init.headers).get('authorization') === 'Bearer fixture-token' && !c.init.method));
  const queued = await session.discoveryQueue([track, track]);
  assert.equal(queued.length, 2); assert.equal(queued[0]!.source.uri, 'https://fixture.example/api/mobile/v1/tracks/' + id(6) + '/stream?asset=' + id(7));
  await assert.rejects(session.discoveryMood('../capabilities' as MixMood));
  await assert.rejects(session.discoveryPlaylistTracks('not-an-id')); await assert.rejects(session.discoveryMissing(-5)); assert.equal(calls.length, 4);
  assert.deepEqual((await session.discoveryPlaylistTracks(savedTracksId)).items, []);
});

test('pulling playable Likes preserves the selected rows on failure and replaces them on a successful retry', async () => {
  let reject!: (failure: Error) => void;
  let requests = 0;
  const browser = new DiscoveryBrowser(likedView, {...api, capabilities:['spotify-playable-pages'],
    discoveryPlaylistTracks: async () => {
      if (++requests === 2) return new Promise((_resolve, fail) => { reject = fail; });
      return {items:requests === 1 ? [track] : []};
    }});
  await browser.selectPlayableOnly(true);
  const first = browser.getSnapshot().rows;
  assert.equal(first.length,1);
  const pending = browser.refresh();
  assert.equal(browser.getSnapshot().refreshing,true);
  assert.equal(browser.getSnapshot().rows,first);
  reject(Error('Disconnected')); await pending;
  assert.equal(browser.getSnapshot().refreshing,false);
  assert.equal(browser.getSnapshot().rows,first);
  await browser.refresh(); assert.deepEqual(browser.getSnapshot().rows,[]);
});
