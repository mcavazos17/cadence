import type { DiscoveryAcquisition, DiscoveryMood, DiscoveryPlaylist, DiscoverySlot, DiscoverySuggestions, DiscoverySummary, MixMood,
  DiscoveryWeek, OffsetPage, PlayableDiscoveryTrack, SuggestedRelease } from '../session/discovery-wire';
import { isPlayableSlot, MAX_DISCOVERY_PAGE_SIZE, savedTracksId } from '../session/discovery-wire';
import { musicQueueWindow, type MusicQueue } from '../playback/music-continuation';

export interface DiscoveryApi {
  readonly capabilities?: readonly string[];
  discoverySummary(): Promise<DiscoverySummary>;
  discoveryPlaylists(offset?: number): Promise<OffsetPage<DiscoveryPlaylist>>;
  discoveryPlaylistTracks(id: string, offset?: number, take?: number, playable?: boolean): Promise<OffsetPage<DiscoverySlot>>;
  discoveryMissing(offset?: number): Promise<OffsetPage<DiscoverySlot>>;
  discoveryWeek(): Promise<DiscoveryWeek>;
  discoveryMood(mood: MixMood): Promise<DiscoveryMood>;
  discoverySuggestions(): Promise<DiscoverySuggestions>;
  discoveryAcquisition(): Promise<DiscoveryAcquisition>;
}
export type DiscoveryView = { kind: 'weekly' | 'imports' | 'missing' | 'suggestions' } | { kind: 'playlist'; playlist: DiscoveryPlaylist }
  | { kind: 'mood'; mood: MixMood };
export type DiscoveryRow =
  | { type: 'playlist'; item: DiscoveryPlaylist }
  | { type: 'slot'; item: DiscoverySlot }
  | { type: 'pick'; item: DiscoveryWeek['items'][number] }
  | { type: 'suggestion'; item: SuggestedRelease };
