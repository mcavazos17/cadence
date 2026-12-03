import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicRequestsModel } from './model';
import { requestIsPlayable, type CandidatePage, type MusicRequest, type MusicRequestActions, type RequestOptions } from './types';
import { parseCandidatePage, parseMusicRequest, parseRequestOptions } from './wire';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const candidate = { candidateId: id(1), provider: 'droppedneedle' as const, kind: 'track' as const, title: 'Original track', artist: 'Artist' };
const page: CandidatePage = { items: [candidate], expiresUtc: '2026-11-20T16:00:00Z' };
const options: RequestOptions = { allowed: true, providers: [{ id: 'droppedneedle', label: 'DroppedNeedle', kinds: ['album', 'track'] }], pollAfterSeconds: 15 };
const request = (overrides: Partial<MusicRequest> = {}): MusicRequest => ({ id: id(2), provider: candidate.provider, kind: candidate.kind, title: candidate.title, artist: candidate.artist, status: 'queued', createdUtc: '2026-11-20T14:00:00Z', updatedUtc: '2026-11-20T14:00:00Z', ...overrides });
let uniqueScope = 0;
function fixture(override: Partial<MusicRequestActions> = {}) {
  let now = 0;
  const actions: MusicRequestActions = { scopeKey: 'fixture-library-device-' + (++uniqueScope), enabled: true, options: async () => options, search: async () => page,
    list: async () => ({ items: [request()] }), get: async () => request(), create: async () => request(), onPlayReady: async () => {}, ...override };
  return { model: new MusicRequestsModel(actions, () => id(3), () => now, async ms => { now += ms; }), advance: (ms: number) => { now += ms; } };
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
test('a fresh review with new callbacks honors the same device cooldown before its first lookup',async () => {
  let now=1000;
  const calls:number[]=[];
  const actions:MusicRequestActions={scopeKey:'navigated-release-review',enabled:true,options:async()=>options,
    search:async()=>{calls.push(now);return page;},get:async()=>request(),list:async()=>({items:[]}),create:async()=>request(),onPlayReady:async()=>{}};
  const make=()=>new MusicRequestsModel({...actions},()=>id(7),()=>now,async ms=>{now+=ms;});
  const first=make(); await first.loadOptions();await first.search('droppedneedle','track','original');first.dispose();
  const next=make(); await next.loadOptions();await next.search('droppedneedle','track','original');
  assert.deepEqual(calls,[1000,3050]);
});
test('release review waits through a busy provider, follows the real cursor, and returns only the selected album',async () => {
  const original = '808s & Heartbreak', review = {term:original,artist:'Kanye West',album:original};
  const hit = {...candidate,kind:'album' as const,title:'808s and Heartbreak',artist:review.artist};
  const offsets:number[] = [];
  const f=fixture({search:async (_p,_k,term,offset=0) => {
    offsets.push(offset);
    if(offsets.length===1) throw {code:'rate_limited'};
    if(term!==original) return {...page,items:[]};
    return !offset ? {...page,items:[{...hit,artist:'Other artist'}],nextOffset:20} : {...page,items:[hit]};
  }});
  await f.model.loadOptions(); await f.model.search('droppedneedle','album',original,false,review);
  assert.deepEqual(offsets,[0,0,0,20]);
  assert.deepEqual(f.model.getSnapshot().search.items,[hit]);
  assert.equal(f.model.getSnapshot().search.nextOffset,undefined);
});
test('an exhausted title lookup tries the artist-qualified album and preserves a continuation after a bounded pass',async () => {
  const title='The Life of Pablo', artist='Kanye West', review={term:title,album:title,artist};
  const hit={...candidate,kind:'album' as const,title:'The Life Of Pablo',artist};
  const calls: (string|number)[][]=[];
  const f=fixture({ search:async(_p,_k,term,offset=0)=>{
    calls.push([term,offset]);
    return term===title || offset===0 ? {...page,items:[],nextOffset:offset<40?offset+20:undefined} : {...page,items:[hit]};
  }});
  await f.model.loadOptions();await f.model.search('droppedneedle','album',title,false,review);
  assert.deepEqual(calls,[[title,0],[title+' '+artist,0],[title,20]]);
  assert.equal(f.model.getSnapshot().search.nextOffset,20);
  await f.model.search('droppedneedle','album',title,true,review);
  assert.deepEqual(calls[3],[title+' '+artist,20]);
  assert.deepEqual(f.model.getSnapshot().search.items,[hit]);
});
test('requests are explicit, duplicate taps are bounded, and lost-response retry retains the operation ID', async () => {
  const calls: string[][] = []; let reject!: (error: Error) => void;
  const f = fixture({ create: (operation, candidateId) => { calls.push([operation, candidateId]); return calls.length === 1 ? new Promise((_resolve, fail) => { reject = fail; }) : Promise.resolve(request()); } });
  await f.model.loadOptions(); await f.model.search('droppedneedle', 'track', 'Original'); assert.equal(calls.length, 0);
  const first = f.model.create(candidate); await f.model.create(candidate); assert.equal(calls.length, 1);
  reject(Error('private backend address')); await first;
  assert.match(f.model.getSnapshot().submitError!.message, /could not be confirmed/);
  assert.equal(f.model.getSnapshot().submitError!.requestsLabel, 'Check Requests');
  assert.doesNotMatch(f.model.getSnapshot().submitError!.message, /private/);
  await f.model.create(candidate); assert.deepEqual(calls[0], calls[1]);
  await f.model.create(candidate); assert.equal(calls.length, 2); assert.equal(f.model.getSnapshot().requests.length, 1);
});
test('provider duplicate jobs merge by durable ID even when separate candidates selected', async () => {
  const another = { ...candidate, candidateId: id(4) };
  const f = fixture({ search: async () => ({ ...page, items: [candidate, another] }) });
  await f.model.loadOptions(); await f.model.search('droppedneedle', 'track', 'Original');
  await f.model.create(candidate); await f.model.create(another);
  assert.equal(f.model.getSnapshot().requests.length, 1); assert.equal(Object.keys(f.model.getSnapshot().submitted).length, 2);
});
test('polling respects server interval, only pending jobs, and stops after ready or a failed refresh', async () => {
  let reads = 0;
  const ready = request({ status: 'available', updatedUtc: '2026-11-20T14:01:00Z', playable: { tracks: [{ trackId: id(8), assetId: id(9) }] } });
  const f = fixture({ get: async () => { reads++; return ready; } });
  await f.model.loadOptions(); await f.model.loadRequests(); await f.model.poll(); assert.equal(reads, 0);
  f.advance(14999); await f.model.poll(); assert.equal(reads, 0); f.advance(1); await f.model.poll(); assert.equal(reads, 1);
  assert.ok(requestIsPlayable(f.model.getSnapshot().requests[0]!)); f.advance(15000); await f.model.poll(); assert.equal(reads, 1);
  const failed = fixture({ get: async () => { reads++; throw Error('network'); } });
  await failed.model.loadRequests(); failed.advance(15000); await failed.model.poll(); const count = reads;
  failed.advance(60000); await failed.model.poll(); assert.equal(reads, count); assert.ok(failed.model.getSnapshot().requestsError);
});
test('late discovery and disposed account responses cannot replace a new search or publish private account data', async () => {
  const pending: ((page: CandidatePage) => void)[] = [];
  const f = fixture({ search: () => new Promise(resolve => pending.push(resolve)) });
  await f.model.loadOptions(); const older = f.model.search('droppedneedle', 'track', 'old'); const newer = f.model.search('droppedneedle', 'track', 'new');
  pending[1]!({ ...page, items: [{ ...candidate, title: 'New' }] }); await newer; pending[0]!(page); await older;
  assert.equal(f.model.getSnapshot().search.items[0]!.title, 'New');
  const pendingCreate = f.model.create({ ...candidate, title: 'New' }); f.model.dispose(); await pendingCreate;
  assert.equal(f.model.getSnapshot().requests.length, 0);
});
test('effect cleanup replay restarts pending initial reads and does not accept the discarded result', async () => {
  const pending: ((value: RequestOptions) => void)[] = [];
  const f = fixture({ options: () => new Promise(resolve => pending.push(resolve)) });
  const old = f.model.loadOptions(); f.model.dispose(); f.model.activate(); const fresh = f.model.loadOptions();
  pending[1]!({ ...options, allowed: false }); await fresh; pending[0]!(options); await old;
  assert.equal(f.model.getSnapshot().options?.allowed, false); assert.equal(f.model.getSnapshot().optionsLoading, false);
});
test('unavailable capability performs no requests and denied acquisition still permits saved-status reads', async () => {
  let calls = 0;
  const disabled = fixture({ enabled: false, options: async () => { calls++; return options; }, list: async () => { calls++; return { items: [] }; } });
  await disabled.model.loadOptions(); await disabled.model.loadRequests(); assert.equal(calls, 0);
  const denied = fixture({ options: async () => ({ ...options, allowed: false }), create: async () => { calls++; return request(); } });
  await denied.model.loadOptions(); await denied.model.search('droppedneedle', 'track', 'Original'); await denied.model.create(candidate); await denied.model.loadRequests();
  assert.equal(calls, 0); assert.equal(denied.model.getSnapshot().requests.length, 1);
});
test('wire refuses premature or malformed playable identity, unknown providers/status and duplicate candidates', () => {
  assert.equal(requestIsPlayable(request({ status: 'indexing' })), false);
  const playable = { tracks: [{ trackId: id(8), assetId: id(9) }] };
  assert.throws(() => parseMusicRequest(request({ status: 'downloading', playable })));
  assert.throws(() => parseMusicRequest(request({ status: 'available' })));
  assert.throws(() => parseMusicRequest({ ...request({ status: 'available', playable }), status: 'finished' }));
  assert.throws(() => parseCandidatePage({ ...page, items: [candidate, candidate] }));
  assert.throws(() => parseCandidatePage({ ...page, items: [{ ...candidate, provider: 'https://evil.example' }] }));
  assert.throws(() => parseRequestOptions({ ...options, pollAfterSeconds: 1 }));
  assert.equal(parseMusicRequest(request({ status: 'available', playable })).playable!.tracks[0]!.assetId, id(9));
});
test('expired opaque candidates are removed and discovery can be refreshed without another acquisition', async () => {
  const f = fixture({ create: async () => { throw { code: 'request_candidate_expired' }; } });
  await f.model.loadOptions(); await f.model.search('droppedneedle', 'track', 'Original'); await f.model.create(candidate);
  assert.equal(f.model.getSnapshot().search.items.length, 0); assert.match(f.model.getSnapshot().search.error!, /expired/);
  await f.model.search('droppedneedle', 'track', 'Original'); assert.equal(f.model.getSnapshot().search.items.length, 1);
});

test('next discovery page preserves earlier results and cursor on error and never double fetches', async () => {
  const calls: number[] = [];
  let reject!: () => void, succeed = false;
  const f = fixture({ search: async (_provider, _kind, _query, offset = 0) => {
    calls.push(offset);
    if (!offset) return { ...page, nextOffset: 20 };
    if (!succeed) return new Promise<CandidatePage>((_ok, fail) => { reject = () => fail({ code: 'rate_limited' }); });
    return { ...page, items: [candidate, { ...candidate, candidateId: id(25) }] };
  } });
  await f.model.loadOptions(); await f.model.search('droppedneedle', 'track', 'Original');
  f.advance(2101);
  const pending = f.model.search('droppedneedle', 'track', 'Original', true);
  await f.model.search('droppedneedle', 'track', 'Original', true);
  reject(); await pending;
  assert.equal(f.model.getSnapshot().search.nextOffset, 20);
  assert.deepEqual(f.model.getSnapshot().search.items, [candidate]); assert.match(f.model.getSnapshot().search.error!, /busy/);
  f.advance(2101); succeed = true;
  await f.model.search('droppedneedle', 'track', 'Original', true);
  await f.model.search('droppedneedle', 'track', 'Original', true);
  assert.deepEqual(calls, [0, 20, 20]);
  assert.deepEqual(f.model.getSnapshot().search.items.map(i => i.candidateId), [id(1), id(25)]);
});
test('a stale list refresh preserves the confirmed decision and a request refresh keeps the other pages', async () => {
  const old = request({status:'needs_review'}), other = request({id:id(90)});
  const fresh = {...old, updatedUtc:'2026-11-20T17:10:00Z', status:'searching' as const};
  const {model} = fixture({list:async () => ({items:[old, other]}), get:async () => fresh});
  await model.loadRequests();
  const earlier = model.loadRequests();
  model.observeRequest(fresh);
  await earlier;
  assert.equal(model.getSnapshot().requests.find(row => row.id === old.id)?.status, 'searching');
  await model.refreshRequest(old.id);
  assert.equal(model.getSnapshot().requests.length, 2);
});
