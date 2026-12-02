import { progressPoint, type ProgressEntity, type ProgressPoint } from '../listening/types';
import type { SpokenEntry, SpokenScope } from '../session/spoken';
import type { RecentListen } from '../listening/recent';

/** Real listens take priority over legacy in-progress positions that carry no timestamps. */
export function rankResumeBooks(catalog: readonly SpokenEntry[], listens: readonly RecentListen[], partial: boolean): SpokenEntry[] {
  const byId = new Map(catalog.map(book => [book.id.toLowerCase(), book]));
  const ordered: SpokenEntry[] = [];
  for (const listen of listens) {
    if (listen.progressKind !== 'books') continue;
    const key = listen.id.toLowerCase(), book = byId.get(key);
    if (book) { ordered.push(book); byId.delete(key); }
    else if (partial) ordered.push({ kind: 'book', id: listen.id, title: listen.title, author: listen.artist });
  }
  return [...ordered, ...byId.values()];
}

export type SpokenFilter = 'all' | 'started' | 'finished';
export const progressKey = (entity: ProgressEntity) => `${entity.kind}:${entity.id}`;
export function entryEntity(entry: SpokenEntry, scope: SpokenScope): ProgressEntity | undefined {
  if (entry.kind === 'book') return { kind: 'books', id: entry.id };
  if (entry.kind === 'episode') return { kind: 'rss', id: entry.id };
  if (entry.kind === 'part' && scope.kind === 'show') return { kind: 'episodes', id: entry.id };
  return undefined;
}
export function matchesSpokenFilter(point: ProgressPoint | undefined, filter: SpokenFilter): boolean {
  return filter === 'all' || (filter === 'finished' ? point?.completed === true : !!point?.partId && !point.completed);
}
export function listeningLabel(point?: ProgressPoint): string | undefined {
  if (!point) return undefined;
  if (point.completed) return 'Finished';
  if (!point.partId) return 'Not started';
  return `Saved at ${spokenTime(point.positionMs / 1000)}`;
}
export function spokenTime(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '';
  if (seconds < 60) return `${Math.floor(seconds)} sec`;
  const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  return hours ? `${hours} hr${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
}
export function bookProgress(parts: readonly SpokenEntry[], point?: ProgressPoint): { fraction?: number; label?: string; part?: SpokenEntry } {
  if (!point) return {};
  const index = parts.findIndex(part => part.id === point.partId), part = parts[index];
  if (point.completed) return { fraction: 1, label: 'Finished', part };
  if (!point.partId) return { label: 'Not started' };
  if (!part) return { label: 'Saved place is in an unavailable part' };
  const exact = parts.every(item => item.durationSeconds !== undefined && item.durationSeconds > 0);
  const total = exact ? parts.reduce((sum, item) => sum + item.durationSeconds!, 0) : 0;
  const listened = exact ? parts.slice(0, index).reduce((sum, item) => sum + item.durationSeconds!, 0) + Math.min(point.positionMs / 1000, part.durationSeconds!) : undefined;
  return { fraction: total && listened !== undefined ? Math.min(1, listened / total) : undefined,
    label: `${part.title} · ${spokenTime(point.positionMs / 1000)} in`, part };
}
export function plainDescription(value?: string): string {
  // The API returns publisher text, never executable markup. Render a readable,
  // bounded plain-text preview without opening incidental publisher URLs.
  return (value || '').slice(0, 16000).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\s*(br\s*\/?|\/p|\/div)\s*>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[name.toLowerCase()] || '')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n: string) => { const v = n[0]?.toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n); return v > 0 && v <= 0x10ffff && !(v >= 0xd800 && v <= 0xdfff) ? String.fromCodePoint(v) : ''; })
    .replace(/[\t ]+/g, ' ').replace(/\n\s*\n\s*\n/g, '\n\n').trim();
}
export function feedAddress(input: string): string | undefined {
  try {
    const value = new URL(input.trim());
    return value.protocol === 'https:' && !value.username && !value.password && !value.hash && (!value.port || value.port === '443') && value.href.length <= 4096 ? value.href : undefined;
  } catch { return undefined; }
}

/** On-demand presentation reads only. Playback still resolves the durable journal
 * and conflicts through the existing action; these labels never choose a winner. */
export class SpokenProgressReader {
  private revision = 0;
  private active = 0;
  private queue: ProgressEntity[] = [];
  private requested = new Set<string>();
  private failures = new Set<string>();
  private listeners = new Set<() => void>();
  private state: { points: Readonly<Record<string, ProgressPoint>>; pending: number; failed: boolean } = { points: {}, pending: 0, failed: false };
  constructor(private read: (entity: ProgressEntity) => Promise<ProgressPoint>) {}
  getSnapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private publish(next: typeof this.state) { this.state = next; for (const listener of this.listeners) listener(); }
  hasResult(entity: ProgressEntity) {
    const key = progressKey(entity);
    return !!this.state.points[key] || this.failures.has(key);
  }
  invalidate(entity: ProgressEntity) {
    this.requested.delete(progressKey(entity));
  }
  clear(keepKnownPoints = false) {
    ++this.revision;
    this.queue = [];
    this.requested.clear();
    this.failures.clear();
    this.publish({ points: keepKnownPoints ? this.state.points : {}, pending: 0, failed: false });
  }
  ensure(entities: readonly ProgressEntity[]) {
    for (const entity of entities) if (!this.requested.has(progressKey(entity))) { this.requested.add(progressKey(entity)); this.queue.push(entity); }
    this.publish({ ...this.state, pending: this.queue.length + this.active });
    this.pump();
  }
  private pump() {
    while (this.active < 2 && this.queue.length) {
      const entity = this.queue.shift()!, revision = this.revision;
      ++this.active;
      void Promise.resolve().then(() => revision === this.revision ? this.read(entity) : undefined).then(value => {
        if (revision !== this.revision || value === undefined) return;
        const point = progressPoint(value);
        if (revision === this.revision) this.publish({ ...this.state, points: { ...this.state.points, [progressKey(entity)]: point } });
      }).catch(() => {
        if (revision !== this.revision) return;
        this.failures.add(progressKey(entity));
        this.publish({ ...this.state, failed: true });
      })
        .finally(() => { --this.active; this.publish({ ...this.state, pending: this.queue.length + this.active }); this.pump(); });
    }
  }
}
