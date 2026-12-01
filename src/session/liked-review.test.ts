import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionClient, SessionError } from './client';
import { recordingReviews, RECORDING_REVIEW_CAPABILITY as capability } from './liked-review';

const id = '0123456789ABCDEFGHIJKL', other = '1123456789ABCDEFGHIJKL';
const videoId = 'Aa_Bb-Cc123';
const row = { id, rank: 4, revision: 1, status: 'pending', title: 'Recording', artist: 'Artist', candidate: { videoId } };
const counts = { pending: 2, importing: 0, imported: 0, declined: 0, failed: 0 };
const page = { items: [row], canApprove: false, counts, nextAfter: 4 };

test('most played and rediscovery use server ordering with a saved-rank anchor after a decision',async()=>{
  const seen:string[]=[];
  const first={...row,rank:93,historyPlays:31,historyMinutes:87.3,lastPlayedAt:'2020-07-15T12:00:00Z'};
  const second={...row,id:other,rank:2,historyPlays:15,historyMinutes:51.7,lastPlayedAt:'2020-01-17T12:00:00Z'};
  let result:unknown={...page,items:[first,second],nextAfter:2};
  const api=recordingReviews(async url=>{seen.push(url);return result;});
  const order={sort:'plays',filter:'rediscovery'} as const;
  assert.equal((await api.list('pending',undefined,2,order)).nextAfter,2);
  result={...page,items:[second],nextAfter:null};
  assert.equal((await api.list('pending',93,1,order)).items[0]?.lastPlayedAt,second.lastPlayedAt);
  assert.match(seen.at(-1)!,/sort=plays&filter=rediscovery&after=93/);
  result={...page,items:[second,first],nextAfter:null};
  await assert.rejects(api.list('pending',undefined,2,order));
  result={...page,items:[{...first,lastPlayedAt:'unknown'}]};
  await assert.rejects(api.list('pending',undefined,1,order));
});

test('bounded keyset pages preserve ranks and grant, and reject wrong rows, pagination and remote URLs', async () => {
  let wire: unknown = page;
  const calls: string[] = [];
  const api = recordingReviews(async path => { calls.push(path); return wire; });
  const first = await api.list('pending', 2, 1);
  assert.equal(first.nextAfter, 4); assert.equal(first.canApprove, false); assert.equal(first.items[0]!.candidate!.videoId, videoId);
  assert.match(calls[0]!, /status=pending&take=1&after=2$/);
  for (const invalid of [{ ...page, items: [{ ...row, rank: 2 }] }, { ...page, nextAfter: 10 },
    { ...page, items: [{ ...row, status: 'declined' }] }, { ...page, items: [{ ...row, candidate: { videoId: 'https://invalid.test' } }] },
    { ...page, items: [row, { ...row, rank: 5 }] }, { ...page, canApprove: 'true' }]) {
    wire = invalid; await assert.rejects(api.list('pending', 2, 100));
  }
  wire = { ...page, items: [{ ...row, rank: 9, id: other }], nextAfter: null };
  assert.equal((await api.list('pending', first.nextAfter!, 1)).items[0]!.id, other);
  const before = calls.length;
  await assert.rejects(api.list('all', -1)); await assert.rejects(api.list('all', 0, 101));
  assert.equal(calls.length, before);
});

test('decisions carry the exhibited revision and replacement strips public tracking parameters', async () => {
  const calls: { path: string; init?: RequestInit }[] = [];
  let wire: unknown = row;
  const api = recordingReviews(async (path, init) => { calls.push({ path, init }); return wire; });
  await api.replace(id, 7, 'https://youtu.be/' + videoId + '?si=private');
  await api.approve(id, 8); await api.decline(id, 9);
  assert.deepEqual(calls.map(c => [c.path.split('/').at(-1), c.init?.method, JSON.parse(String(c.init?.body))]), [
    ['replacement', 'POST', { revision: 7, url: 'https://www.youtube.com/watch?v=' + videoId }],
    ['approve', 'POST', { revision: 8 }], ['decline', 'POST', { revision: 9 }],
  ]);
  await assert.rejects(api.replace(id, 1, 'https://malicious.invalid/watch?v=' + videoId));
  await assert.rejects(api.approve('../private', 1)); assert.equal(calls.length, 3);
  wire = { ...row, id: other }; await assert.rejects(api.get(id));
  wire = { items: [{ videoId, title: 'A' }, { videoId, title: 'B' }] };
  assert.equal((await api.search(id, 'Title & artist')).length, 1);
  assert.match(calls.at(-1)!.path, /candidates\?q=Title\+%26\+artist$/);
});

test('review transport uses the enrolled session, fences old servers, and exposes recoverable errors', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  let flag = false, error = 0, code = '', interrupted = false;
  const client = new SessionClient(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/capabilities')) return Response.json({ apiVersion: 1, serverId: 'server', name: 'fixture',
      capabilities: ['device-sessions', ...(flag ? [capability] : [])], mediaTypes: ['music'] });
    if (url.endsWith('/sessions/enroll')) return Response.json({ tokenType: 'Bearer', accessToken: 'sample-access', refreshToken: 'sample-refresh',
      accessExpiresUtc: new Date(Date.now() + 3600000).toISOString(), refreshExpiresUtc: new Date(Date.now() + 7200000).toISOString(),
      sessionId: 'sample-session', principalId: 'sample-user', serverId: 'server', libraryId: 'sample-library' });
    if (interrupted && url.endsWith('/approve')) throw new TypeError('Simulated disconnect after the server accepted the request');
    return error ? Response.json({ errorCode: code }, { status: error }) : Response.json(url.endsWith('/' + id) ? row : page);
  }, { read: async () => null, write: async () => {}, clear: async () => {} });
  await client.connect('https://fixture.invalid'); await client.enroll('fixture-code', 'fixture phone');
  const checkError = (key: string) => (e: unknown) => e instanceof SessionError && e.code === key;
  await assert.rejects(client.recordingReviews.list(), checkError('incompatible'));
  assert.equal(calls.filter(c => c.url.includes('recording-reviews')).length, 0);
  flag = true; await client.refreshCapabilities();
  assert.equal((await client.recordingReviews.list()).canApprove, false);
  assert.equal(new Headers(calls.at(-1)!.init.headers).get('Authorization'), 'Bearer sample-access');
  assert.equal(calls.at(-1)!.init.redirect, 'error');
  error = 409; await assert.rejects(client.recordingReviews.decline(id, 1), checkError('review_conflict'));
  code = 'recording_review_import_published'; await assert.rejects(client.recordingReviews.decline(id, 1), checkError('review_import_published'));
  error = 403; await assert.rejects(client.recordingReviews.approve(id, 1), checkError('access_denied'));
  error = 503; await assert.rejects(client.recordingReviews.search(id), checkError('review_search_unavailable'));
  error = 404; await assert.rejects(client.recordingReviews.get(id), checkError('review_not_found'));
  await assert.rejects(client.recordingReviews.list(), checkError('review_unsupported'));
  error = 0; interrupted = true;
  const before = calls.length;
  await assert.rejects(client.recordingReviews.approve(id, 1), checkError('network'));
  assert.equal((await client.recordingReviews.get(id)).revision, 1);
  assert.deepEqual(calls.slice(before).map(c => c.init.method ?? 'GET'), ['POST', 'GET']);
});
