import { PROGRESS_UUID, validEntity, type ProgressEntity } from './types';

/** ID-only link between the existing native queue and its durable listening lane. */
export interface NativeProgressContext {
  bindingId: string;
  entity: ProgressEntity;
  playbackSessionId: string;
  baseRevision: number;
  epoch: number;
  partIds: readonly string[];
  /** The real final part, which may lie beyond this bounded queue window. */
  lastPartId: string;
}
export interface NativeProgressCheckpoint extends NativeProgressContext {
  sequence: number;
  partId: string;
  positionMs: number;
  /** Import restores an exact position; it never infers completion or a new epoch. */
  action: 'seek';
}
const integer = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const identifier = (value: unknown): value is string => typeof value === 'string' && PROGRESS_UUID.test(value);
export function parseNativeContext(raw: unknown): NativeProgressContext {
  const value = raw as NativeProgressContext | null;
  if (!value || typeof value !== 'object' || !identifier(value.bindingId) || !identifier(value.playbackSessionId) ||
    !value.entity || !validEntity(value.entity) || !integer(value.baseRevision) || !integer(value.epoch) ||
    !Array.isArray(value.partIds) || value.partIds.length < 1 || value.partIds.length > 100 ||
    value.partIds.some(id => !identifier(id)) || new Set(value.partIds).size !== value.partIds.length || !identifier(value.lastPartId)) {
    throw new Error('invalid_native_checkpoint');
  }
  return { bindingId: value.bindingId, entity: { kind: value.entity.kind, id: value.entity.id.toLowerCase() },
    playbackSessionId: value.playbackSessionId, baseRevision: value.baseRevision, epoch: value.epoch,
    partIds: [...value.partIds], lastPartId: value.lastPartId };
}
export function parseNativeCheckpoint(raw: unknown): NativeProgressCheckpoint {
  const context = parseNativeContext(raw), value = raw as NativeProgressCheckpoint;
  if (!integer(value.sequence, 1) || !identifier(value.partId) || !context.partIds.includes(value.partId) ||
    !integer(value.positionMs) || value.positionMs > 31_536_000_000 || value.action !== 'seek') throw new Error('invalid_native_checkpoint');
  return { ...context, sequence: value.sequence, partId: value.partId, positionMs: value.positionMs, action: 'seek' };
}
