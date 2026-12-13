import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SessionClient, SessionError, CollectionConflictError, normalizeOrigin, type SavedSession, type TokenEnvelope, type FetchTransport } from './client';
import type { NativeSessionAuthority } from './authority';

const serverId = 'server-a';
const capability = { apiVersion: 1, serverId, name: 'Synthetic server', capabilities: ['device-sessions'], mediaTypes: ['music'] };
function token(access = 'fixture-access', refresh = 'fixture-refresh'): TokenEnvelope {
  return { tokenType: 'Bearer', accessToken: access, accessExpiresUtc: new Date(Date.now() + 900000).toISOString(),
    refreshToken: refresh, refreshExpiresUtc: new Date(Date.now() + 86400000).toISOString(),
    sessionId: 'session-a', serverId, principalId: 'owner', libraryId: 'library-a' };
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
function setup(handler?: FetchTransport, authority?: NativeSessionAuthority, initialSaved: SavedSession | null = null) {
  let stored: SavedSession | null = initialSaved;
  const calls: { url: string; init: RequestInit }[] = [];
  const transport: FetchTransport = async (url, init) => {
    calls.push({ url, init });
    if (handler) return handler(url, init);
    if (url.endsWith('/capabilities')) return json(capability);
    if (url.endsWith('/sessions/enroll')) return json(token());
    if (url.endsWith('/sessions/refresh')) return json(token('rotated-access', 'rotated-refresh'));
    if (url.endsWith('/session')) return new Response(null, { status: 204 });
    return json({ items: [], total: 0 });
  };
  const client = new SessionClient(transport, { read: async () => stored,
    write: async value => { stored = value; }, clear: async () => { stored = null; } }, authority);
  return { client, calls, saved: () => stored };
}
async function enrolled(fixture = setup()) {
  await fixture.client.connect('https://a.example');
  await fixture.client.enroll('synthetic-one-use', 'test phone');
  return fixture;
}

test('Intelligence requires a supported session, uses authenticated POST and detects a stale import revision', async () => {
  const legacy = await enrolled();
  await assert.rejects(legacy.client.intelligence.search('artist'), { code: 'incompatible' });
  assert.equal(legacy.calls.filter(c => c.url.includes('/intelligence/')).length, 0);
  const f = await enrolled(setup(async (url, init) => {
    if (url.endsWith('/capabilities')) return json({ ...capability, capabilities: ['device-sessions', 'cadence-intelligence'] });
    if (url.endsWith('/sessions/enroll')) return json(token());
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-access');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.method, 'POST');
    if (url.endsWith('/intelligence/search')) {
      assert.deepEqual(JSON.parse(String(init.body)), { query: 'artist' });
      return json({ queries: ['Artist Title'], model: 'gpt-6-luna' });
    }
    assert.ok(url.endsWith('/intelligence/reviews/abcdefghijklmnopqrstuv'));
    assert.deepEqual(JSON.parse(String(init.body)), { revision: 2 });
    return json({ errorCode: 'recording_review_changed' }, 409);
  }));
  assert.deepEqual((await f.client.intelligence.search(' artist ')).queries, ['Artist Title']);
  await assert.rejects(f.client.intelligence.review('abcdefghijklmnopqrstuv', 2), { code: 'review_conflict' });
});

test('concurrent track metadata readers share one protected GET and later reads check the server again', async () => {
  const f = await enrolled();
  const path = '/tracks/11111111-1111-4111-8111-111111111111';
  await Promise.all([f.client.requestCatalog(path), f.client.requestCatalog(path), f.client.requestCatalog(path)]);
  const reads = () => f.calls.filter(c => c.url.endsWith(path)).length;
  assert.equal(reads(), 1);
  await f.client.requestCatalog(path);
  assert.equal(reads(), 2);
});

test('failed or superseded track metadata cannot be reused by a retry or a new session', async () => {
  const path = '/tracks/11111111-1111-4111-8111-111111111111';
  let started!: () => void, finish!: (response: Response) => void;
  const oldStarted = new Promise<void>(resolve => { started = resolve; });
  let reads = 0;
  const f = await enrolled(setup(async url => {
    if (url.endsWith('/capabilities')) return json(capability);
    if (url.endsWith('/sessions/enroll')) return json(token());
    assert.ok(url.endsWith(path));
    ++reads;
    if (reads === 1) return json({}, 403);
    if (reads === 2) { started(); return new Promise(resolve => { finish = resolve; }); }
    return json({ title: 'New session result' });
  }));
  await assert.rejects(f.client.requestCatalog(path), (error: SessionError) => error.code === 'access_denied');
  const old = f.client.requestCatalog(path);
  await oldStarted;
  await f.client.logout(false);
  await f.client.connect('https://a.example');
  await f.client.enroll('new-code','test');
  assert.deepEqual(await f.client.requestCatalog(path), { title: 'New session result' });
  finish(json({ title: 'Old session result' }));
  await assert.rejects(old, (error: SessionError) => error.code === 'superseded');
  assert.equal(reads, 3);
});

test('only bare HTTPS origins are admitted, with no user-info or query secrets', () => {
  assert.equal(normalizeOrigin(' https://A.example:5444/ '), 'https://a.example:5444');
  for (const url of ['http://a.example', 'https://user:secret@a.example', 'https://a.example/path', 'https://a.example/?key=x', 'https://a.example/#x']) {
    assert.throws(() => normalizeOrigin(url), SessionError);
  }
});

test('music deletion requires an advertised capability and separates permission reads from permanent deletes', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const legacy = await enrolled();
  await assert.rejects(legacy.client.deleteMusicTrack(id), { code: 'incompatible' });
  assert.ok(!legacy.calls.some(c => c.init.method === 'DELETE'));
  let reply = new Response(null, { status: 204 });
  const f = await enrolled(setup(async (url, init) => {
    if (url.endsWith('/capabilities')) return json({ ...capability, capabilities: ['device-sessions', 'music-deletion','music-deletion-eligibility','torrent-protected-deletion'] });
    if (url.endsWith('/sessions/enroll')) return json(token());
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-access');
    if (url.endsWith('/music-deletion/permission')) return json({ allowed: false });
    assert.ok(url.endsWith('/tracks/' + id)); assert.equal(init.method, 'DELETE'); return reply;
  }));
  assert.equal(await f.client.musicDeletionAllowed(), false);
  assert.ok(!f.calls.some(c => c.init.method === 'DELETE'));
  await assert.rejects(f.client.deleteMusicTrack('../tracks'), { code: 'invalid_response' });
  assert.equal(await f.client.deleteMusicTrack(id), 'deleted');
  reply = json({ errorCode: 'track_not_found' }, 404);
  assert.equal(await f.client.deleteMusicTrack(id), 'absent');
  for (const [status, code] of [[403, 'music_deletion_denied'], [404, 'deletion_unavailable'],
    [409, 'track_not_deletable'], [503, 'deletion_unavailable'], [200, 'invalid_response']] as const) {
    reply = json({}, status);
    await assert.rejects(f.client.deleteMusicTrack(id), { code });
  }
});

