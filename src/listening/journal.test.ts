import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ListeningJournal, type ListeningStorage } from './journal';
import { EMPTY_PROGRESS, type ListeningScope, type ProgressApi, type ProgressEntity, type ProgressPoint, type ProgressWrite } from './types';
import type { NativeProgressContext, NativeProgressCheckpoint } from './native-checkpoint';

const entity: ProgressEntity = { kind: 'books', id: '11111111-1111-1111-1111-111111111111' };
const part = '22222222-2222-2222-2222-222222222222';
const scope: ListeningScope = { origin: 'https://a.example', serverId: 'server', libraryId: 'library', principalId: 'owner', deviceSessionId: 'device-a' };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function fixture() {
  let identity: ListeningScope | undefined = scope;
  let counter = 0;
  let point = clone(EMPTY_PROGRESS);
  let failWrite = false;
  const values = new Map<string, string>();
  const writes: string[] = [];
  const requests: ProgressWrite[] = [];
  const receipts = new Map<string, ProgressPoint>();
  const store: ListeningStorage = {
    async read(key) { return values.get(key) ?? null; },
    async write(key, value) { if (failWrite) throw new Error('storage'); values.set(key, value); writes.push(value); },
  };
  const api: ProgressApi = {
    currentScope: () => identity,
    async get() { return clone(point); },
    async post(_entity, write) {
      requests.push(clone(write));
      assert.ok([...values.values()].some(raw => raw.includes(write.operationId) && raw.includes('"attempted":true')), 'journal must commit before POST');
      const receipt = receipts.get(write.operationId);
      if (receipt) return { kind: 'accepted', point: clone(receipt) };
      if (point.revision !== write.baseRevision || point.epoch !== write.epoch) return { kind: 'conflict', current: clone(point) };
      point = { revision: point.revision + 1, epoch: point.epoch + (['restart', 'reopen'].includes(write.action) ? 1 : 0),
        partId: write.partId, positionMs: write.positionMs, completed: write.action === 'complete' };
      receipts.set(write.operationId, clone(point));
      return { kind: 'accepted', point: clone(point) };
    },
  };
  const id = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;
  const create = (value = identity!) => new ListeningJournal(value, api, store, id);
  return { create, api, store, values, writes, requests, receipts,
    identity: (value: ListeningScope | undefined) => { identity = value; },
    remote: (value: ProgressPoint) => { point = value; },
    failStorage: (value: boolean) => { failWrite = value; } };
}
const advance = (positionMs: number) => ({ action: 'advance' as const, partId: part, positionMs });

test('starting playback saves the first position and its native binding in one durable write', async () => {
  const f = fixture(), journal = f.create();
  await journal.refresh(entity);
  assert.equal(f.writes.length, 0);
  const bound = await journal.bindNative(entity, [part], part, advance(1500));
  assert.equal(f.writes.length, 1);
  const restored = await f.create().load(entity);
  assert.equal(restored.local.positionMs, 1500);
  assert.equal(restored.pending[0]!.playbackSessionId, bound.playbackSessionId);
  assert.equal(restored.nativeContext?.bindingId, bound.bindingId);
  assert.equal(restored.nativeContext?.baseRevision, restored.local.revision);
  f.failStorage(true);
  await assert.rejects(journal.bindNative(entity, [part], part, advance(3500)));
  assert.equal(journal.getSnapshot(entity)?.local.positionMs, 1500);
  assert.equal(journal.getSnapshot(entity)?.nativeContext?.bindingId, bound.bindingId);
});

test('native setup or account replacement before readiness cannot commit a new listening lane', async () => {
  const f = fixture(), journal = f.create();
  await journal.record(entity, advance(900));
  const original = journal.getSnapshot(entity)!;
  let rejectQueue!: (error: Error) => void, ready!: () => void;
  const failedQueue = new Promise<void>((_, reject) => { rejectQueue = reject; });
  const failed = journal.bindNative(entity, [part], part, advance(5000), failedQueue);
  await new Promise(resolve => setImmediate(resolve));
  rejectQueue(new Error('Queue rejected'));
  await assert.rejects(failed, /Queue rejected/);
  assert.equal(f.writes.length, 1);
  assert.equal(journal.getSnapshot(entity)!.playbackSessionId, original.playbackSessionId);
  const delayed = new Promise<void>(resolve => { ready = resolve; });
  const changed = journal.bindNative(entity, [part], part, advance(7000), delayed);
  await new Promise(resolve => setImmediate(resolve));
  f.identity(undefined); ready();
  await assert.rejects(changed, /superseded/);
  assert.equal(f.writes.length, 1);
});

