export type ProgressKind = 'books' | 'episodes' | 'rss';
export interface ProgressEntity { kind: ProgressKind; id: string }
export interface ListeningScope {
  origin: string; serverId: string; libraryId: string; principalId: string; deviceSessionId: string;
}
export function listeningScopeKey(scope?: ListeningScope) {
  return scope ? JSON.stringify([scope.origin, scope.serverId, scope.libraryId, scope.principalId, scope.deviceSessionId]) : '';
}
export interface ProgressPoint {
  revision: number; epoch: number; partId: string | null; positionMs: number; completed: boolean;
}
export type ProgressAction = 'advance' | 'seek' | 'restart' | 'complete' | 'reopen';
export interface ProgressIntent { action: ProgressAction; partId: string; positionMs: number }
export interface ProgressWrite extends ProgressIntent {
  operationId: string; playbackSessionId: string; deviceSequence: number; baseRevision: number; epoch: number;
}
export type ProgressResult = { kind: 'accepted'; point: ProgressPoint } | { kind: 'conflict'; current: ProgressPoint };
export interface ProgressApi {
  currentScope(): ListeningScope | undefined | Promise<ListeningScope | undefined>;
  get(entity: ProgressEntity): Promise<ProgressPoint>;
  post(entity: ProgressEntity, write: ProgressWrite): Promise<ProgressResult>;
}
export const EMPTY_PROGRESS: ProgressPoint = Object.freeze({ revision: 0, epoch: 0, partId: null, positionMs: 0, completed: false });
export const PROGRESS_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validEntity(entity: ProgressEntity): boolean {
  return ['books', 'episodes', 'rss'].includes(entity.kind) && PROGRESS_UUID.test(entity.id);
}
export function progressPoint(value: unknown): ProgressPoint {
  const point = value as ProgressPoint | null;
  if (!point || typeof point !== 'object' || !Number.isSafeInteger(point.revision) || point.revision < 0 ||
    !Number.isSafeInteger(point.epoch) || point.epoch < 0 || !Number.isSafeInteger(point.positionMs) || point.positionMs < 0 ||
    typeof point.completed !== 'boolean' || (point.partId !== null && (typeof point.partId !== 'string' || !PROGRESS_UUID.test(point.partId)))) {
    throw new Error('invalid_progress');
  }
  return { revision: point.revision, epoch: point.epoch, partId: point.partId, positionMs: point.positionMs, completed: point.completed };
}
export function validIntent(intent: ProgressIntent): boolean {
  return ['advance', 'seek', 'restart', 'complete', 'reopen'].includes(intent.action) &&
    PROGRESS_UUID.test(intent.partId) && Number.isSafeInteger(intent.positionMs) && intent.positionMs >= 0 &&
    (intent.action !== 'restart' || intent.positionMs === 0);
}
export function validWrite(write: ProgressWrite): boolean {
  return validIntent(write) && PROGRESS_UUID.test(write.operationId) && PROGRESS_UUID.test(write.playbackSessionId) &&
    Number.isSafeInteger(write.deviceSequence) && write.deviceSequence > 0 && Number.isSafeInteger(write.baseRevision) &&
    write.baseRevision >= 0 && Number.isSafeInteger(write.epoch) && write.epoch >= 0;
}