test('track deletion eligibility requires the new server capability and validates the per-track response', async () => {
  const id='11111111-1111-4111-8111-111111111111';
  let upgraded=false, reply=json({status:'deletable'});
  const f=await enrolled(setup(async (url,init) => {
    if (url.endsWith('/capabilities')) return json({...capability,capabilities:['device-sessions','music-deletion','music-deletion-eligibility',...(upgraded?['torrent-protected-deletion']:[])]});
    if (url.endsWith('/sessions/enroll')) return json(token());
    assert.ok(url.endsWith('/tracks/'+id+'/deletion-eligibility')); assert.equal(init.method,undefined);
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-access'); return reply;
  }));
  await assert.rejects(f.client.musicDeletionEligibility(id),{code:'incompatible'});
  await assert.rejects(f.client.deleteMusicTrack(id),{code:'incompatible'});
  upgraded=true; await f.client.refreshCapabilities();
  await assert.rejects(f.client.musicDeletionEligibility('../tracks'),{code:'invalid_response'});
  for (const status of ['deletable','read-only','seeding','unavailable']) {
    reply=json({status}); assert.equal(await f.client.musicDeletionEligibility(id),status);
  }
  reply=json({allowed:true}); await assert.rejects(f.client.musicDeletionEligibility(id),{code:'invalid_response'});
  reply=json({status:'unknown'}); await assert.rejects(f.client.musicDeletionEligibility(id),{code:'invalid_response'});
  reply=json({},403); await assert.rejects(f.client.musicDeletionEligibility(id),{code:'music_deletion_denied'});
  assert.ok(!f.calls.some(c=>c.init.method==='DELETE'));
});