test('updates commit before HTTP and unsent forward checkpoints coalesce without automatic completion', async () => {
  const f = fixture(); const journal = f.create();
  await journal.record(entity, advance(10));
  await journal.record(entity, advance(30));
  assert.equal(f.requests.length, 0);
  assert.equal(journal.getSnapshot(entity)!.pending.length, 1);
  const result = await journal.flush(entity);
  assert.equal(f.requests.length, 1);
  assert.equal(result.acknowledged.positionMs, 30);
  assert.equal(result.acknowledged.completed, false);
  assert.equal(result.pending.length, 0);
});

test('lost response restarts with the identical operation, while later progress gets a different payload', async () => {
  const f = fixture(); let journal = f.create();
  const post = f.api.post;
  let lost = true;
  f.api.post = async (entity, write) => {
    const result = await post(entity, write);
    if (lost) { lost = false; throw new Error('lost response'); }
    return result;
  };
  await journal.record(entity, advance(10)); await journal.flush(entity);
  const first = clone(f.requests[0]!);
  journal = f.create(); await journal.load(entity);
  await journal.record(entity, advance(25));
  assert.equal(journal.getSnapshot(entity)!.pending.length, 2);
  await journal.flush(entity);
  assert.deepEqual(f.requests[1], first);
  assert.notEqual(f.requests[2]!.operationId, first.operationId);
  assert.equal(f.receipts.size, 2);
  assert.equal(journal.getSnapshot(entity)!.acknowledged.positionMs, 25);
});

test('newer remote progress never rebases pending work; conflict keeps the alternate until explicit choice', async () => {
  const f = fixture(); const journal = f.create();
  await journal.record(entity, advance(20));
  const original = clone(journal.getSnapshot(entity)!.pending[0]!);
  f.remote({ revision: 7, epoch: 2, partId: part, positionMs: 90, completed: false });
  await journal.refresh(entity);
  assert.equal(journal.getSnapshot(entity)!.pending[0]!.baseRevision, 0);
  await journal.flush(entity);
  const conflict = journal.getSnapshot(entity)!;
  assert.equal(conflict.status, 'conflict'); assert.deepEqual(conflict.pending[0], original);
  assert.equal(conflict.local.positionMs, 20); assert.equal(conflict.acknowledged.positionMs, 90);
  await assert.rejects(journal.record(entity, advance(30)), { code: 'conflict_requires_choice' });
  await journal.resolveConflict(entity, { choice: 'apply-local', intent: { action: 'seek', partId: part, positionMs: 20 } });
  const replacement = journal.getSnapshot(entity)!.pending[0]!;
  assert.notEqual(replacement.operationId, original.operationId);
  assert.equal(replacement.baseRevision, 7); assert.equal(replacement.epoch, 2);
  await journal.flush(entity);
  assert.equal(journal.getSnapshot(entity)!.acknowledged.revision, 8);
});

test('keeping the server point discards the alternate only after the explicit durable choice', async () => {
  const f = fixture(); const journal = f.create();
  await journal.record(entity, advance(20));
  f.remote({ revision: 1, epoch: 0, partId: part, positionMs: 80, completed: false });
  await journal.flush(entity);
  await journal.resolveConflict(entity, { choice: 'keep-remote' });
  assert.equal(journal.getSnapshot(entity)!.local.positionMs, 80);
  assert.equal(journal.getSnapshot(entity)!.pending.length, 0);
  await journal.flush(entity); assert.equal(f.requests.length, 1);
});

test('failed acknowledgment persistence retries the same receipt after process recreation', async () => {
  const f = fixture(); const journal = f.create(); const post = f.api.post;
  f.api.post = async (entity, write) => { const result = await post(entity, write); f.failStorage(true); return result; };
  await journal.record(entity, advance(20));
  await assert.rejects(journal.flush(entity), { code: 'storage' });
  f.failStorage(false); f.api.post = post;
  const restored = f.create(); await restored.flush(entity);
  assert.deepEqual(f.requests[1], f.requests[0]);
  assert.equal(f.receipts.size, 1); assert.equal(restored.getSnapshot(entity)!.pending.length, 0);
});

