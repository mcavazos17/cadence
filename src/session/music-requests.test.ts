import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionClient, SessionError, type FetchTransport, type SavedSession, type TokenEnvelope } from './client';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const token = (access = 'isolated-access'): TokenEnvelope => ({ tokenType: 'Bearer', accessToken: access, accessExpiresUtc: new Date(Date.now() + 600000).toISOString(), refreshToken: 'isolated-refresh', refreshExpiresUtc: new Date(Date.now() + 86400000).toISOString(), sessionId: id(1), serverId: id(2), principalId: id(3), libraryId: id(4) });
const request = { id: id(5), provider: 'droppedneedle', kind: 'track', title: 'Fixture title', artist: 'Fixture artist', status: 'queued', createdUtc: '2026-11-20T15:00:00Z', updatedUtc: '2026-11-20T15:00:00Z' };
test('shared recording resolution preserves distinct versions for explicit selection and submits no request', async () => {
  const versions = ['Studio fixture', 'Studio fixture (Live)'].map((title, i) => ({provider:'quarry',kind:'track',title,artist:'Fixture',candidateId:id(10+i)}));
  const {client,calls} = await fixture(async () => json({kind:'youtube',title:'Studio fixture',items:versions}));
  const selection = await client.resolveSharedMusic('https://youtu.be/abcdefghijk');
  assert.deepEqual(selection.items.map(c => c.title), versions.map(c => c.title));
  assert.deepEqual(calls.map(c => new URL(c.url).pathname), ['/api/mobile/v1/music-requests/shared/resolve']);
});
test('resolved YouTube match belongs to the shared video and retains artist and recording version', async () => {
  const videoId = 'M7lc1UVf-VE', candidateId = id(13), musicBrainzRecordingId = id(14);
  const item = {provider:'quarry',kind:'track',title:'Fixture (Live)',artist:'Test artist',candidateId,musicBrainzRecordingId,releaseType:'Live version'};
  const {client,calls} = await fixture(async () => json({kind:'youtube',videoId,status:'identified',version:'Live',matchedCandidateId:candidateId,title:'Fixture',artist:'Test artist',items:[item]}));
  const resolved = await client.resolveSharedMusic('https://youtu.be/' + videoId);
  assert.equal(resolved.version, 'Live');
  assert.equal(resolved.status, 'identified');
  assert.equal(resolved.items[0]?.musicBrainzRecordingId, musicBrainzRecordingId);
  assert.equal(resolved.items[0]?.releaseType, 'Live version');
  assert.equal(resolved.matchedCandidateId, candidateId);
  assert.equal(calls.length, 1);
  await assert.rejects(client.resolveSharedMusic('https://youtu.be/abcdefghijk'), /unexpected response/);
});
test('original-file upload remains bound to the paired origin and preserves the operation on auth retry', async () => {
  const {client} = await fixture(() => { throw new Error('Unexpected fetch'); });
  const uploads: URL[] = [], input = {operationId:id(11),title:'Song & One',artist:'Fixture',album:''};
  const receipt = await client.importSharedFile(input, async (url,bearer) => {
    uploads.push(new URL(url));
    return bearer === 'isolated-access' ? {status:401,body:''} : {status:201,body:JSON.stringify({trackId:id(21),assetId:id(22)})};
  });
  const [first,second] = uploads; assert.ok(first && second);
  assert.equal(uploads.length,2); assert.equal(first.href,second.href);
  assert.equal(first.origin,'https://fixture.example');
  assert.equal(first.searchParams.get('title'),input.title);
  assert.equal(first.searchParams.get('operationId'),input.operationId);
  assert.deepEqual(receipt,{trackId:id(21),assetId:id(22)});
});
test('YouTube audio imports use only the source and edited tags, with idempotent authenticated retry', async () => {
  const f = await fixture(async (_url, init) => new Headers(init.headers).get('Authorization') === 'Bearer isolated-access'
    ? json({}, 401) : json({trackId:id(71),assetId:id(72)}, 201));
  const input = {operationId:id(70),url:'https://www.youtube.com/watch?v=M7lc1UVf-VE',title:'My title (Unreleased)',artist:'My artist',album:'My album'};
  const received = await f.client.importYouTubeAudio(input);
  assert.deepEqual(received,{trackId:id(71),assetId:id(72)});
  const uploads = f.calls.filter(call => !call.url.endsWith('/sessions/refresh'));
  assert.equal(uploads.length,2);
  for (const call of uploads) {
    assert.equal(call.url,'https://fixture.example/api/mobile/v1/music-requests/shared/youtube');
    assert.equal(call.init.method,'POST');
    assert.equal(call.init.redirect,'error');
    assert.deepEqual(JSON.parse(String(call.init.body)),input);
  }
  f.calls.length = 0;
  await assert.rejects(f.client.importYouTubeAudio({...input,url:'https://example.com/watch?v=M7lc1UVf-VE'}), (error:SessionError) => error.code==='invalid_shared_link');
  await assert.rejects(f.client.importYouTubeAudio({...input,title:'x'.repeat(201)}), (error:SessionError) => error.code==='invalid_shared_metadata');
  assert.equal(f.calls.length,0);
});
test('YouTube import errors distinguish source, tools, space, and indexing from a lost receipt', async () => {
  const input = {operationId:id(70),url:'https://youtu.be/M7lc1UVf-VE',title:'',artist:'',album:''};
  for (const [status,problem,expected] of [
    [422,'shared_youtube_unavailable','shared_youtube_unavailable'],[503,'shared_import_tool_unavailable','shared_import_tool_unavailable'],
    [503,'shared_import_index_pending','shared_import_index_pending'],[507,'storage','shared_import_insufficient_space'],
    [413,'too_large','shared_file_too_large'],[429,'shared_import_busy','shared_import_busy'],[408,'shared_import_timeout','shared_import_timeout'],
    [403,'request_grant_required','access_denied'],[404,'missing','youtube_import_unsupported'],[503,'private_provider_detail','youtube_import_unconfirmed'],
  ] as const) {
    const f = await fixture(async () => json({errorCode:problem}, status));
    await assert.rejects(f.client.importYouTubeAudio(input), (error:SessionError) => error.code===expected);
    assert.equal(f.calls.length,1);
  }
  const failed = await fixture(async () => {throw Error('connection interrupted');});
  await assert.rejects(failed.client.importYouTubeAudio(input), (error:SessionError) => error.code==='youtube_import_unconfirmed');
});
async function fixture(handler: FetchTransport, enabled = true, extraCapabilities: string[] = []) {
  let saved: SavedSession | null = null;
  const calls: { url: string; init: RequestInit }[] = [];
  const client = new SessionClient(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/capabilities')) return json({ apiVersion: 1, serverId: id(2), name: 'Fixture', mediaTypes: ['music'], capabilities: ['device-sessions', ...(enabled ? ['music-requests'] : []), ...extraCapabilities] });
    if (url.endsWith('/sessions/enroll')) return json(token());
    if (url.endsWith('/sessions/refresh')) return json(token('isolated-renewed'));
    return handler(url, init);
  }, { read: async () => saved, write: async value => { saved = value; }, clear: async () => { saved = null; } });
  await client.connect('https://fixture.example'); await client.enroll('synthetic', 'Fixture'); calls.length = 0;
  return { client, calls };
}
test('music request client uses protected exact routes and opaque IDs only, with single authorized refresh retry', async () => {
  let denied = false;
  const f = await fixture(async (url, init) => {
    if (url.includes('/search?')) return json({ items: [{ candidateId: id(6), provider: 'droppedneedle', kind: 'track', title: 'Title', artist: 'Artist' }], expiresUtc: '2026-11-20T16:00:00Z' });
    if (init.method === 'POST' && !denied) { denied = true; return json({}, 401); }
    return json(request);
  });
  await f.client.searchMusicRequests('droppedneedle', 'track', 'Title & Artist');
  const result = await f.client.createMusicRequest(id(7), id(6)); assert.equal(result.id, id(5));
  const posts = f.calls.filter(call => call.init.method === 'POST' && call.url.endsWith('/music-requests'));
  assert.equal(posts.length, 2); assert.equal(posts[0]!.init.body, posts[1]!.init.body);
  assert.deepEqual(JSON.parse(posts[0]!.init.body as string), { operationId: id(7), candidateId: id(6) });
  assert.equal(new URL(f.calls[0]!.url).searchParams.get('q'), 'Title & Artist');
  for (const call of f.calls) {
    assert.equal(new URL(call.url).origin, 'https://fixture.example'); assert.equal(call.init.redirect, 'error'); assert.equal(call.init.credentials, 'omit');
    if (!call.url.endsWith('/sessions/refresh')) assert.match(new Headers(call.init.headers).get('Authorization')!, /^Bearer isolated-/);
  }
});
test('capability and input admission stop requests before network; all jobs retain typed indexed asset identity', async () => {
  const disabled = await fixture(async () => { throw Error('Must not send'); }, false);
  await assert.rejects(disabled.client.musicRequestOptions(), (e: SessionError) => e.code === 'incompatible'); assert.equal(disabled.calls.length, 0);
  const f = await fixture(async () => json({ ...request, status: 'available', playable: { tracks: [{ trackId: id(8), assetId: id(9) }] } }));
  await assert.rejects(f.client.searchMusicRequests('https://evil.example' as any, 'track', 'Query'));
  await assert.rejects(f.client.createMusicRequest(id(7), '../secret'));
  await assert.rejects(f.client.musicRequests('not-a-cursor')); assert.equal(f.calls.length, 0);
  const ready = await f.client.musicRequest(id(5)); assert.equal(ready.playable?.tracks[0]?.assetId, id(9));
});
test('response identity, wrong provider, premature playable and non-advancing search pages fail closed', async () => {
  let value: unknown = { ...request, id: id(99) };
  const f = await fixture(async () => json(value));
  await assert.rejects(f.client.musicRequest(id(5)), (e: SessionError) => e.code === 'invalid_response');
  value = { ...request, status: 'downloading', playable: { tracks: [{ trackId: id(8), assetId: id(9) }] } };
  await assert.rejects(f.client.musicRequest(id(5)), (e: SessionError) => e.code === 'invalid_response');
  value = { items: [{ candidateId: id(6), provider: 'lidarr', kind: 'album', title: 'Title', artist: 'Artist' }], expiresUtc: '2026-11-20T16:00:00Z' };
  await assert.rejects(f.client.searchMusicRequests('droppedneedle', 'track', 'Title'));
  value = { items: [], nextOffset: 0, expiresUtc: '2026-11-20T16:00:00Z' }; await assert.rejects(f.client.searchMusicRequests('droppedneedle', 'track', 'Title'));
});
test('logout invalidates a late request status and operation conflict is not retried', async () => {
  let resolve!: (response: Response) => void;
  const f = await fixture(async () => new Promise(done => { resolve = done; }));
  const pending = f.client.musicRequest(id(5)); await new Promise(done => setImmediate(done)); await f.client.logout(false); resolve(json(request));
  await assert.rejects(pending, (e: SessionError) => e.code === 'superseded');
  const conflict = await fixture(async () => json({ errorCode: 'operation_conflict' }, 409));
  await assert.rejects(conflict.client.createMusicRequest(id(7), id(6))); assert.equal(conflict.calls.length, 1);
});
test('podcast artwork kinds route through the same protected binary transport', async () => {
  const f = await fixture(async () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } }));
  assert.equal((await f.client.artwork('podcast-feeds', id(8), 128))?.mime, 'image/png');
  await f.client.artwork('podcast-episodes', id(9), 320);
  assert.equal(new URL(f.calls[0]!.url).pathname, `/api/mobile/v1/podcasts/feeds/${id(8)}/artwork`);
  assert.equal(new URL(f.calls[1]!.url).pathname, `/api/mobile/v1/podcasts/episodes/${id(9)}/artwork`);
  assert.equal(new Headers(f.calls[0]!.init.headers).get('Authorization'), 'Bearer isolated-access');
});
test('create preserves known admission decisions and treats an unrecognized or malformed problem as unconfirmed', async () => {
  for (const [status, code, expected] of [
    [409, 'request_limit', 'request_limit'],
    [409, 'request_history_limit', 'request_history_limit'],
    [409, 'request_operation_conflict', 'request_operation_conflict'],
    [503, 'request_library_unavailable', 'request_library_unavailable'],
    [404, 'requests_disabled', 'requests_disabled'],
    [429, 'request_limit', 'rate_limited'],
    [503, 'request_limit', 'network'],
    [409, 'private_backend_detail', 'network'],
    [503, 'provider_unavailable', 'network'],
  ] as const) {
    const f = await fixture(async () => new Response(JSON.stringify({ errorCode: code }), { status, headers: { 'Content-Type': 'application/problem+json' } }));
    await assert.rejects(f.client.createMusicRequest(id(7), id(6)), (err: SessionError) => err.code === expected);
    assert.equal(f.calls.length, 1);
  }
  for (const body of ['{', JSON.stringify({ errorCode: 'request_limit', detail: 'x'.repeat(4100) })]) {
    const f = await fixture(async () => new Response(body, { status: 409, headers: { 'Content-Type': 'application/problem+json' } }));
    await assert.rejects(f.client.createMusicRequest(id(7), id(6)), (err: SessionError) => err.code === 'invalid_response');
    assert.equal(f.calls.length, 1);
  }
});
test('an accepted duplicate includes the existing request’s progress code', async () => {
  const existing = { ...request, status: 'searching', errorCode: 'awaiting_release' };
  const f = await fixture(async () => json(existing, 202));
  assert.deepEqual(await f.client.createMusicRequest(id(7), id(6)), existing);
  assert.equal(f.calls.length, 1);
});
test('expired request candidates give a refreshable error and feed detail stays an exact GET-only route', async () => {
  const expired = await fixture(async () => json({ errorCode: 'request_candidate_expired' }, 410));
  await assert.rejects(expired.client.createMusicRequest(id(7), id(6)), (error: SessionError) => error.code === 'request_candidate_expired'); assert.equal(expired.calls.length, 1);
  const f = await fixture(async () => json({ id: id(8), title: 'Publisher show' }));
  await f.client.requestCatalog(`/podcasts/feeds/${id(8)}`); assert.equal(f.calls.length, 1);
  await assert.rejects(f.client.requestCatalog(`/podcasts/feeds/${id(8)}/delete`), (error: SessionError) => error.code === 'invalid_response'); assert.equal(f.calls.length, 1);
});
test('album import review sends the displayed revision and ordered tracklist only for that decision', async () => {
  const review = { id: id(5), revision: 'opaque:1', reason: 'missing_tracklist', expectedTracks: [], observedTracks: [],
    actions: ['provide-tracklist', 'retry', 'future-action'] };
  let value: unknown = review, status = 200;
  const f = await fixture(async () => json(value, status), true, ['quarry-album-review']);
  assert.deepEqual((await f.client.albumImportReview(id(5))).actions, ['provide-tracklist', 'retry']);
  value = {...request, provider: 'quarry', kind: 'album', status: 'searching'};
  await f.client.decideAlbumImportReview(id(5), review.revision, 'provide-tracklist', ['Intro', 'Interlude', 'Interlude']);
  await f.client.decideAlbumImportReview(id(5), review.revision, 'retry');
  assert.deepEqual(f.calls.map(c => new URL(c.url).pathname), Array(3).fill('/api/mobile/v1/music-requests/' + id(5) + '/review'));
  assert.deepEqual(JSON.parse(f.calls[1]!.init.body as string), {revision:'opaque:1', action:'provide-tracklist', tracks:['Intro','Interlude','Interlude']});
  assert.deepEqual(JSON.parse(f.calls[2]!.init.body as string), {revision:'opaque:1', action:'retry'});
  for (const titles of [[], ['  '], ['Too\u0000short'], ['x'.repeat(301)], Array(257).fill('Song')]) {
    await assert.rejects(f.client.decideAlbumImportReview(id(5), 'rev', 'provide-tracklist', titles), {code: 'invalid_response'});
  }
  await assert.rejects(f.client.decideAlbumImportReview(id(5), 'rev', 'accept-edition', ['One']), {code:'invalid_response'});
  assert.equal(f.calls.length, 3);
  status = 409; value = {errorCode:'review_changed'};
  await assert.rejects(f.client.decideAlbumImportReview(id(5), review.revision, 'retry'), {code:'review_conflict'});
  status = 200; value = {...review, id: id(88)};
  await assert.rejects(f.client.albumImportReview(id(5)), {code:'invalid_response'});
  value = {...review, observedTracks:['private\npath']};
  await assert.rejects(f.client.albumImportReview(id(5)), {code:'invalid_response'});
  const old = await fixture(async () => {throw Error('No review route on this server');});
  await assert.rejects(old.client.albumImportReview(id(5)), {code:'incompatible'});
  assert.equal(old.calls.length, 0);
});