test('audiobook deletion verifies the whole book and recognizes the seeding race for songs and books', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  let expected = '/books/' + id + '/deletion-eligibility', reply = json({status:'seeding'});
  const f = await enrolled(setup(async (url, init) => {
    if (url.endsWith('/capabilities')) return json({...capability, capabilities:['device-sessions','music-deletion','music-deletion-eligibility','torrent-protected-deletion']});
    if (url.endsWith('/sessions/enroll')) return json(token());
    assert.equal(new URL(url).pathname, '/api/mobile/v1' + expected);
    assert.equal(init.method, expected.endsWith('/deletion-eligibility') ? undefined : 'DELETE');
    return reply;
  }));
  assert.equal(await f.client.bookDeletionEligibility(id), 'seeding');
  expected = '/books/' + id; reply = json({errorCode:'torrent_seeding'}, 409);
  await assert.rejects(f.client.deleteAudiobook(id), {code:'torrent_seeding'});
  expected = '/tracks/' + id; reply = json({errorCode:'torrent_seeding'}, 409);
  await assert.rejects(f.client.deleteMusicTrack(id), {code:'torrent_seeding'});
  expected = '/books/' + id; reply = json({errorCode:'track_not_found'}, 404);
  await assert.rejects(f.client.deleteAudiobook(id), {code:'deletion_unavailable'});
  reply = json({errorCode:'book_not_found'}, 404); assert.equal(await f.client.deleteAudiobook(id), 'absent');
  reply = new Response(null, {status:204}); assert.equal(await f.client.deleteAudiobook(id), 'deleted');
});

test('media deletion allows sequential torrent checks and still aborts stalled requests', async t => {
  const id = '11111111-1111-4111-8111-111111111111';
  let sendSignal!: (signal: AbortSignal) => void;
  const f = await enrolled(setup(async (url, init) => {
    if (url.endsWith('/capabilities')) return json({...capability, capabilities:['device-sessions','music-deletion','music-deletion-eligibility','torrent-protected-deletion']});
    if (url.endsWith('/sessions/enroll')) return json(token());
    const signal = init.signal!;
    sendSignal(signal);
    return new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(new Error('timeout')), {once:true}));
  }));
  t.mock.timers.enable({apis:['setTimeout']});
  for (const book of [false, true]) {
    for (const remove of [false, true]) {
      const arrived = new Promise<AbortSignal>(resolve => { sendSignal = resolve; });
      const request = remove ? (book ? f.client.deleteAudiobook(id) : f.client.deleteMusicTrack(id))
        : (book ? f.client.bookDeletionEligibility(id) : f.client.musicDeletionEligibility(id));
      const signal = await arrived;
      const deadline = (remove ? 12 : 5) * 60_000;
      t.mock.timers.tick(deadline - 1);
      assert.equal(signal.aborted, false);
      const rejected = assert.rejects(request, {code:remove ? 'deletion_uncertain' : 'network'});
      t.mock.timers.tick(1);
      assert.equal(signal.aborted, true);
      await rejected;
    }
  }
});

class NativeAuthorityFake implements NativeSessionAuthority {
  initialized = false;
  current: TokenEnvelope | null = null;
  origin = 'https://a.example';
  accesses: (string | undefined)[] = [];
  imports = 0;
  async read() {
    return { initialized: this.initialized, session: this.current ? {
      origin: this.origin, refreshToken: this.current.refreshToken, refreshExpiresUtc: this.current.refreshExpiresUtc,
      sessionId: this.current.sessionId, serverId: this.current.serverId, principalId: this.current.principalId, libraryId: this.current.libraryId,
    } : null };
  }
  async install(origin: string, next: TokenEnvelope) { this.initialized = true; this.origin = origin; this.current = next; }
  async importSaved(saved: SavedSession) { this.imports++; await this.install(saved.origin, token('restored-access', saved.refreshToken)); }
  async access(rejected?: string) {
    this.accesses.push(rejected);
    if (!this.current) throw new SessionError('approval_required');
    if (rejected === this.current.accessToken) this.current = token('native-rotated', 'native-refresh');
    return this.current;
  }
  async clear() { const previous = this.current; this.initialized = true; this.current = null; return previous; }
}

test('refresh discovers new media types on the same server without another enrollment', async () => {
  let current = capability;
  const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(current) : json(token())));
  current = { ...capability, mediaTypes: ['music', 'audiobook'], capabilities: ['device-sessions', 'spoken-collections'] };
  await f.client.refreshCapabilities();
  assert.ok(f.client.capabilities.includes('spoken-collections'));
  current = { ...current, serverId: 'replacement' };
  await assert.rejects(f.client.refreshCapabilities(), (error: SessionError) => error.code === 'identity_changed');
  await f.client.logout(false);
  assert.equal(f.calls.some(call => call.init.method === 'DELETE'), false);
  assert.equal(f.saved(), null);
});