test('logout during HTTP prevents a late acknowledgment from entering a replacement account', async () => {
  const f = fixture(); const journal = f.create(); const post = f.api.post;
  let started!: () => void; const entered = new Promise<void>(resolve => { started = resolve; });
  let finish!: () => void; const release = new Promise<void>(resolve => { finish = resolve; });
  f.api.post = async (entity, write) => { started(); await release; return post(entity, write); };
  await journal.record(entity, advance(10));
  const pending = journal.flush(entity); await entered;
  f.identity(undefined); finish();
  await assert.rejects(pending, { code: 'superseded' });
  const other = { ...scope, principalId: 'another-owner' }; f.identity(other);
  const replacement = f.create(other); await replacement.load(entity);
  assert.equal(replacement.getSnapshot(entity)!.pending.length, 0);
  assert.equal(replacement.getSnapshot(entity)!.acknowledged.revision, 0);
});

test('new playback lanes retain prior pending work and use their own monotonic device sequence', async () => {
  const f = fixture(); const journal = f.create();
  await journal.record(entity, { action: 'seek', partId: part, positionMs: 10 });
  await journal.record(entity, { action: 'seek', partId: part, positionMs: 20 });
  await journal.beginPlayback(entity);
  await journal.record(entity, advance(30));
  const pending = journal.getSnapshot(entity)!.pending;
  assert.deepEqual(pending.map(write => write.deviceSequence), [1, 2, 1]);
  assert.notEqual(pending[1]!.playbackSessionId, pending[2]!.playbackSessionId);
  assert.deepEqual(pending.map(write => write.baseRevision), [0, 1, 2]);
  await journal.flush(entity); assert.equal(journal.getSnapshot(entity)!.acknowledged.revision, 3);
});

test('completion is explicit and a later reopen advances the listening epoch', async () => {
  const f = fixture(); const journal = f.create();
  await journal.record(entity, { action: 'complete', partId: part, positionMs: 100 });
  await journal.flush(entity); assert.equal(journal.getSnapshot(entity)!.acknowledged.completed, true);
  await journal.record(entity, { action: 'reopen', partId: part, positionMs: 50 });
  await journal.flush(entity);
  assert.equal(journal.getSnapshot(entity)!.acknowledged.epoch, 1);
  assert.equal(journal.getSnapshot(entity)!.acknowledged.completed, false);
});

test('corruption and write failure never erase a pending journal or send an uncommitted update', async () => {
  const f = fixture(); const journal = f.create();
  f.failStorage(true);
  await assert.rejects(journal.record(entity, advance(10)), { code: 'storage' });
  assert.equal(f.requests.length, 0);
  f.failStorage(false); await journal.record(entity, advance(10));
  const key = [...f.values.keys()][0]!; f.values.set(key, '{broken');
  await assert.rejects(f.create().load(entity), { code: 'journal_corrupt' });
  assert.equal(f.values.get(key), '{broken');
});

test('a full journal rejects new work without silently dropping older operations', async () => {
  const f = fixture(); const journal = f.create();
  for (let positionMs = 0; positionMs < 128; positionMs++) await journal.record(entity, { action: 'seek', partId: part, positionMs });
  await assert.rejects(journal.record(entity, { action: 'seek', partId: part, positionMs: 129 }), { code: 'journal_full' });
  assert.equal(journal.getSnapshot(entity)!.pending.length, 128);
  assert.equal(journal.getSnapshot(entity)!.local.positionMs, 127);
});