export interface DiscoveryState {
  rows: DiscoveryRow[]; refreshing?: boolean; loading: boolean; loaded: boolean; error?: string; failedMore?: boolean; next?: number;
  summary?: DiscoverySummary; summaryLoading?: boolean; summaryFailed?: boolean; likedSongs?: DiscoveryPlaylist;
  acquisition?: DiscoveryAcquisition; week?: string; suggestionStatus?: DiscoverySuggestions['status'];
  playableOnly?: boolean; checked?: number;
}
export function likedSongLink(view: DiscoveryView, row: DiscoveryRow): string | undefined {
  if (view.kind === 'playlist' && view.playlist.kind === 'savedTracks' && row.type === 'slot' && row.item.status !== 'matched') {
    return row.item.spotifyTrackUrl;
  }
}
export class DiscoveryBrowser {
  private state: DiscoveryState = { rows: [], loading: false, loaded: false };
  private listeners = new Set<() => void>();
  private generation = 0;
  private summaryGeneration = 0;
  private otherLikedView?: DiscoveryState;
  constructor(readonly view: DiscoveryView, private readonly api: DiscoveryApi) {}
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.state;
  private publish(state: DiscoveryState) { this.state = state; this.listeners.forEach(fn => fn()); }
  dispose() { this.generation++; this.summaryGeneration++; this.state = { ...this.state, loading: false, refreshing: false, summaryLoading: false }; }
  async selectPlayableOnly(playableOnly: boolean, refresh = false) {
    if (this.view.kind !== 'playlist' || this.view.playlist.kind !== 'savedTracks') return;
    if (refresh) {
      this.otherLikedView = undefined;
      this.generation++;
      if (!!this.state.playableOnly !== playableOnly) this.publish({ playableOnly, rows: [], loading: false, loaded: false });
      else if (this.state.loading) this.publish({...this.state, loading:false, refreshing:false});
      return this.load();
    }
    if (!!this.state.playableOnly === playableOnly) return;
    this.generation++;
    const prior = this.state;
    const cached = this.otherLikedView;
    this.otherLikedView = prior;
    // Reuse the prefix already loaded by normal browsing. Keep only matching rows
    // from subsequent scan pages so a sparse collection doesn't occupy extra memory.
    const next = cached ?? (playableOnly && prior.loaded ? {
      playableOnly, loaded: true, loading: false, next: prior.next, checked: prior.rows.length,
      rows: prior.rows.filter(r => r.type === 'slot' && isPlayableSlot(r.item)),
    } : { playableOnly, rows: [], loading: false, loaded: false });
    this.publish({ ...next, loading: false, refreshing: false });
    if (!next.loaded) await this.load();
    else if (playableOnly && (!cached || cached.loading) && next.next !== undefined) await this.load(true);
  }
  async refresh() {
    if (this.state.loading) return;
    this.otherLikedView = undefined;
    await this.load();
  }
  async loadSummary() {
    if (this.view.kind !== 'imports' || this.state.summaryLoading) return;
    const generation = ++this.summaryGeneration;
    this.publish({ ...this.state, summaryLoading: true, summaryFailed: false });
    try {
      const summary = await this.api.discoverySummary();
      if (generation === this.summaryGeneration) this.publish({ ...this.state, summary, summaryLoading: false });
    } catch {
      if (generation === this.summaryGeneration) this.publish({ ...this.state, summaryFailed: true, summaryLoading: false });
    }
  }
  async load(more = false) {
    if (this.state.loading || more && this.state.next === undefined) return;
    const offset = more ? this.state.next! : 0;
    const generation = ++this.generation;
    this.publish({ ...this.state, loading: true, refreshing: !more && this.state.loaded, error: undefined, failedMore: undefined });
    if (!more && this.view.kind === 'imports') void this.loadSummary();
    try {
      if (this.state.playableOnly && this.view.kind === 'playlist') {
        await this.loadPlayable(this.view.playlist.id, offset, generation, more);
        return;
      }
      const page = await this.fetch(offset);
      if (generation !== this.generation) return;
      this.publish({ ...this.state, ...page, rows: more ? [...this.state.rows, ...page.rows] : page.rows,
        next: page.next, loaded: true, loading: false, refreshing:false });
    } catch {
      if (generation !== this.generation) return;
      const resume = more || !!(this.state.playableOnly && !this.state.refreshing && this.state.next);
      this.publish({ ...this.state, loading: false, refreshing:false, failedMore: resume, error: resume ? 'More results could not be loaded.' : 'Cadence could not load this collection.' });
    }
  }
  private async loadPlayable(id: string, start: number, generation: number, more: boolean) {
    let offset = start;
    const rows = more ? [...this.state.rows] : [];
    const known = new Set(rows.flatMap(row => row.type === 'slot' ? [row.item.key] : []));
    const initial = rows.length;
    // Cap one user action at 1,600 scanned slots, even in a very large library
    // with few matches. A subsequent action continues from the source cursor.
    const filtered = this.api.capabilities?.includes('spotify-playable-pages') ?? false;
    for (let pageNumber = 1; pageNumber <= 16; pageNumber++) {
      const page = await this.api.discoveryPlaylistTracks(id, offset, MAX_DISCOVERY_PAGE_SIZE, filtered);
      if (generation !== this.generation) return;
      for (const item of page.items) {
        if (isPlayableSlot(item) && !known.has(item.key)) {
          known.add(item.key);
          rows.push({ type: 'slot', item });
        }
      }
      const done = filtered || page.nextOffset === undefined || rows.length - initial >= 50 || pageNumber === 16;
      if (done || more || rows.length || !this.state.refreshing)
        this.publish({ ...this.state, rows: [...rows], loaded: true, loading: !done, refreshing: false, next: page.nextOffset, checked: page.nextOffset ?? offset + page.items.length });
      if (done || page.nextOffset === undefined) return;
      offset = page.nextOffset;
    }
  }
  private async fetch(offset: number): Promise<Partial<DiscoveryState> & { rows: DiscoveryRow[] }> {
    const view = this.view;
    if (view.kind === 'weekly') {
      const week = await this.api.discoveryWeek();
      return { week: week.weekOf, rows: week.items.map(item => ({ type: 'pick', item })) };
    }
    if (view.kind === 'mood') {
      const mix = await this.api.discoveryMood(view.mood);
      return { rows: mix.items.map(item => ({ type: 'pick', item })) };
    }
    if (view.kind === 'suggestions') {
      const data = await this.api.discoverySuggestions();
      return { week: data.weekOf, suggestionStatus: data.status, rows: data.items.map(item => ({ type: 'suggestion', item })) };
    }
    if (view.kind === 'imports') {
      const page = await this.api.discoveryPlaylists(offset);
      const likedSongs = page.items.find(item => item.kind === 'savedTracks' || item.id === savedTracksId);
      return { likedSongs: likedSongs ?? (offset ? this.state.likedSongs : undefined), next: page.nextOffset,
        rows: page.items.filter(item => item !== likedSongs).map(item => ({ type: 'playlist', item })) };
    }
    if (view.kind === 'missing') {
      const [page, acquisition] = await Promise.all([this.api.discoveryMissing(offset),
        offset ? this.state.acquisition : this.api.discoveryAcquisition().catch(() => undefined)]);
      return { acquisition, next: page.nextOffset, rows: page.items.map(item => ({ type: 'slot', item })) };
    }
    if (view.kind === 'playlist') {
      const page = await this.api.discoveryPlaylistTracks(view.playlist.id, offset);
      return { next: page.nextOffset, rows: page.items.map(item => ({ type: 'slot', item })) };
    }
    throw new Error('Unknown collection');
  }
}
export function discoveryQueue(rows: readonly DiscoveryRow[], start: number): MusicQueue<PlayableDiscoveryTrack> {
  return musicQueueWindow(rows.map(row => {
    if (row.type === 'pick') return row.item;
    if (row.type === 'slot' && isPlayableSlot(row.item)) return row.item;
    return undefined;
  }), start);
}