test('native authority exclusively owns refresh and new grants are not copied into the legacy vault', async () => {
  const native = new NativeAuthorityFake();
  const f = await enrolled(setup(undefined, native));
  assert.equal(f.saved(), null);
  native.current = token('background-access', 'background-refresh');
  const queue = await f.client.queue([{ id: '11111111-1111-1111-1111-111111111111', title: 'Track', mediaKind: 'music' }]);
  assert.equal(queue[0]!.source.headers.Authorization, 'Bearer background-access');
  await f.client.requestCatalog('/albums?take=20');
  assert.equal(f.calls.some(call => call.url.endsWith('/sessions/refresh')), false);
  assert.equal(new Headers(f.calls.at(-1)!.init.headers).get('Authorization'), 'Bearer background-access');
});

test('native API retry identifies the rejected access token without a second JavaScript refresh owner', async () => {
  const native = new NativeAuthorityFake();
  const f = await enrolled(setup(async (url, init) => {
    if (url.endsWith('/capabilities')) return json(capability);
    if (url.endsWith('/sessions/enroll')) return json(token());
    if (url.endsWith('/sessions/refresh')) assert.fail('JavaScript must not rotate the native grant');
    return new Headers(init.headers).get('Authorization') === 'Bearer fixture-access'
      ? json({}, 401) : json({ items: [], total: 0 });
  }, native));
  await f.client.tracks();
  assert.deepEqual(native.accesses, [undefined, 'fixture-access']);
  assert.equal(f.saved(), null);
});

test('legacy grant migrates once and an initialized native tombstone prevents resurrection', async () => {
  const old = (await enrolled()).saved()!;
  const native = new NativeAuthorityFake();
  const migrated = setup(undefined, native, old);
  assert.equal(await migrated.client.restore(), true);
  assert.equal(native.imports, 1); assert.equal(migrated.saved(), null);
  await native.clear();
  const restarted = setup(undefined, native, old);
  assert.equal(await restarted.client.restore(), false);
  assert.equal(native.imports, 1); assert.equal(restarted.saved(), null);
  assert.equal(restarted.calls.length, 0);
});

test('remounting an enrolled Activity shares one restore and leaves in-flight catalog work in its original scope', async () => {
  const native = new NativeAuthorityFake();
  const library = Promise.withResolvers<Response>();
  const reading = Promise.withResolvers<void>();
  const f = await enrolled(setup(async url => {
    if (url.endsWith('/capabilities')) return json(capability);
    if (url.endsWith('/sessions/enroll')) return json(token());
    reading.resolve();
    return library.promise;
  }, native));
  const original = f.client.listeningIdentity;
  const tracks = f.client.requestCatalog('/tracks');
  await reading.promise;
  const warm = f.client.restore();
  assert.equal(f.client.restore(), warm);
  assert.equal(await warm, true);
  assert.deepEqual(f.client.listeningIdentity, original);
  assert.equal(f.calls.filter(c => c.url.endsWith('/capabilities')).length, 2);
  library.resolve(json({ items: [] }));
  assert.deepEqual(await tracks, { items: [] });
});

test('warm restore respects a native tombstone, a changed account, and server refusal', async () => {
  const native = new NativeAuthorityFake();
  const f = await enrolled(setup(undefined, native));
  await native.clear();
  assert.equal(await f.client.restore(), false);
  assert.equal(f.client.isConnected, false);

  const switched = new NativeAuthorityFake();
  const previous = await enrolled(setup(undefined, switched));
  switched.current = { ...token(), principalId: 'another-user' };
  await assert.rejects(previous.client.restore(), { code: 'identity_changed' });
  assert.equal(previous.client.listeningIdentity, undefined);
  assert.equal(switched.current.principalId, 'another-user');

  const rejected = new NativeAuthorityFake();
  const revoked = await enrolled(setup(undefined, rejected));
  rejected.access = async () => { throw new SessionError('approval_required'); };
  await assert.rejects(revoked.client.restore(), { code: 'approval_required' });
  assert.equal(revoked.client.isConnected, false);
  assert.equal(rejected.current, null);
});

test('logout fences a pending cold restore and a later restore observes the completed tombstone', async () => {
  const native = new NativeAuthorityFake();
  await native.install('https://a.example', token());
  const started = Promise.withResolvers<void>();
  const cap = Promise.withResolvers<Response>();
  const f = setup(async () => { started.resolve(); return cap.promise; }, native);
  const cold = f.client.restore();
  assert.equal(f.client.restore(), cold);
  await started.promise;
  const signedOut = f.client.logout(false);
  const later = f.client.restore();
  cap.resolve(json(capability));
  await assert.rejects(cold, { code:'superseded' });
  await signedOut;
  assert.equal(await later, false);
  assert.equal(f.client.listeningIdentity, undefined);
  assert.equal(native.current, null);
});

