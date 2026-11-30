import type { Track } from './client';

export type CatalogScope =
  | { kind: 'tracks'; query: string }
  | { kind: 'albums'; artistId?: string }
  | { kind: 'artists' }
  | { kind: 'albumTracks' | 'artistTracks'; id: string };
export interface Album { kind: 'album'; id: string; title: string; artist?: string; artistId?: string; trackCount: number; available: boolean }
export interface Artist { kind: 'artist'; id: string; name: string; trackCount: number; albumCount: number; available: boolean }
export type CatalogTrack = Track & { kind: 'track'; hasArtwork?: boolean };
export type CatalogEntry = CatalogTrack | Album | Artist;
export interface CatalogPage { items: CatalogEntry[]; total: number; nextCursor?: string }
export type CatalogRequest = (path: string) => Promise<unknown>;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export class CatalogError extends Error {
  constructor() { super('Your library returned an unexpected response. Try refreshing.'); }
}
function identifier(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value)) throw new CatalogError();
  return value;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CatalogError();
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string' || value.length > 4096) throw new CatalogError();
  return value;
}
function optionalText(value: unknown): string | undefined { return value == null ? undefined : text(value); }
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new CatalogError();
  return value;
}

/** Resolve player credits through the exact catalog track, including restored queues and older cached rows. */
export function musicCreditDestination(raw: unknown, trackId: string, credit: 'artist' | 'album'): { scope: CatalogScope; title: string } {
  const track = object(raw);
  if (identifier(track.id).toLowerCase() !== identifier(trackId).toLowerCase() || track.available !== true) throw new CatalogError();
  const title = text(track[credit]).trim();
  if (!title) throw new CatalogError();
  return { title, scope: { kind: credit === 'artist' ? 'artistTracks' : 'albumTracks', id: identifier(track[credit + 'Id']) } };
}

export function normalizeScope(scope: CatalogScope): CatalogScope {
  if (scope.kind === 'tracks') {
    const query = scope.query.trim();
    if (query.length > 160) throw new CatalogError();
    return { kind: 'tracks', query };
  }
  if (scope.kind === 'albums') return { kind: 'albums', ...(scope.artistId ? { artistId: identifier(scope.artistId) } : {}) };
  if (scope.kind === 'artists') return { kind: 'artists' };
  if (scope.kind === 'albumTracks' || scope.kind === 'artistTracks') return { kind: scope.kind, id: identifier(scope.id) };
  throw new CatalogError();
}

export function catalogPath(input: CatalogScope, cursor = ''): string {
  const scope = normalizeScope(input);
  if (cursor.length > 4096) throw new CatalogError();
  const query = new URLSearchParams({ cursor, take: '100', available: 'true' });
  let path: string;
  switch (scope.kind) {
    case 'tracks': path = '/tracks'; query.set('q', scope.query); break;
    case 'albums': path = '/albums'; if (scope.artistId) query.set('artistId', scope.artistId); break;
    case 'artists': path = '/artists'; break;
    case 'albumTracks': path = `/albums/${scope.id}/tracks`; break;
    case 'artistTracks': path = `/artists/${scope.id}/tracks`; break;
  }
  return `${path}?${query.toString()}`;
}

export function parseCatalogPage(raw: unknown, scope: CatalogScope): CatalogPage {
  const value = object(raw);
  if (!Array.isArray(value.items) || value.items.length > 200) throw new CatalogError();
  const total = count(value.total);
  const nextCursor = value.nextCursor == null ? undefined : text(value.nextCursor);
  if (nextCursor === '') throw new CatalogError();
  const seen = new Set<string>();
  const items = value.items.map((rawItem): CatalogEntry => {
    const item = object(rawItem), id = identifier(item.id);
    if (seen.has(id) || typeof item.available !== 'boolean') throw new CatalogError();
    seen.add(id);
    if (scope.kind === 'artists') return { kind: 'artist', id, name: text(item.name), available: item.available,
      trackCount: count(item.trackCount), albumCount: count(item.albumCount) };
    if (scope.kind === 'albums') return { kind: 'album', id, title: text(item.title), artist: optionalText(item.artist),
      artistId: item.artistId == null ? undefined : identifier(item.artistId), trackCount: count(item.trackCount), available: item.available };
    const durationMs = item.durationMs == null ? undefined : item.durationMs;
    if (durationMs !== undefined && (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0)) throw new CatalogError();
    const hasArtwork = typeof item.hasArtwork === 'boolean' ? item.hasArtwork : Array.isArray(item.assets)
      ? item.assets.some(asset => asset?.hasArtwork === true) : undefined;
    return { kind: 'track', id, title: text(item.title), artist: optionalText(item.artist), album: optionalText(item.album),
      ...(scope.kind === 'albumTracks' ? { albumId: identifier(scope.id) } : item.albumId == null ? {} : { albumId: identifier(item.albumId) }),
      durationMs, available: item.available, ...(hasArtwork === undefined ? {} : { hasArtwork }) };
  });
  return { items, total, nextCursor };
}

export interface CatalogSnapshot extends CatalogPage {
  scope: CatalogScope;
  revision: number;
  loading: boolean;
  loadingMore: boolean;
  error?: string;
}

/** Query changes invalidate earlier responses and their opaque pagination cursors. */
export class CatalogPager {
  private epoch = 0;
  private listeners = new Set<() => void>();
  private state: CatalogSnapshot = { scope: { kind: 'tracks', query: '' }, revision: 0, items: [], total: 0, loading: false, loadingMore: false };
  constructor(private readonly request: CatalogRequest) {}
  getSnapshot = (): CatalogSnapshot => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(next: CatalogSnapshot) { this.state = next; for (const listener of this.listeners) listener(); }
  clear() {
    ++this.epoch;
    this.publish({ scope: { kind: 'tracks', query: '' }, revision: this.epoch, items: [], total: 0, loading: false, loadingMore: false });
  }
  select(input: CatalogScope): Promise<void> {
    const scope = normalizeScope(input), epoch = ++this.epoch;
    this.publish({ scope, revision: epoch, items: [], total: 0, loading: true, loadingMore: false });
    return this.fetch(scope, '', epoch);
  }
  refresh(): Promise<void> {
    if (this.state.loading || this.state.loadingMore) return Promise.resolve();
    return this.select(this.state.scope);
  }
  loadMore(): Promise<void> {
    const { scope, nextCursor, loading, loadingMore } = this.state;
    if (!nextCursor || loading || loadingMore) return Promise.resolve();
    this.publish({ ...this.state, loadingMore: true, error: undefined });
    return this.fetch(scope, nextCursor, this.epoch);
  }
  private async fetch(scope: CatalogScope, cursor: string, epoch: number) {
    try {
      const page = parseCatalogPage(await this.request(catalogPath(scope, cursor)), scope);
      if (epoch !== this.epoch) return;
      if (cursor && page.nextCursor === cursor) throw new CatalogError();
      const items = cursor ? [...new Map([...this.state.items, ...page.items].map(item => [item.id, item])).values()] : page.items;
      this.publish({ scope, revision: epoch, ...page, items, loading: false, loadingMore: false });
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.publish({ ...this.state, loading: false, loadingMore: false,
        error: error instanceof CatalogError ? error.message : 'Your library could not be loaded. Try again.' });
      throw error;
    }
  }
}
