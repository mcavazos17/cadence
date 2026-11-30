import { EMPTY_PROGRESS, PROGRESS_UUID, progressPoint, validEntity, validIntent, validWrite,
  type ListeningScope, type ProgressApi, type ProgressEntity, type ProgressIntent, type ProgressPoint, type ProgressWrite } from './types';
import { parseNativeCheckpoint, parseNativeContext, type NativeProgressCheckpoint, type NativeProgressContext } from './native-checkpoint';

export interface ListeningStorage { read(key: string): Promise<string | null>; write(key: string, value: string): Promise<void> }
interface Pending { write: ProgressWrite; attempted: boolean }
interface State {
  version: 1; entity: ProgressEntity; acknowledged: ProgressPoint; pending: Pending[];
  playbackSessionId: string; nextSequence: number;
  native?: { context: NativeProgressContext; importedSequence: number };
  conflict?: { current: ProgressPoint; operationId: string }; lastError?: string;
}
export interface ListeningSnapshot {
  acknowledged: ProgressPoint;
  local: ProgressPoint;
  pending: readonly ProgressWrite[];
  playbackSessionId: string;
  nativeContext?: NativeProgressContext;
  conflict?: { current: ProgressPoint; operationId: string };
  status: 'local' | 'synced' | 'pending' | 'conflict' | 'error';
  lastError?: string;
}
export type ConflictResolution = { choice: 'keep-remote' } | { choice: 'apply-local'; intent: ProgressIntent };
export class ListeningError extends Error {
  constructor(readonly code: string) { super(`Listening state: ${code}`); this.name = 'ListeningError'; }
}
const MAX_PENDING = 128;
const MAX_BYTES = 96 * 1024;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const scopeKey = (scope: ListeningScope | undefined) => scope ? JSON.stringify([
  scope.origin, scope.serverId, scope.libraryId, scope.principalId, scope.deviceSessionId,
]) : '';
const keyOf = (entity: ProgressEntity) => `${entity.kind}.${entity.id.toLowerCase()}`;
function projected(state: State): ProgressPoint {
  const last = state.pending.at(-1)?.write;
  return last ? { revision: last.baseRevision + 1, epoch: last.epoch + (['restart', 'reopen'].includes(last.action) ? 1 : 0),
    partId: last.partId, positionMs: last.positionMs, completed: last.action === 'complete' } : state.acknowledged;
}

