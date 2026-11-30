import { parseSpoken, spokenPath, type SpokenEntry } from '../session/spoken';

export interface PodcastListState { items: readonly SpokenEntry[]; loading: boolean; error?: string; next?: string }
export interface RecentPodcast { feed: SpokenEntry; episode: SpokenEntry }
export interface PodcastLandingSnapshot {
  feeds: PodcastListState;
  shows: PodcastListState;
  recent: { items: readonly RecentPodcast[]; loading: boolean; checked: number; failed: readonly string[] };
}
const empty = (): PodcastLandingSnapshot => ({ feeds: { items: [], loading: false }, shows: { items: [], loading: false }, recent: { items: [], loading: false, checked: 0, failed: [] } });
const BATCH_FEEDS = 4;
/** Three independent, bounded metadata lanes. No media identity/stream endpoint
 * is requested here: those may materialize audio in the server cache. */
export class PodcastLandingData {
  private state = empty();
  private listeners = new Set<() => void>();
  private generation = 0;
  private feedsRevision = 0;
  private showsRevision = 0;
  private recentRevision = 0;
  private configured?: string;
  private rss = false;
  private imported = false;
  private jobs: { feed: SpokenEntry; revision: number; generation: number }[] = [];
  private activeRecent = 0;
  private pending = new Set<string>();
  scrollOffset = 0;
  section: 'discover' | 'library' = 'library';
  constructor(private request: (path: string) => Promise<unknown>) {}
  getSnapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private publish(state: PodcastLandingSnapshot) { this.state = state; for (const listener of this.listeners) listener(); }
  clear() {
    ++this.generation; ++this.recentRevision; this.configured = undefined; this.jobs = []; this.pending.clear(); this.scrollOffset = 0; this.section = 'library';
    this.publish(empty());
  }
  configure(rss: boolean, imported: boolean) {
    const key = `${rss}:${imported}`;
    if (this.configured === key) return;
    this.clear(); this.configured = key; this.rss = rss; this.imported = imported;
    if (rss) void this.refreshFeeds();
    if (imported) void this.refreshShows();
  }
  async refreshFeeds() {
    if (!this.rss) return;
    const generation = this.generation, revision = ++this.feedsRevision;
    this.publish({ ...this.state, feeds: { ...this.state.feeds, loading: true, error: undefined } });
    try {
      const page = parseSpoken(await this.request('/podcasts/feeds'), { kind: 'feeds' });
      if (generation !== this.generation || revision !== this.feedsRevision) return;
      ++this.recentRevision; this.jobs = []; this.pending.clear();
      this.publish({ ...this.state, feeds: { items: page.items, loading: false }, recent: { items: [], loading: false, checked: 0, failed: [] } });
      this.moreRecent();
    } catch {
      if (generation === this.generation && revision === this.feedsRevision) this.publish({ ...this.state, feeds: { ...this.state.feeds, loading: false, error: 'Your subscriptions could not be loaded.' } });
    }
  }
  refreshShows = () => this.loadShows(false);
  moreShows = () => this.loadShows(true);
  private async loadShows(more: boolean) {
    if (!this.imported || more && (this.state.shows.loading || !this.state.shows.next)) return;
    const generation = this.generation, revision = ++this.showsRevision;
    const after = more ? this.state.shows.next : undefined;
    this.publish({ ...this.state, shows: { ...this.state.shows, loading: true, error: undefined } });
    try {
      const page = parseSpoken(await this.request(spokenPath({ kind: 'shows' }, after)), { kind: 'shows' });
      if (generation !== this.generation || revision !== this.showsRevision) return;
      if (after && page.next === after) throw Error('Repeated page');
      const items = more ? [...new Map([...this.state.shows.items, ...page.items].map(item => [item.id, item])).values()] : page.items;
      this.publish({ ...this.state, shows: { items, next: page.next, loading: false } });
    } catch {
      if (generation === this.generation && revision === this.showsRevision) this.publish({ ...this.state, shows: { ...this.state.shows, loading: false, error: 'Your imported shows could not be loaded.' } });
    }
  }
  moreRecent = () => {
    if (!this.rss || this.state.recent.loading) return;
    const feeds = this.state.feeds.items.slice(this.state.recent.checked, this.state.recent.checked + BATCH_FEEDS);
    this.publish({ ...this.state, recent: { ...this.state.recent, checked: this.state.recent.checked + feeds.length } });
    this.enqueue(feeds);
  };
  retryRecent = () => {
    if (this.state.recent.loading) return;
    const feeds = this.state.feeds.items.filter(feed => this.state.recent.failed.includes(feed.id));
    this.publish({ ...this.state, recent: { ...this.state.recent, failed: [] } }); this.enqueue(feeds);
  };
  private enqueue(feeds: readonly SpokenEntry[]) {
    for (const feed of feeds) if (!this.pending.has(feed.id)) {
      this.pending.add(feed.id); this.jobs.push({ feed, revision: this.recentRevision, generation: this.generation });
    }
    this.publish({ ...this.state, recent: { ...this.state.recent, loading: this.pending.size > 0 } }); this.pump();
  }
  private pump() {
    while (this.activeRecent < 2 && this.jobs.length) {
      const job = this.jobs.shift()!;
      ++this.activeRecent;
      const current = () => job.generation === this.generation && job.revision === this.recentRevision;
      void Promise.resolve().then(async () => {
        if (!current()) return;
        const page = parseSpoken(await this.request(`/podcasts/feeds/${job.feed.id}/episodes?take=2&offset=0`), { kind: 'episodes', id: job.feed.id });
        if (!current()) return;
        const items = [...new Map([...this.state.recent.items, ...page.items.slice(0, 2).map(episode => ({ feed: job.feed, episode }))].map(item => [item.episode.id, item])).values()];
        items.sort((a, b) => (Date.parse(b.episode.publishedUtc || '') || 0) - (Date.parse(a.episode.publishedUtc || '') || 0) || a.episode.id.localeCompare(b.episode.id));
        this.publish({ ...this.state, recent: { ...this.state.recent, items } });
      }).catch(() => {
        if (current()) this.publish({ ...this.state, recent: { ...this.state.recent, failed: [...new Set([...this.state.recent.failed, job.feed.id])] } });
      }).finally(() => {
        --this.activeRecent;
        if (current()) { this.pending.delete(job.feed.id); this.publish({ ...this.state, recent: { ...this.state.recent, loading: this.pending.size > 0 } }); }
        this.pump();
      });
    }
  }
}
