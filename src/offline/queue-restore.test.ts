import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createPlaybackController, type NativePlaybackDriver, type NativePlaybackStatus } from '../playback/controller';
import { SessionClient, SessionError } from '../session/client';
import * as queueModel from './queue-model';

test('retry resolves the original streamed queue after a temporary batch lookup failure', async () => {
  const origin = 'https://cadence.example';
  const ids = Array.from({ length: 8 }, (_, i) => '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'));
  const saved = queueModel.parseJournal({ items: ids.map(id => ({ id, kind: 'track', trackId: id, mediaKind: 'music' })),
    index: 3, positionSeconds: 49.25, rate: 1.25, repeat: 'all', shuffle: true, skipBackwardSeconds: 15, skipForwardSeconds: 30 });
  let batches = 0;
  const json = (body: unknown, status = 200) => Response.json(body, {status});
  const session = new SessionClient(async raw => {
    const url = new URL(raw);
    if (url.pathname.endsWith('/capabilities')) return json({ apiVersion: 1, serverId: 'test-server', name: 'Test library',
      mediaTypes: ['music'], capabilities: ['device-sessions', 'track-batch-resolution'] });
    if (url.pathname.endsWith('/sessions/enroll')) return json({tokenType: 'Bearer', accessToken: 'test-access',
      refreshToken: 'test-refresh', accessExpiresUtc: new Date(Date.now() + 900000).toISOString(),
      refreshExpiresUtc: new Date(Date.now() + 86400000).toISOString(),
      sessionId: 'test-session', serverId: 'test-server', principalId: 'test-owner', libraryId: 'test-library'});
    assert.ok(url.pathname.endsWith('/tracks/resolve'));
    assert.deepEqual(url.searchParams.getAll('id'), ids);
    if (++batches === 1) return json({}, 503);
    return json([...ids].reverse().map(id => ({id, title: id, available: true, durationMs: 200000})));
  }, {read: async () => null, write: async () => {}, clear: async () => {}});
  await session.connect(origin);
  await session.enroll('synthetic-code', 'Test phone');
  let installs = 0;
  let status: (event: NativePlaybackStatus) => void;
  const driver = {
    async initialize() {}, stop() {},
    subscribe(listener) { status = listener; return () => {}; },
    setQueue(_items, index, positionSeconds, controls) {
      installs++;
      setImmediate(() => status({index, positionSeconds: positionSeconds ?? 0, durationSeconds: 200,
        playing: false, buffering: false, loaded: true, controls: controls && {...controls, sleep: {mode: 'off'}}}));
    },
  } satisfies Pick<NativePlaybackDriver, 'initialize' | 'stop' | 'subscribe' | 'setQueue'>;
  const playback = createPlaybackController(driver as NativePlaybackDriver);
  const imports: Record<string, unknown> = {
    '../session/native': {session}, '../session/client': {SessionError}, '../playback': {playback}, './queue-model': queueModel,
    './queue-journal': {readQueueJournal: async () => saved}, './native': {}, '../session/spoken': {},
    '../listening/book-timeline': {}, '../listening/book-cache-native': {},
  };
  const module = {exports: {} as typeof import('./queue-restore')};
  const code = ts.transpileModule(readFileSync(new URL('./queue-restore.ts', import.meta.url), 'utf8'),
    { compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022} }).outputText;
  runInNewContext(code, {module, exports: module.exports, require: (name: string) => imports[name]});
  const retry = () => module.exports.restoreQueueJournal(() => true);
  await assert.rejects(retry(), (error: unknown) => error instanceof SessionError && error.code === 'network');
  assert.equal(installs, 0);
  assert.equal(await retry(), true);
  assert.equal(batches, 2);
  assert.equal(installs, 1);
  const snapshot = playback.getSnapshot();
  assert.deepEqual(Array.from(snapshot.queue, item => item.id), ids);
  assert.deepEqual([snapshot.status, snapshot.index, snapshot.positionSeconds], ['paused', 3, 49.25]);
  assert.equal(snapshot.controls?.repeat, 'all');
  assert.equal(snapshot.controls?.shuffle, true);
});