test('catalog helper rejects arbitrary routes and does not renew on forbidden responses', async () => {
  const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(capability)
    : url.endsWith('/sessions/enroll') ? json(token()) : json({}, 403)));
  for (const path of ['https://b.example/tracks', '//b.example/tracks', '/session', '/tracks/../session', '/artists#secret']) {
    await assert.rejects(f.client.requestCatalog(path), { code: 'invalid_response' });
  }
  await assert.rejects(f.client.requestCatalog('/artists?take=50'), { code: 'access_denied' });
  assert.equal(f.calls.some(call => call.url.endsWith('/sessions/refresh')), false);
});

test('a selected book part and its contiguous successors need no identity round trips', async () => {
  const f = await enrolled();
  const key = (n: number) => '11111111-1111-1111-1111-' + String(n).padStart(12, '0');
  const entries = Array.from({ length: 20 }, (_, n) => ({ id: key(n), trackId: n === 12 ? null : key(100 + n),
    kind: 'part' as const, title: 'Part ' + n }));
  const select = (n: number) => ({ entry: entries[n]!, parts: entries.slice(n), allParts: entries,
    mediaKind: 'audiobook' as const, startSeconds: 32, collectionTitle: 'Book',entity:{kind:'books' as const,id:key(99)} });
  const result = await f.client.queueSpoken(select(8), () => true);
  assert.deepEqual(result.items.map(x => x.id), entries.slice(8, 12).map(x => x.id));
  assert.ok(result.items.every(part => part.artworkRef?.kind === 'books' && part.artworkRef.id === key(99)));
  assert.equal(result.items[0]?.source.uri, 'https://a.example/api/mobile/v1/tracks/' + key(108) + '/stream?asset=' + key(8));
  assert.match(result.notice!, /Part 12/);
  await assert.rejects(f.client.queueSpoken(select(12), () => true), /unavailable/);
  assert.equal((await f.client.queueSpoken(select(13), () => true)).items.length, 7);
  await assert.rejects(f.client.queueSpoken(select(2), () => false), { code: 'superseded' });
  assert.equal(f.calls.filter(call => call.url.endsWith('/identity')).length, 0);
});

test('typed catalog routes and exact spoken/podcast queue helpers retain authenticated source identity', async () => {
  const asset = '11111111-1111-1111-1111-111111111111';
  const track = '22222222-2222-2222-2222-222222222222';
  const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(capability)
    : url.endsWith('/sessions/enroll') ? json(token())
      : url.includes('/identity') ? json({ trackId: track, assetId: asset, songId: 'song' }) : json({ items: [] })));
  for (const path of ['/spoken/books?take=50', `/spoken/shows/${asset}`, '/podcasts/feeds',
    `/podcasts/feeds/${asset}/episodes?offset=0`, `/podcasts/episodes/${asset}`, `/tracks/${track}/assets/${asset}/identity`]) {
    await f.client.requestCatalog(path);
  }
  const book = await f.client.queueAsset({ id: asset, title: 'Part', mediaKind: 'audiobook' }, asset);
  assert.equal(book.source.uri, `https://a.example/api/mobile/v1/tracks/${track}/stream?asset=${asset}`);
  const episode = await f.client.queuePodcastEpisode({ id: asset, title: 'Episode', mediaKind: 'podcast', durationSeconds: 2069, durationKind: 'exact' });
  assert.equal(episode.source.uri, `https://a.example/api/mobile/v1/podcasts/episodes/${asset}/stream`);
  assert.equal(episode.source.headers.Authorization, 'Bearer fixture-access');
  assert.equal(episode.durationSeconds, 2069);
  assert.equal(episode.durationKind, 'estimate');
  assert.deepEqual(f.client.capabilities, ['device-sessions']);
  await assert.rejects(f.client.requestCatalog('/podcasts/feeds/create'), { code: 'invalid_response' });
});
test('exact assets from fresh track detail prepare a 20-song queue without 20 duplicate lookups', async () => {
  const trackId = '22222222-2222-2222-2222-222222222222';
  const assetId = '11111111-1111-1111-1111-111111111111';
  const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(capability)
    : url.endsWith('/sessions/enroll') ? json(token()) : json({ trackId, assetId })));
  const item = { id: trackId, title: 'Original', mediaKind: 'music' as const };
  const details = { id: trackId, assets: [{ id: assetId, available: true }] };
  for (let index = 0; index < 20; index++) {
    const suffix = String(index).padStart(12, '0');
    const track = trackId.slice(0, -12) + suffix;
    const asset = assetId.slice(0, -12) + suffix;
    const queued = await f.client.queueAsset({ ...item, id: track }, asset, { id: track, assets: [{ id: asset, available: true }] });
    assert.equal(queued.source.uri, `https://a.example/api/mobile/v1/tracks/${track}/stream?asset=${asset}`);
    assert.equal(queued.source.headers.Authorization, 'Bearer fixture-access');
  }
  for (const assets of [[], [{ id: assetId, available: false }], [{ id: trackId, available: true }]]) {
    await assert.rejects(f.client.queueAsset(item, assetId, { id: trackId, assets }), { code: 'invalid_response' });
  }
  assert.equal(f.calls.filter(c => c.url.endsWith('/identity')).length, 0);
  await f.client.queueAsset(item, assetId, { id: trackId, assets: undefined });
  assert.equal(f.calls.filter(c => c.url.endsWith('/identity')).length, 1);
  await assert.rejects(f.client.queueAsset(item, assetId, { id: assetId, assets: undefined }), { code: 'invalid_response' });
  await f.client.logout(false);
  await assert.rejects(f.client.queueAsset(item, assetId, details), { code: 'approval_required' });
});

