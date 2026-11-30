import assert from 'node:assert/strict';
import test from 'node:test';
import { SelectedReleaseRequests, type BatchRelease } from './selected-releases';
import type { MusicCandidate, MusicRequest, MusicRequestActions } from './types';
import type { SongRelease } from '../metadata/provider';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const release = (n: number): SongRelease => ({ groupId: id(n), album: 'Release ' + n, song: '', artist: 'Artist' });
const result = (group: string): MusicCandidate => ({ provider: 'lidarr', kind: 'album', artist: 'Artist',
  title: 'Release', musicBrainzReleaseGroupId: group, candidateId: 'candidate-' + group });
const receipt: MusicRequest = { provider: 'lidarr', kind: 'album', artist: 'Artist', title: 'Release', id: id(100),
  status: 'queued', createdUtc: '', updatedUtc: '' };
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function fixture(overrides: Partial<MusicRequestActions> = {}, releases: BatchRelease[] = [release(1), release(2)]) {
  const queryTimes: number[] = [], requests: string[][] = [];
  let now = 0, nextId = 100;
  const actions: MusicRequestActions = {
    scopeKey: 'fixture', enabled: true, options: async () => ({ allowed: true, providers: [{ id: 'lidarr', kinds: ['album'], label: 'test' }], pollAfterSeconds: 15 }),
    search: async (provider, kind, query) => {
      assert.equal(provider, 'lidarr'); assert.equal(kind, 'album'); queryTimes.push(now);
      return { items: [result(query.slice('lidarr:'.length))], expiresUtc: '' };
    },
    create: async (op, candidate) => { requests.push([op, candidate]); return receipt; },
    list: async () => ({ items: [] }), get: async () => receipt, onPlayReady: async () => {}, ...overrides,
  };
  const model = new SelectedReleaseRequests(releases, actions, () => id(++nextId), () => now, async ms => { now += ms; });
  return { model, requests, queryTimes };
}
test('Quarry receives album selections through the exact release group and the same Cadence confirmation', async () => {
  const f = fixture({
    options: async () => ({allowed:true, providers:[{id:'quarry', kinds:['album'], label:'Quarry'}], pollAfterSeconds:15}),
    search: async (provider, kind, query) => {
      assert.equal(provider, 'quarry');
      assert.equal(kind, 'album');
      assert.equal(query, 'mbid:' + id(1));
      return {items:[{...result(id(1)), provider:'quarry'}], expiresUtc:''};
    }
  }, [release(1)]);
  await f.model.submit([id(1)]);
  assert.deepEqual(f.requests.map(pair => pair[1]), ['candidate-' + id(1)]);
});
test('artist catalog selections resolve through a unique server edition only after confirmation', async () => {
  const album = { storefrontId: 42, artist: 'Kanye West', album: '808s & Heartbreak', year: '2008' };
  const hit = { ...result(id(8)), title: album.album, artist: album.artist, year: 2008 };
  for (const scenario of ['exact', 'other artist', 'ambiguous', 'second page', 'stalled cursor']) {
    let searches = 0;
    const f = fixture({search: async (_provider, _kind, query, offset) => {
      searches++;
      if (searches === 1) assert.equal(query, album.album);
      const items = scenario === 'ambiguous' ? [hit, {...hit, candidateId:'another'}]
        : [{...hit,artist:scenario === 'other artist' ? 'Another artist' : album.artist}];
      if (scenario === 'second page' && offset === 0) return {items:[],expiresUtc:'',nextOffset:20};
      return {items,expiresUtc:'',nextOffset:scenario === 'stalled cursor' ? 20 : undefined};
    }}, [album]);
    assert.equal(searches,0);
    await f.model.submit(['storefront:42']);
    assert.ok(searches >= 1);
    assert.equal(f.requests.length,scenario === 'exact' || scenario === 'second page' ? 1 : 0);
  }
});
test('review is explicit, deduplicates selected releases, and spaces exact lookups by server limit', async () => {
  const f = fixture({}, [release(1), release(1), release(2)]);
  assert.equal(f.model.getSnapshot().length, 2); assert.deepEqual(f.requests, []); assert.deepEqual(f.queryTimes, []);
  await Promise.all([f.model.submit([id(1), id(2)]), f.model.submit([id(2)])]);
  assert.deepEqual(f.queryTimes, [0, 2100]);
  assert.deepEqual(f.requests.map(pair => pair[1]), ['candidate-' + id(1), 'candidate-' + id(2)]);
  assert.deepEqual(f.model.getSnapshot().map(row => row.phase), ['accepted', 'accepted']);
  await f.model.submit([id(1), id(2)]); assert.equal(f.requests.length, 2);
});
test('rejects missing, mismatched and ambiguous identities before requesting', async () => {
  for (const items of [[], [result(id(7))], [result(id(1)), result(id(1))], [{ ...result(id(1)), musicBrainzReleaseGroupId: undefined }]]) {
    const f = fixture({ search: async () => ({ items, expiresUtc: '' }) });
    await f.model.submit([id(1)]);
    assert.equal(f.model.getSnapshot()[0]!.phase, 'failed'); assert.deepEqual(f.requests, []);
  }
});
test('failed submission reuses operation and candidate while other selected releases can succeed', async () => {
  const calls: string[][] = [];
  const f = fixture({ create: async (op, candidate) => {
    calls.push([op, candidate]); if (calls.length === 1) throw new Error('lost response'); return receipt;
  } });
  await f.model.submit([id(1), id(2)]);
  assert.deepEqual(f.model.getSnapshot().map(row => row.phase), ['failed', 'accepted']);
  await f.model.submit([id(1)]);
  assert.deepEqual(calls[0], calls[2]); assert.equal(f.queryTimes.length, 2);
});
test('leaving during search cancels remaining intents before any create', async () => {
  let finish!: () => void;
  const f = fixture({ search: async () => { await new Promise<void>(resolve => { finish = resolve; }); return { items: [result(id(1))], expiresUtc: '' }; } });
  const work = f.model.submit([id(1), id(2)]); await tick();
  f.model.stop(); finish(); await work;
  assert.deepEqual(f.requests, []); assert.deepEqual(f.model.getSnapshot().map(row => row.phase), ['ready', 'ready']);
});
test('a denied batch release explains the queue limit without marking it accepted', async () => {
  const f = fixture({ create: async () => { throw { code: 'request_limit' }; } });
  await f.model.submit([id(1)]);
  assert.equal(f.model.getSnapshot()[0]!.phase, 'failed');
  assert.match(f.model.getSnapshot()[0]!.detail!, /queue is full/);
});
test('leaving during creation stops subsequent submissions and preserves the interrupted receipt', async () => {
  const calls: string[][] = []; let finish!: () => void;
  const f = fixture({ create: async (op, candidate) => { calls.push([op, candidate]); if (calls.length === 1) await new Promise<void>(resolve => { finish = resolve; }); return receipt; } });
  const work = f.model.submit([id(1), id(2)]); await tick(); f.model.stop(); finish(); await work;
  assert.equal(calls.length, 1); assert.deepEqual(f.model.getSnapshot().map(row => row.phase), ['failed', 'ready']);
  await f.model.submit([id(1)]); assert.deepEqual(calls[0], calls[1]);
});
