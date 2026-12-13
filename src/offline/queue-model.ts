import type { MediaQueueItem, PlaybackController, QueueItem, RepeatMode } from '../contracts/playback';
import { parseNativeCheckpoint, type NativeProgressCheckpoint } from '../listening/native-checkpoint';
import { boundedPositionMs, catalogDurationMs, MAX_POSITION_SECONDS } from '../listening/position';

export type QueueReference = { id: string; mediaKind: QueueItem['mediaKind']; durationMs?: number; durationKind?: 'exact' | 'estimate' } & (
  { kind: 'track'; trackId: string; assetId?: string } | { kind: 'episode'; episodeId: string } | { kind: 'offline'; downloadId: string });
export interface SavedQueue {
  items: readonly QueueReference[]; index: number; positionSeconds: number; rate: number; repeat: RepeatMode;
  shuffle: boolean; skipBackwardSeconds: number; skipForwardSeconds: number;
  spoken?: NativeProgressCheckpoint;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash = /^[0-9a-f]{64}$/;
function invalid(): never { throw new Error('The saved queue is invalid.'); }
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid(); return value as Record<string, unknown>; }
function identifier(value: unknown): string { if (typeof value !== 'string' || !uuid.test(value)) return invalid(); return value; }
function number(value: unknown, min: number, max: number): number { if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return invalid(); return value; }
function duration(value: unknown): number {
  const result = number(value, 0, 31536000000);
  return Number.isSafeInteger(result) ? result : invalid();
}
/** Transient bridge descriptor: deliberately omit headers, expiry, metadata and every credential. */
export function journalDescriptor(items: readonly MediaQueueItem[]): string {
  if (!items.length || items.length > 100) return invalid();
  return JSON.stringify({ items: items.map(item => ({ id: item.id, mediaKind: item.mediaKind,
    durationKind: item.durationKind ?? 'exact',
    ...(item.durationSeconds === undefined || item.durationKind === 'estimate' ? {} : { durationMs: duration(catalogDurationMs(item.durationSeconds)) }),
    kind: item.source.kind ?? 'remote', uri: item.source.uri })) });
}
export function parseJournal(raw: unknown): SavedQueue {
  const value = object(raw);
  if (!Array.isArray(value.items) || !value.items.length || value.items.length > 100) return invalid();
  const items = value.items.map(raw => {
    const item = object(raw), id = identifier(item.id);
    if (!['music', 'podcast', 'audiobook'].includes(String(item.mediaKind))) return invalid();
    if (item.durationKind !== undefined && item.durationKind !== 'exact' && item.durationKind !== 'estimate') return invalid();
    const durationKind = item.kind === 'episode' || item.durationKind === 'estimate' ||
      (item.kind === 'offline' && item.mediaKind === 'podcast' && item.durationKind === undefined) ? 'estimate' as const : 'exact' as const;
    const base = { id, mediaKind: item.mediaKind as QueueItem['mediaKind'],
      durationKind, ...(item.durationMs === undefined || durationKind === 'estimate' ? {} : { durationMs: duration(item.durationMs) }) };
    if (item.kind === 'track') return { ...base, kind: 'track' as const, trackId: identifier(item.trackId), ...(item.assetId === undefined ? {} : { assetId: identifier(item.assetId) }) };
    if (item.kind === 'episode' && item.mediaKind === 'podcast') return { ...base, kind: 'episode' as const, episodeId: identifier(item.episodeId) };
    if (item.kind === 'offline' && typeof item.downloadId === 'string' && hash.test(item.downloadId)) return { ...base, kind: 'offline' as const, downloadId: item.downloadId };
    return invalid();
  });
  const index = number(value.index, 0, items.length - 1);
  if (!Number.isInteger(index) || !['off', 'one', 'all'].includes(String(value.repeat)) || typeof value.shuffle !== 'boolean') return invalid();
  const backward = number(value.skipBackwardSeconds, 5, 120), forward = number(value.skipForwardSeconds, 5, 120);
  if (!Number.isInteger(backward) || !Number.isInteger(forward)) return invalid();
  const spoken = value.spoken == null ? undefined : parseNativeCheckpoint(value.spoken);
  if (spoken && (spoken.partIds.length !== items.length || items.some((item, index) =>
    item.id !== spoken.partIds[index] || item.mediaKind !== (spoken.entity.kind === 'books' ? 'audiobook' : 'podcast')))) return invalid();
  return { items, index, positionSeconds: number(value.positionSeconds, 0, 31536000), rate: number(value.rate, 0.5, 2),
    repeat: value.repeat as RepeatMode, shuffle: value.shuffle, skipBackwardSeconds: backward, skipForwardSeconds: forward,
    ...(spoken ? { spoken } : {}) };
}
/** Resolve all sources afresh, then restore paused. An interrupted restore never starts playback. */
export async function restoreSavedQueue(saved: SavedQueue, controller: PlaybackController,
  resolve: (reference: QueueReference) => Promise<MediaQueueItem>, stillCurrent: () => boolean): Promise<boolean> {
  const items = new Array<MediaQueueItem>(saved.items.length);
  // Start with the current item. File verification has its own serial lane,
  // while independent remote lookups can overlap without changing queue order.
  const indices = [saved.index, ...Array.from(saved.items.keys()).filter(index => index !== saved.index)];
  const remote = indices.filter(index => saved.items[index]!.kind !== 'offline');
  const local = indices.filter(index => saved.items[index]!.kind === 'offline');
  let failed = false;
  async function worker(lane: number[]) {
    while (!failed && stillCurrent() && !controller.getSnapshot().queue.length) {
      const index = lane.shift();
      if (index === undefined) return;
      try {
        const item = await resolve(saved.items[index]!);
        items[index] = saved.spoken?.entity.kind === 'books'
          ? { ...item, artworkRef: { kind: 'books', id: saved.spoken.entity.id } } : item;
      } catch (error) { failed = true; throw error; }
    }
  }
  await Promise.all([worker(local), ...Array.from({ length: Math.min(4, remote.length) }, () => worker(remote))]);
  if (!stillCurrent() || controller.getSnapshot().queue.length) return false;
  const current = items[saved.index]!;
  const estimated = current.durationKind === 'estimate';
  const position = boundedPositionMs(saved.positionSeconds, estimated ? MAX_POSITION_SECONDS : current.durationSeconds) / 1000;
  return controller.restoreQueue(items, saved.index, position, { rate: saved.rate, repeat: saved.repeat,
    shuffle: saved.shuffle, skipBackwardSeconds: saved.skipBackwardSeconds, skipForwardSeconds: saved.skipForwardSeconds }, stillCurrent);
}