test('access token remains in memory; requests reject redirects and cookies', async () => {
  const f = await enrolled();
  assert.ok(f.saved()); assert.equal('accessToken' in f.saved()!, false);
  await f.client.tracks();
  for (const call of f.calls) { assert.equal(call.init.redirect, 'error'); assert.equal(call.init.credentials, 'omit'); }
});
test('logout followed by another connection cannot send old bearer to new origin', async () => {
  const f = await enrolled();
  const pending = f.client.tracks();
  const logout = f.client.logout();
  await f.client.connect('https://b.example');
  await assert.rejects(pending, (error: unknown) => error instanceof SessionError && error.code === 'superseded');
  await logout;
  assert.equal(f.client.serverOrigin, 'https://b.example');
  assert.equal(f.calls.some(call => call.url.startsWith('https://b.example') && new Headers(call.init.headers).has('Authorization')), false);
});
test('concurrent 401 requests share one refresh and persist rotation before retry', async () => {
  let refreshes = 0;
  const f = await enrolled(setup(async (url, init) => {
    if (url.endsWith('/capabilities')) return json(capability);
    if (url.endsWith('/sessions/enroll')) return json(token());
    if (url.endsWith('/sessions/refresh')) { refreshes++; await new Promise(resolve => setTimeout(resolve, 10)); return json(token('new-access', 'new-refresh')); }
    if (new Headers(init.headers).get('Authorization') === 'Bearer fixture-access') return json({}, 401);
    return json({ items: [], total: 0 });
  }));
  await Promise.all([f.client.tracks(), f.client.tracks()]);
  assert.equal(refreshes, 1); assert.equal(f.saved()?.refreshToken, 'new-refresh');
});
test('an expired access response does not falsely confirm server revocation', async () => {
  const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(capability)
    : url.endsWith('/sessions/enroll') ? json(token()) : json({}, 401)));
  assert.equal(await f.client.logout(), false); assert.equal(f.saved(), null);
});
test('malformed metadata and oversized chunked JSON are rejected before entering UI', async () => {
  for (const payload of [{ items: [{ id: '11111111-1111-1111-1111-111111111111', title: 'Track', available: true, artist: {} }], total: 1 }, 'x'.repeat(1024 * 1024 + 1)]) {
    const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(capability)
      : url.endsWith('/sessions/enroll') ? json(token()) : json(payload)));
    await assert.rejects(f.client.tracks(), (error: unknown) => error instanceof SessionError && error.code === 'invalid_response');
  }
});

test('protected artwork renews once and returns bounded typed bytes without cookies or redirects', async () => {
  let opens = 0;
  const f = await enrolled(setup(async (url, init) => {
    if (url.endsWith('/capabilities')) return json(capability);
    if (url.endsWith('/sessions/enroll')) return json(token());
    if (url.endsWith('/sessions/refresh')) return json(token('new-access', 'new-refresh'));
    opens++;
    assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit');
    if (opens === 1) return json({}, 401);
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer new-access');
    return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png',
      'Cadence-Artwork-Credit': encodeURIComponent(JSON.stringify({ label: 'Photographer ©', url: 'https://example.org/credit' })) } });
  }));
  const result = await f.client.artwork('albums', '11111111-1111-1111-1111-111111111111', 320);
  assert.equal(opens, 2); assert.equal(result?.mime, 'image/png');
  assert.deepEqual([...result!.bytes], [137, 80, 78, 71]);
  assert.equal(result?.credit?.label, 'Photographer ©');
  assert.equal(result?.credit?.url, 'https://example.org/credit');
});

