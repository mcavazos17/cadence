import test from 'node:test';
import assert from 'node:assert/strict';
import type { ListeningScope } from '../listening/types';
import { SessionClient, SessionError, type TokenEnvelope } from './client';
import type { NativeSessionAuthority } from './authority';

const retained: ListeningScope = { origin: 'https://remembered.example', serverId: 'server-one',
  principalId: 'listener-one', libraryId: 'library-one', deviceSessionId: 'old-device-session' };
const capabilities = { apiVersion: 1, serverId: retained.serverId, name: 'Test library', capabilities: ['device-sessions'], mediaTypes: ['music'] };
function grant(sessionId = 'new-device-session'): TokenEnvelope {
  return { tokenType: 'Bearer', accessToken: 'synthetic-new-access', refreshToken: 'synthetic-new-refresh',
    accessExpiresUtc: new Date(Date.now() + 900000).toISOString(), refreshExpiresUtc: new Date(Date.now() + 86400000).toISOString(),
    sessionId, serverId: retained.serverId, principalId: retained.principalId, libraryId: retained.libraryId };
}
function fixture(warm = false) {
  let uncertain = !warm;
  let nativeScope: ListeningScope | undefined = { ...retained };
  let current = grant(retained.deviceSessionId);
  let reads = 0, accesses = 0, installs = 0, clears = 0;
  let storeFailure = false;
  const authority: NativeSessionAuthority = {
    async read() {
      reads++;
      if (uncertain) throw new SessionError('refresh_uncertain');
      return { initialized: true, session: nativeScope ? { ...current, origin: retained.origin } : null };
    },
    async access() { accesses++; if (uncertain) throw new SessionError('refresh_uncertain'); return current; },
    async retainedScope() { return nativeScope; },
    async install() { throw Error('Recovery must compare the old native scope before installation'); },
    async reapprove(expected, next) {
      assert.deepEqual(expected, retained);
      if (storeFailure) throw new SessionError('storage');
      installs++; current = next; nativeScope = { ...retained, deviceSessionId: next.sessionId }; uncertain = false;
    },
    async importSaved() { throw Error('Uncertain grants cannot migrate from the legacy store'); },
    async clear() { clears++; nativeScope = undefined; return null; },
  };
  const requests: { path: string; init: RequestInit }[] = [];
  let check = async () => Response.json(capabilities);
  let enroll = async () => Response.json(grant());
  const client = new SessionClient(async (url, init) => {
    assert.equal(new URL(url).origin, retained.origin);
    const path = new URL(url).pathname;
    requests.push({ path, init });
    if (path.endsWith('/capabilities')) return check();
    if (path.endsWith('/sessions/enroll')) return enroll();
    throw Error('Unexpected path ' + path);
  }, { read: async () => { throw Error('Do not read the legacy grant'); }, write: async () => { throw Error('Android owns the grant'); },
    clear: async () => {} }, authority);
  return { client, requests, stats: () => ({ reads, accesses, installs, clears }), failWrite: (value: boolean) => { storeFailure = value; },
    setCapabilities: (read: typeof check) => { check = read; }, setEnroll: (submit: typeof enroll) => { enroll = submit; },
    setScope: (scope?: ListeningScope) => { nativeScope = scope; }, interrupt: () => { uncertain = true; } };
}

test('cold interrupted rotation recovers only from explicit same-origin enrollment and never replays the old grant', async () => {
  const h = fixture();
  const notices: (string | undefined)[] = [];
  const unsubscribe = h.client.subscribeReapproval(() => notices.push(h.client.reapprovalOrigin));
  await assert.rejects(h.client.restore(), { code: 'refresh_uncertain' });
  assert.equal(h.client.reapprovalOrigin, retained.origin);
  assert.equal(h.client.listeningIdentity, undefined);
  await assert.rejects(h.client.restore(), { code: 'refresh_uncertain' });
  await assert.rejects(h.client.connect('https://another.example'), { code: 'superseded' });
  await assert.rejects(h.client.enroll('code', 'phone'), { code: 'refresh_uncertain' });
  assert.equal(h.requests.length, 0);
  await h.client.reapprove('  new-code  ', ' Fold ');
  assert.deepEqual(h.stats(), { reads: 1, accesses: 0, installs: 1, clears: 0 });
  assert.deepEqual(h.requests.map(request => request.path), ['/api/mobile/v1/capabilities', '/api/mobile/v1/sessions/enroll']);
  for (const { init } of h.requests) assert.equal(new Headers(init.headers).has('Authorization'), false);
  assert.deepEqual(JSON.parse(String(h.requests[1]!.init.body)), { code: 'new-code', deviceName: 'Fold' });
  assert.deepEqual(notices, [retained.origin, undefined]); unsubscribe();
  assert.deepEqual(h.client.listeningIdentity, { ...retained, deviceSessionId: 'new-device-session' });
});