/** One serialized journal per server/library/principal/device. HTTP runs outside the disk-write lock. */
export class ListeningJournal {
  private readonly scopeId: string;
  private readonly storagePrefix: string;
  private tail: Promise<void> = Promise.resolve();
  private readonly states = new Map<string, State>();
  private readonly views = new Map<string, ListeningSnapshot>();
  private readonly pumps = new Map<string, Promise<ListeningSnapshot>>();
  private readonly listeners = new Set<() => void>();
  constructor(readonly scope: ListeningScope, private readonly api: ProgressApi,
    private readonly storage: ListeningStorage, private readonly newId: () => string) {
    this.scopeId = scopeKey(scope);
    // Collision-free canonical encoding; keys contain no access/refresh credential.
    this.storagePrefix = 'cadence.listening.v1.' + [...new TextEncoder().encode(this.scopeId)]
      .map(byte => byte.toString(16).padStart(2, '0')).join('') + '.';
  }
  private async check() { if (scopeKey(await this.api.currentScope()) !== this.scopeId) throw new ListeningError('superseded'); }
  private id(): string {
    const value = this.newId();
    if (!PROGRESS_UUID.test(value)) throw new ListeningError('invalid_id');
    return value;
  }
  private serial<T>(action: () => Promise<T>): Promise<T> {
    const result = this.tail.catch(() => undefined).then(async () => { await this.check(); return action(); });
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
  private publish(key: string, state: State) {
    this.states.set(key, state);
    const snapshot: ListeningSnapshot = {
      acknowledged: Object.freeze(copy(state.acknowledged)), local: Object.freeze(copy(projected(state))),
      pending: Object.freeze(state.pending.map(item => Object.freeze(copy(item.write)))), playbackSessionId: state.playbackSessionId,
      nativeContext: state.native ? Object.freeze(copy(state.native.context)) : undefined,
      conflict: state.conflict ? Object.freeze(copy(state.conflict)) : undefined,
      status: state.conflict ? 'conflict' : state.lastError ? 'error' : state.pending.length ? 'pending'
        : state.acknowledged.revision ? 'synced' : 'local', lastError: state.lastError,
    };
    this.views.set(key, Object.freeze(snapshot));
    for (const listener of this.listeners) { try { listener(); } catch { /* UI observers cannot undo a durable commit. */ } }
  }
  private advanceNativeAnchor(state: State, point = projected(state)) {
    const anchor = state.native?.context;
    if (anchor && point.revision >= anchor.baseRevision && point.epoch >= anchor.epoch) {
      anchor.baseRevision = point.revision; anchor.epoch = point.epoch;
    }
  }
  private async state(entity: ProgressEntity): Promise<State> {
    if (!validEntity(entity)) throw new ListeningError('invalid_entity');
    const key = keyOf(entity);
    const existing = this.states.get(key);
    if (existing) return existing;
    let raw: string | null;
    try { raw = await this.storage.read(this.storagePrefix + key); } catch { throw new ListeningError('storage'); }
    await this.check();
    let state: State;
    try {
      if (raw) {
        if (raw.length > MAX_BYTES) throw 0;
        state = JSON.parse(raw) as State;
        if (state.version !== 1 || keyOf(state.entity) !== key || !PROGRESS_UUID.test(state.playbackSessionId) ||
          !Number.isSafeInteger(state.nextSequence) || state.nextSequence < 0 || !Array.isArray(state.pending) || state.pending.length > MAX_PENDING ||
          state.pending.some(item => !validWrite(item.write) || typeof item.attempted !== 'boolean')) throw 0;
        state.acknowledged = progressPoint(state.acknowledged);
        if (state.native) {
          state.native.context = parseNativeContext(state.native.context);
          if (keyOf(state.native.context.entity) !== key || state.native.context.playbackSessionId !== state.playbackSessionId ||
            !Number.isSafeInteger(state.native.importedSequence) || state.native.importedSequence < 0) throw 0;
        }
        if (state.conflict) {
          state.conflict.current = progressPoint(state.conflict.current);
          if (!state.pending.some(item => item.write.operationId === state.conflict!.operationId)) throw 0;
        }
      } else state = { version: 1, entity: copy(entity), acknowledged: copy(EMPTY_PROGRESS), pending: [], playbackSessionId: this.id(), nextSequence: 0 };
    } catch { throw new ListeningError('journal_corrupt'); }
    this.publish(key, state);
    return state;
  }
  private async commit(state: State): Promise<void> {
    await this.check();
    const raw = JSON.stringify(state);
    if (raw.length > MAX_BYTES) throw new ListeningError('journal_full');
    try { await this.storage.write(this.storagePrefix + keyOf(state.entity), raw); }
    catch { throw new ListeningError('storage'); }
    await this.check();
    this.publish(keyOf(state.entity), state);
  }
  getSnapshot(entity: ProgressEntity): ListeningSnapshot | undefined { return this.views.get(keyOf(entity)); }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  load(entity: ProgressEntity): Promise<ListeningSnapshot> {
    entity = { kind: entity.kind, id: entity.id.toLowerCase() };
    return this.serial(async () => { await this.state(entity); return this.views.get(keyOf(entity))!; });
  }
  async refresh(entity: ProgressEntity): Promise<ListeningSnapshot> {
    entity = { kind: entity.kind, id: entity.id.toLowerCase() };
    await this.load(entity);
    await this.check();
    const remote = progressPoint(await this.api.get(entity));
    return this.serial(async () => {
      const state = copy(await this.state(entity));
      if (remote.revision < state.acknowledged.revision) throw new ListeningError('server_progress_rewound');
      if (!state.lastError && JSON.stringify(remote) === JSON.stringify(state.acknowledged)) return this.views.get(keyOf(entity))!;
      state.acknowledged = remote;
      delete state.lastError;
      // Pending payloads keep their original CAS revision/epoch, even after a newer GET.
      await this.commit(state);
      return this.views.get(keyOf(entity))!;
    });
  }
  beginPlayback(entity: ProgressEntity): Promise<string> {
    entity = { kind: entity.kind, id: entity.id.toLowerCase() };
    return this.serial(async () => {
      const state = copy(await this.state(entity));
      state.playbackSessionId = this.id(); state.nextSequence = 0;
      delete state.native;
      await this.commit(state);
      return state.playbackSessionId;
    });
  }
  /** Register before playback. A replacement lane/binding rejects an older queue's checkpoint. */
  bindNative(entity: ProgressEntity, partIds: readonly string[], lastPartId: string, start?: ProgressIntent | (() => ProgressIntent),
    queueReady?: Promise<void>): Promise<NativeProgressContext> {
    entity = { kind: entity.kind, id: entity.id.toLowerCase() };
    partIds = [...partIds];
    if (start && typeof start !== 'function') start = { ...start };
    return this.serial(async () => {
      const state = copy(await this.state(entity));
      // Commit the new lane, its first position and the checkpoint binding together before Play.
      if (queueReady) await queueReady;
      if (start) {
        if (state.conflict) throw new ListeningError('conflict_requires_choice');
        state.playbackSessionId = this.id();
        state.nextSequence = 0;
        delete state.native;
        this.append(state, typeof start === 'function' ? start() : start);
        delete state.lastError;
      }
      const base = projected(state);
      const context = parseNativeContext({ bindingId: this.id(), entity, playbackSessionId: state.playbackSessionId,
        baseRevision: base.revision, epoch: base.epoch, partIds, lastPartId });
      state.native = { context, importedSequence: 0 };
      await this.commit(state);
      return copy(context);
    });
  }
  /** Import the native checkpoint before refreshing remote state or replacing the saved queue. */
  importNativeCheckpoint(raw: NativeProgressCheckpoint): Promise<ListeningSnapshot> {
    const checkpoint = parseNativeCheckpoint(raw), entity = checkpoint.entity;
    return this.serial(async () => {
      const state = copy(await this.state(entity));
      const binding = state.native;
      if (!binding || binding.context.bindingId !== checkpoint.bindingId || state.playbackSessionId !== checkpoint.playbackSessionId ||
        binding.context.lastPartId !== checkpoint.lastPartId || JSON.stringify(binding.context.partIds) !== JSON.stringify(checkpoint.partIds) ||
        checkpoint.sequence <= binding.importedSequence) return this.views.get(keyOf(entity))!;
      const local = projected(state);
      if (local.partId !== checkpoint.partId || local.positionMs !== checkpoint.positionMs) {
        if (state.pending.length >= MAX_PENDING || !Number.isSafeInteger(state.nextSequence + 1)) throw new ListeningError('journal_full');
        // Preserve the exact captured revision/epoch. Even a newer GET or an in-flight
        // acknowledgment cannot silently turn this into an overwrite of another device.
        state.pending.push({ attempted: false, write: { operationId: this.id(), playbackSessionId: checkpoint.playbackSessionId,
          deviceSequence: ++state.nextSequence, baseRevision: checkpoint.baseRevision, epoch: checkpoint.epoch,
          action: 'seek', partId: checkpoint.partId, positionMs: checkpoint.positionMs } });
        this.advanceNativeAnchor(state);
      }
      binding.importedSequence = checkpoint.sequence;
      delete state.lastError;
      await this.commit(state);
      return this.views.get(keyOf(entity))!;
    });
  }
  private append(state: State, intent: ProgressIntent) {
    if (!validIntent(intent)) throw new ListeningError('invalid_intent');
    const tail = state.pending.at(-1);
    if (intent.action === 'advance' && tail && !tail.attempted && tail.write.action === 'advance' &&
      tail.write.playbackSessionId === state.playbackSessionId && tail.write.partId === intent.partId && intent.positionMs >= tail.write.positionMs) {
      tail.write.positionMs = intent.positionMs; // Never change a payload that might have reached the server.
      return;
    }
    if (state.pending.length >= MAX_PENDING || !Number.isSafeInteger(state.nextSequence + 1)) throw new ListeningError('journal_full');
    // A remote refresh can discover another device's point while the old player
    // still exists. That GET must not rebase this lane's next checkpoint.
    const base = !state.pending.length && state.native ? { revision: state.native.context.baseRevision, epoch: state.native.context.epoch } : projected(state);
    state.pending.push({ attempted: false, write: { operationId: this.id(), playbackSessionId: state.playbackSessionId,
      deviceSequence: ++state.nextSequence, baseRevision: base.revision, epoch: base.epoch,
      action: intent.action, partId: intent.partId, positionMs: intent.positionMs } });
  }
  record(entity: ProgressEntity, intent: ProgressIntent): Promise<ListeningSnapshot> {
    entity = { kind: entity.kind, id: entity.id.toLowerCase() };
    intent = { action: intent.action, partId: intent.partId, positionMs: intent.positionMs };
    return this.serial(async () => {
      const state = copy(await this.state(entity));
      if (state.conflict) throw new ListeningError('conflict_requires_choice');
      this.append(state, intent); delete state.lastError;
      this.advanceNativeAnchor(state);
      if (intent.action === 'complete' || intent.action === 'restart' || intent.action === 'reopen') delete state.native;
      await this.commit(state);
      return this.views.get(keyOf(entity))!;
    });
  }
  flush(entity: ProgressEntity): Promise<ListeningSnapshot> {
    entity = { kind: entity.kind, id: entity.id.toLowerCase() };
    const key = keyOf(entity);
    const existing = this.pumps.get(key);
    if (existing) return existing;
    const pending = this.pump(entity);
    this.pumps.set(key, pending);
    void pending.finally(() => { if (this.pumps.get(key) === pending) this.pumps.delete(key); }).catch(() => undefined);
    return pending;
  }
  private async pump(entity: ProgressEntity): Promise<ListeningSnapshot> {
    await this.load(entity);
    for (let count = 0; count < MAX_PENDING; count++) {
      const operation = await this.serial(async () => {
        const state = copy(await this.state(entity));
        if (state.conflict || !state.pending.length) return undefined;
        const first = state.pending[0]!;
        if (!first.attempted) { first.attempted = true; await this.commit(state); }
        return copy(first.write);
      });
      if (!operation) break;
      try {
        await this.check();
        const result = await this.api.post(entity, operation);
        await this.serial(async () => {
          const state = copy(await this.state(entity));
          if (state.pending[0]?.write.operationId !== operation.operationId) throw new ListeningError('superseded');
          if (result.kind === 'conflict') {
            state.acknowledged = progressPoint(result.current);
            state.conflict = { current: state.acknowledged, operationId: operation.operationId };
          } else {
            const point = progressPoint(result.point);
            const expectedEpoch = operation.epoch + (['restart', 'reopen'].includes(operation.action) ? 1 : 0);
            // The server can normalize decoder EOF overshoot to its exact catalog
            // duration. Receipt identity remains the original immutable request.
            const eofNormalization = operation.positionMs - point.positionMs;
            if (point.revision !== operation.baseRevision + 1 || point.epoch !== expectedEpoch ||
              point.partId !== operation.partId || eofNormalization < 0 || eofNormalization > 250 || point.completed !== (operation.action === 'complete')) {
              throw new ListeningError('invalid_acknowledgment');
            }
            if (point.revision >= state.acknowledged.revision) state.acknowledged = point;
            state.pending.shift();
            this.advanceNativeAnchor(state, state.pending.length ? projected(state) : point);
          }
          delete state.lastError;
          await this.commit(state);
        });
      } catch (error) {
        if (error instanceof ListeningError && ['superseded', 'storage'].includes(error.code)) throw error;
        await this.serial(async () => {
          const state = copy(await this.state(entity));
          const code = (error as { code?: unknown } | null)?.code;
          state.lastError = typeof code === 'string' && /^[a-z_]{1,40}$/.test(code) ? code : 'network';
          await this.commit(state);
        });
        break; // A later explicit flush may retry the identical durable operation.
      }
    }
    return this.views.get(keyOf(entity))!;
  }
  resolveConflict(entity: ProgressEntity, choice: ConflictResolution): Promise<ListeningSnapshot> {
    entity = { kind: entity.kind, id: entity.id.toLowerCase() };
    choice = choice.choice === 'apply-local' ? { choice: 'apply-local', intent: { ...choice.intent } } : { choice: choice.choice };
    return this.serial(async () => {
      const state = copy(await this.state(entity));
      if (!state.conflict) throw new ListeningError('no_conflict');
      state.acknowledged = state.conflict.current;
      state.pending = []; delete state.conflict; delete state.lastError;
      delete state.native;
      if (choice.choice === 'apply-local') this.append(state, choice.intent);
      else if (choice.choice !== 'keep-remote') throw new ListeningError('invalid_choice');
      await this.commit(state);
      return this.views.get(keyOf(entity))!;
    });
  }
}