test('artwork rejects foreign origins, nonimages and oversized decoded bodies; missing art is null', async () => {
  const id = '11111111-1111-1111-1111-111111111111';
  const foreign = new Response('image', { headers: { 'content-type': 'image/jpeg' } });
  Object.defineProperty(foreign, 'url', { value: 'https://other.example/artwork' });
  for (const response of [foreign, new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    new Response(new Uint8Array(512 * 1024 + 1), { headers: { 'content-type': 'image/jpeg' } })]) {
    const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(capability)
      : url.endsWith('/sessions/enroll') ? json(token()) : response));
    await assert.rejects(f.client.artwork('tracks', id, 128), SessionError);
    assert.equal(f.calls.some(call => call.url.endsWith('/sessions/refresh')), false);
  }
  const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(capability)
    : url.endsWith('/sessions/enroll') ? json(token()) : new Response(null, { status: 404 })));
  assert.equal(await f.client.artwork('tracks', id, 640), null);
  await assert.rejects(f.client.artwork('tracks', '../session', 128), { code: 'invalid_response' });
});

test('artwork bytes cannot publish after logout while the body is pending', async () => {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  let opened!: () => void;
  const ready = new Promise<void>(resolve => { opened = resolve; });
  const f = await enrolled(setup(async url => {
    if (url.endsWith('/capabilities')) return json(capability);
    if (url.endsWith('/sessions/enroll')) return json(token());
    if (url.endsWith('/session')) return new Response(null, { status: 204 });
    opened();
    return new Response(new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } }),
      { headers: { 'content-type': 'image/jpeg' } });
  }));
  const pending = f.client.artwork('tracks', '11111111-1111-1111-1111-111111111111', 128);
  await ready; await f.client.logout(); stream.enqueue(new Uint8Array([1])); stream.close();
  await assert.rejects(pending, { code: 'superseded' });
});

const one = '11111111-1111-1111-1111-111111111111', two = '22222222-2222-2222-2222-222222222222';
const personalCapabilities = { ...capability, capabilities: [...capability.capabilities, 'favorite-tracks', 'music-collections', 'listening-progress', 'managed-downloads', 'feed-subscriptions'] };
function personal(handler: FetchTransport) {
  return enrolled(setup(async (url, init) => url.endsWith('/capabilities') ? json(personalCapabilities)
    : url.endsWith('/sessions/enroll') ? json(token()) : handler(url, init)));
}

test('personal library methods are capability gated and expose only typed routes and bounded pages', async () => {
  const disabled = await enrolled();
  await assert.rejects(disabled.client.favorites(), { code: 'incompatible' });
  const f = await personal(async (url, init) => {
    if (init.method === 'PUT' || init.method === 'DELETE') return new Response(null, { status: 204 });
    if (url.includes('/favorites/tracks?')) return json({ items: [one], nextCursor: null });
    if (url.includes('/playlists?')) return json({ items: [{ id: one, name: 'My list', revision: 2 }], nextCursor: two });
    if (url.endsWith(`/playlists/${one}`)) return json({ id: one, name: 'My list', revision: 2, entries: [{ id: two, trackId: one }] });
    return json({ items: [{ trackId: one, playedUtc: new Date().toISOString() }], nextCursor: 12 });
  });
  assert.deepEqual(await f.client.favorites(), { items: [one], nextCursor: undefined });
  await f.client.setFavorite(one, true); await f.client.setFavorite(one, false);
  assert.equal((await f.client.playlists(two)).nextCursor, two);
  assert.equal((await f.client.playlist(one)).entries[0]?.id, two);
  assert.equal((await f.client.history(20)).nextCursor, 12);
  await assert.rejects(f.client.playlists('../session'), { code: 'invalid_response' });
  await assert.rejects(f.client.editPlaylist(one, { action: 'add', baseRevision: 2, entryId: two, trackId: one, after: two }), { code: 'invalid_response' });
});

test('podcast subscriptions require the opt-in, propagate conflicts and validate replies', async () => {
  const feed = 'https://publisher.example/episodes.xml';
  const disabled = await enrolled();
  await assert.rejects(disabled.client.subscribeFeed(feed), { code: 'incompatible' });
  const allowed = await personal(async (url, init) => {
    if (init.method === 'DELETE') {
      assert.ok(url.endsWith('/subscriptions/' + one));
      return new Response(null, { status: 204 });
    }
    assert.ok(url.endsWith('/subscriptions'));
    assert.deepEqual(JSON.parse(String(init.body)), { url: feed });
    return json({ id: one });
  });
  assert.equal(await allowed.client.subscribeFeed(feed), one);
  await allowed.client.unsubscribeFeed(one);
  const full = await personal(async () => json({ errorCode: 'feed_limit' }, 409));
  await assert.rejects(full.client.subscribeFeed(feed), CollectionConflictError);
  const malformed = await personal(async () => json({}));
  await assert.rejects(malformed.client.subscribeFeed(feed), { code: 'invalid_response' });
});