test('a foreground token renewal notifies recovery once and all later reads fail closed', async () => {
  const h = fixture(true);
  assert.equal(await h.client.restore(), true);
  h.interrupt();
  let notices = 0; h.client.subscribeReapproval(() => { notices++; });
  await assert.rejects(h.client.requestCatalog('/tracks'), { code: 'refresh_uncertain' });
  const before = h.stats();
  await assert.rejects(h.client.requestCatalog('/albums'), { code: 'refresh_uncertain' });
  assert.deepEqual(h.stats(), before); assert.equal(notices, 1);
  assert.equal(h.client.reapprovalOrigin, retained.origin);
});

test('capability identity changes never receive the code, and returned account or library mismatches cannot install credentials', async () => {
  const h = fixture();
  await assert.rejects(h.client.restore(), { code: 'refresh_uncertain' });
  h.setCapabilities(async () => Response.json({ ...capabilities, serverId: 'other-server' }));
  await assert.rejects(h.client.reapprove('fresh-code', 'phone'), { code: 'identity_changed' });
  assert.equal(h.requests.length, 1);
  h.setCapabilities(async () => Response.json(capabilities));
  for (const change of [{ serverId: 'foreign' }, { principalId: 'foreign' }, { libraryId: 'foreign' }, { sessionId: retained.deviceSessionId }]) {
    h.setEnroll(async () => Response.json({ ...grant(), ...change }));
    await assert.rejects(h.client.reapprove('fresh-code', 'phone'), { code: 'identity_changed' });
  }
  assert.deepEqual(h.stats(), { reads: 1, accesses: 0, installs: 0, clears: 0 });
  assert.equal(h.client.reapprovalOrigin, retained.origin);
});

test('rejected codes and local write failures keep recovery available without clearing the old session', async () => {
  const h = fixture();
  await assert.rejects(h.client.restore(), { code: 'refresh_uncertain' });
  h.setEnroll(async () => Response.json({}, {status:401}));
  await assert.rejects(h.client.reapprove('expired', 'phone'), { code: 'invalid_enrollment' });
  h.setEnroll(async () => Response.json(grant())); h.failWrite(true);
  await assert.rejects(h.client.reapprove('fresh-code', 'phone'), { code: 'storage' });
  assert.equal(h.client.reapprovalOrigin, retained.origin);
  assert.deepEqual(h.stats(), { reads: 1, accesses: 0, installs: 0, clears: 0 });
  h.failWrite(false);
  await h.client.reapprove('second-code', 'phone');
  assert.equal(h.stats().installs, 1);
});

test('a changed retained scope or concurrent sign-out prevents a late enrollment from installing', async () => {
  const h = fixture();
  await assert.rejects(h.client.restore(), { code: 'refresh_uncertain' });
  const submitted = Promise.withResolvers<void>(), reply = Promise.withResolvers<Response>();
  h.setEnroll(async () => { submitted.resolve(); return reply.promise; });
  const recovery = h.client.reapprove('fresh-code', 'phone'); await submitted.promise;
  await assert.rejects(h.client.reapprove('second-code', 'phone'), { code: 'superseded' });
  h.setScope({ ...retained, deviceSessionId: 'other-session' });
  reply.resolve(Response.json(grant()));
  await assert.rejects(recovery, { code: 'identity_changed' });
  assert.equal(h.stats().installs, 0);
  h.setScope(retained);
  const waiting = Promise.withResolvers<void>(), delayed = Promise.withResolvers<Response>();
  h.setEnroll(async () => { waiting.resolve(); return delayed.promise; });
  const old = h.client.reapprove('another-code', 'phone'); await waiting.promise;
  await h.client.logout(false); delayed.resolve(Response.json(grant()));
  await assert.rejects(old, { code: 'superseded' });
  assert.equal(h.stats().installs, 0); assert.equal(h.client.reapprovalOrigin, undefined);
});

test('missing native scope cannot open a repair against an unverified origin', async () => {
  const h = fixture(); h.setScope(undefined);
  await assert.rejects(h.client.restore(), { code: 'storage' });
  await assert.rejects(h.client.reapprove('fresh-code', 'phone'), { code: 'approval_required' });
  assert.deepEqual(h.requests, []);
});
