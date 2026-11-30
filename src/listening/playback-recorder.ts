import type { PlaybackSnapshot } from '../contracts/playback';
import type { ProgressEntity, ProgressIntent } from './types';
import type { ListeningSnapshot } from './journal';
import { boundedPositionMs } from './position';
export interface PlaybackJournal {
  record(entity: ProgressEntity, intent: ProgressIntent): Promise<ListeningSnapshot>;
  flush(entity: ProgressEntity): Promise<ListeningSnapshot>;
}

/** JS checkpoints supplement the native player; they are not a suspended-JS journal. */
export class ListeningPlaybackRecorder {
  private previous?: { id: string; position: number; status: PlaybackSnapshot['status']; time: number };
  private savedAt = 0;
  private lastSnapshot?: PlaybackSnapshot;
  private lastWrite?: { key: string; time: number };
  private active?: { entity: ProgressEntity; journal: PlaybackJournal; parts: Map<string, number>; durations?: ReadonlyMap<string, number> };
  constructor(private readonly now: () => number = Date.now, private readonly onError: () => void = () => undefined) {}
  begin(entity: ProgressEntity, journal: PlaybackJournal, partIds: readonly string[], durations?: ReadonlyMap<string, number>) {
    this.active = { entity, journal, parts: new Map(partIds.map((id, index) => [id, index])), durations }; this.previous = undefined; this.lastSnapshot = undefined; this.lastWrite = undefined; this.savedAt = this.now();
  }
  clear() { this.active = undefined; this.previous = undefined; this.lastSnapshot = undefined; this.lastWrite = undefined; }
  async checkpoint(snapshot: PlaybackSnapshot, action: ProgressIntent['action'] = 'advance') {
    const active = this.active, item = snapshot.queue[snapshot.index];
    if (!active || !item || !active.parts.has(item.id) || !Number.isFinite(snapshot.positionSeconds) || snapshot.positionSeconds < 0) return;
    const estimate = active.entity.kind === 'rss' || item.durationKind === 'estimate';
    const duration = estimate ? snapshot.durationSeconds > 0 ? snapshot.durationSeconds : undefined
      : active.durations?.get(item.id) ?? item.durationSeconds;
    const positionMs = boundedPositionMs(snapshot.positionSeconds, duration);
    const key = `${action}:${item.id}:${positionMs}`, now = this.now();
    if (this.lastWrite?.key === key && now - this.lastWrite.time < 1000) return;
    this.lastWrite = { key, time: now }; this.savedAt = now;
    try {
      await active.journal.record(active.entity, { action, partId: item.id, positionMs });
      this.savedAt = this.now();
      void active.journal.flush(active.entity).catch(this.onError);
    } catch { this.onError(); }
  }
  observe(snapshot: PlaybackSnapshot) {
    const item = snapshot.queue[snapshot.index], active = this.active;
    if (!active) return;
    if (!item || !active.parts.has(item.id) || item.mediaKind === 'music') {
      if (this.lastSnapshot) void this.checkpoint(this.lastSnapshot);
      this.clear(); return;
    }
    if (!Number.isFinite(snapshot.positionSeconds)) return;
    this.lastSnapshot = snapshot;
    const time = this.now(), previous = this.previous;
    this.previous = { id: item.id, position: snapshot.positionSeconds, status: snapshot.status, time };
    if (!previous || snapshot.status === 'loading' || snapshot.status === 'error') return;
    const changedPart = previous.id !== item.id;
    // OS seeks are visible as discontinuities. Generous allowance covers rate up to4x;
    // a long period with suspended JS is not misclassified as an intentional seek.
    const delta = snapshot.positionSeconds - previous.position;
    const jumped = !changedPart && (delta < -1 || delta > Math.max(3, (time - previous.time) / 1000 * 4 + 2));
    if (jumped || changedPart) {
      const backwards = changedPart && (active.parts.get(item.id) ?? 0) < (active.parts.get(previous.id) ?? 0);
      void this.checkpoint(snapshot, jumped || backwards ? 'seek' : 'advance'); return;
    }
    const paused = snapshot.status === 'paused' && previous.status !== 'paused';
    if (paused || (snapshot.status === 'playing' && time - this.savedAt >= 15000)) void this.checkpoint(snapshot);
  }
}