test('playlist conflicts retain canonical state and never automatically rebase or repeat a mutation', async () => {
  const current = { id: one, name: 'Changed elsewhere', revision: 3, entries: [] };
  let posts = 0;
  const f = await personal(async () => { posts++; return json({ errorCode: 'playlist_conflict', current }, 409); });
  await assert.rejects(f.client.editPlaylist(one, { action: 'rename', baseRevision: 2, name: 'My edit' }), error => {
    assert.ok(error instanceof CollectionConflictError); assert.deepEqual(error.current, current);
    assert.equal(error.reason, 'playlist_conflict'); return true;
  });
  assert.equal(posts, 1);
  const blank = await personal(async () => new Response(null, { status: 409 }));
  await assert.rejects(blank.client.recordMusic(one, two), { code: 'collection_conflict' });
});

test('authenticated history retry preserves its event identity and playlist delete returns no item', async () => {
  const bodies: string[] = [];
  const f = await personal(async (url, init) => {
    if (url.endsWith('/sessions/refresh')) return json(token('new-access', 'new-refresh'));
    if (url.endsWith('/history')) {
      bodies.push(String(init.body)); return bodies.length === 1 ? json({}, 401) : new Response(null, { status: 204 });
    }
    return new Response(null, { status: 204 });
  });
  await f.client.recordMusic(one, two);
  assert.equal(bodies.length, 2); assert.equal(bodies[0], bodies[1]);
  assert.deepEqual(JSON.parse(bodies[0]!), { eventId: one, trackId: two });
  assert.equal(await f.client.editPlaylist(one, { action: 'delete', baseRevision: 3 }), undefined);
});

test('progress CAS conflict is explicit and rejected operations do not trigger credential renewal', async () => {
  const current = { revision: 4, epoch: 1, partId: one, positionMs: 12345, completed: false };
  const write = { operationId: one, playbackSessionId: two, deviceSequence: 1, baseRevision: 2, epoch: 0,
    action: 'advance' as const, partId: one, positionMs: 1000 };
  const f = await personal(async (_url, init) => init.method === 'POST' ? json({ errorCode: 'progress_conflict', current }, 409) : json(current));
  assert.deepEqual(await f.client.getProgress({ kind: 'rss', id: one }), current);
  assert.deepEqual(await f.client.writeProgress({ kind: 'rss', id: one }, write), { kind: 'conflict', current });
  const rejected = await personal(async () => new Response(null, { status: 422 }));
  await assert.rejects(rejected.client.writeProgress({ kind: 'rss', id: one }, write), { code: 'progress_rejected' });
  assert.equal(rejected.calls.some(call => call.url.endsWith('/sessions/refresh')), false);
});

test('bookmarks retain tombstones and revision conflicts, and downloads require an exact matching digest identity', async () => {
  const bookmark = { id: two, partId: one, positionMs: 123, label: 'A passage', revision: 2, deleted: true };
  const f = await personal(async (url, init) => {
    if (url.includes('/bookmarks?')) return json({ items: [bookmark], nextCursor: null });
    if (init.method === 'PUT') return json({ errorCode: 'bookmark_conflict', current: bookmark }, 409);
    return json({ trackId: one, assetId: two, byteLength: 4096, sha256: 'a'.repeat(64), eTag: '"strong-fixture"' });
  });
  assert.equal((await f.client.bookmarks({ kind: 'books', id: one })).items[0]?.deleted, true);
  await assert.rejects(f.client.setBookmark({ kind: 'books', id: one }, two,
    { baseRevision: 1, partId: one, positionMs: 123, label: 'A passage', deleted: false }), { code: 'collection_conflict' });
  assert.equal((await f.client.downloadIdentity(one, two)).sha256, 'a'.repeat(64));
  await assert.rejects(f.client.downloadIdentity(two, one), { code: 'invalid_response' });
});

test('catalog sync expiry signals an atomic rebuild without an auth retry', async () => {
  const f = await enrolled(setup(async url => url.endsWith('/capabilities') ? json(capability)
    : url.endsWith('/sessions/enroll') ? json(token()) : json({}, 410)));
  await assert.rejects(f.client.requestCatalog('/library/changes?cursor=123&take=100'), { code: 'library_sync_reset' });
  assert.equal(f.calls.some(call => call.url.endsWith('/sessions/refresh')), false);
  await assert.rejects(f.client.requestCatalog('/library/changes/other'), { code: 'invalid_response' });
});