const captured = (context: NativeProgressContext, positionMs: number, sequence = 1): NativeProgressCheckpoint => ({
  ...context, partId: part, positionMs, sequence, action: 'seek',
});
async function bound(f: ReturnType<typeof fixture>) {
  const journal = f.create();
  await journal.beginPlayback(entity);
  await journal.record(entity, advance(10));
  await journal.flush(entity);
  const context = await journal.bindNative(entity, [part], part);
  return { journal, context };
}
test('cold native checkpoint commits on its original lane before HTTP and deduplicates after recreation', async () => {
  const f = fixture(); const { context } = await bound(f);
  const checkpoint = captured(context, 40000, 8);
  let journal = f.create();
  await journal.importNativeCheckpoint(checkpoint);
  assert.equal(f.requests.length, 1);
  const write = journal.getSnapshot(entity)!.pending[0]!;
  assert.equal(write.baseRevision, context.baseRevision);
  assert.equal(write.playbackSessionId, context.playbackSessionId);
  assert.equal(write.action, 'seek');
  journal = f.create(); await journal.importNativeCheckpoint(checkpoint);
  assert.deepEqual(journal.getSnapshot(entity)!.pending, [write]);
  await journal.flush(entity);
  await journal.importNativeCheckpoint(checkpoint);
  assert.equal(f.requests.length, 2);
  assert.equal(journal.getSnapshot(entity)!.acknowledged.positionMs, 40000);
  assert.equal(journal.getSnapshot(entity)!.acknowledged.completed, false);
});
test('a native checkpoint never adopts a newer remote revision, including a GET before import', async () => {
  const f = fixture(); const { context } = await bound(f);
  f.remote({ revision: 9, epoch: 2, partId: part, positionMs: 90000, completed: false });
  const journal = f.create(); await journal.refresh(entity);
  await journal.importNativeCheckpoint(captured(context, 40000));
  assert.equal(journal.getSnapshot(entity)!.pending[0]!.baseRevision, 1);
  await journal.flush(entity);
  assert.equal(journal.getSnapshot(entity)!.status, 'conflict');
  assert.equal(journal.getSnapshot(entity)!.local.positionMs, 40000);
  assert.equal(journal.getSnapshot(entity)!.conflict!.current.positionMs, 90000);
  await journal.resolveConflict(entity, { choice: 'keep-remote' });
  await journal.importNativeCheckpoint(captured(context, 45000, 2));
  assert.equal(journal.getSnapshot(entity)!.local.positionMs, 90000);
  assert.equal(journal.getSnapshot(entity)!.pending.length, 0);
});
test('a pure remote refresh cannot reanchor a still-active native lane or its following JS checkpoint', async () => {
  const f = fixture(); const { journal, context } = await bound(f);
  f.remote({ revision: 9, epoch: 2, partId: part, positionMs: 90000, completed: false });
  await journal.refresh(entity);
  assert.equal(journal.getSnapshot(entity)!.nativeContext!.baseRevision, context.baseRevision);
  assert.equal(journal.getSnapshot(entity)!.nativeContext!.epoch, context.epoch);
  await journal.importNativeCheckpoint(captured(context, 90000));
  assert.equal(journal.getSnapshot(entity)!.nativeContext!.baseRevision, context.baseRevision, 'equal positions do not adopt a newer epoch/revision');
  await journal.record(entity, advance(30000));
  assert.equal(journal.getSnapshot(entity)!.pending[0]!.baseRevision, 1);
  assert.equal(journal.getSnapshot(entity)!.pending[0]!.epoch, 0);
  await journal.flush(entity);
  assert.equal(journal.getSnapshot(entity)!.status, 'conflict');
  assert.equal(journal.getSnapshot(entity)!.local.positionMs, 30000);
  assert.equal(journal.getSnapshot(entity)!.conflict!.current.positionMs, 90000);
});
test('native import leaves an attempted lost-response payload immutable and preserves its receipt order', async () => {
  const f = fixture(); const { journal } = await bound(f);
  const post = f.api.post; let lost = true;
  f.api.post = async (entity, write) => { const result = await post(entity, write); if (lost) { lost = false; throw new Error('lost'); } return result; };
  await journal.record(entity, advance(1000)); await journal.flush(entity);
  const attempted = clone(journal.getSnapshot(entity)!.pending[0]!);
  const context = journal.getSnapshot(entity)!.nativeContext!;
  const recreated = f.create(); await recreated.importNativeCheckpoint(captured(context, 25000));
  assert.deepEqual(recreated.getSnapshot(entity)!.pending[0], attempted);
  await recreated.flush(entity);
  assert.deepEqual(f.requests[2], attempted);
  assert.equal(recreated.getSnapshot(entity)!.acknowledged.positionMs, 25000);
});
test('completion and replacement playback reject stale native lanes without reopening a completed item', async () => {
  const f = fixture(); const { journal, context } = await bound(f);
  await journal.record(entity, { action: 'complete', partId: part, positionMs: 50000 });
  await journal.flush(entity);
  await journal.importNativeCheckpoint(captured(context, 40000));
  assert.equal(journal.getSnapshot(entity)!.local.completed, true);
  await journal.beginPlayback(entity);
  await journal.record(entity, { action: 'reopen', partId: part, positionMs: 0 });
  await journal.bindNative(entity, [part], part);
  await journal.importNativeCheckpoint(captured(context, 90000, 3));
  assert.equal(journal.getSnapshot(entity)!.local.positionMs, 0);
});
test('native import is account isolated and an asynchronous scope change fences its storage acknowledgment', async () => {
  const f = fixture(); const { context } = await bound(f);
  const other = { ...scope, principalId: 'other' }; f.identity(other);
  const otherJournal = f.create(other); await otherJournal.importNativeCheckpoint(captured(context, 30000));
  assert.equal(otherJournal.getSnapshot(entity)!.pending.length, 0);
  f.identity(scope);
  const read = f.store.read;
  f.store.read = async key => { const value = await read(key); f.identity(other); return value; };
  await assert.rejects(f.create(scope).importNativeCheckpoint(captured(context, 30000)), { code: 'superseded' });
});
test('failed native import storage leaves the checkpoint retryable and sends no uncommitted progress', async () => {
  const f = fixture(); const { context } = await bound(f);
  const journal = f.create(); f.failStorage(true);
  await assert.rejects(journal.importNativeCheckpoint(captured(context, 30000)), { code: 'storage' });
  assert.equal(f.requests.length, 1);
  f.failStorage(false);
  await journal.importNativeCheckpoint(captured(context, 30000));
  assert.equal(journal.getSnapshot(entity)!.pending.length, 1);
});
test('normalized EOF receipt clears the original head after a lost ACK and permits the later queued seek', async () => {
  const f = fixture(); let point = clone(EMPTY_PROGRESS), lose = true;
  f.api.post = async (_entity, write) => {
    f.requests.push(clone(write));
    const receipt = f.receipts.get(write.operationId);
    if (receipt) return { kind: 'accepted', point: clone(receipt) };
    if (write.baseRevision !== point.revision || write.epoch !== point.epoch) return { kind: 'conflict', current: point };
    point = { revision: point.revision + 1, epoch: point.epoch, partId: write.partId,
      positionMs: write.positionMs > 7245000 && write.positionMs <= 7245250 ? 7245000 : write.positionMs, completed: write.action === 'complete' };
    f.receipts.set(write.operationId, clone(point));
    if (lose) { lose = false; throw Error('lost acknowledgment'); }
    return { kind: 'accepted', point: clone(point) };
  };
  const journal = f.create();
  await journal.record(entity, advance(7245012)); await journal.flush(entity);
  const original = clone(journal.getSnapshot(entity)!.pending[0]!);
  await journal.record(entity, { action: 'seek', partId: part, positionMs: 10000 });
  const recreated = f.create(); await recreated.flush(entity);
  assert.deepEqual(f.requests[0], original); assert.deepEqual(f.requests[1], original);
  assert.equal(f.requests[1]!.positionMs, 7245012, 'possibly-sent payload is never rewritten');
  assert.equal(f.requests[2]!.positionMs, 10000);
  assert.equal(recreated.getSnapshot(entity)!.pending.length, 0);
  assert.equal(recreated.getSnapshot(entity)!.acknowledged.positionMs, 10000);
  assert.equal(recreated.getSnapshot(entity)!.acknowledged.revision, 2);
});
test('EOF ACK allowance does not accept larger shifts or changed operation semantics', async () => {
  for (const changed of [{ positionMs: 7244750 }, { positionMs: 7245013 }, { positionMs: 7245000, completed: true },
    { positionMs: 7245000, partId: entity.id }, { positionMs: 7245000, epoch: 1 }]) {
    const f = fixture(); const journal = f.create();
    await journal.record(entity, advance(7245012));
    f.api.post = async () => ({ kind: 'accepted', point: Object.assign({ revision: 1, epoch: 0, partId: part, positionMs: 7245000, completed: false }, changed) });
    await journal.flush(entity);
    assert.equal(journal.getSnapshot(entity)!.pending.length, 1);
    assert.equal(journal.getSnapshot(entity)!.lastError, 'invalid_acknowledgment');
  }
});
