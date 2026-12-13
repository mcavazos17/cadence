import type { ArtistCandidate } from '../metadata/provider';
import type { CatalogFilter, MusicPage, PublicMusicItem } from './public-music';
import type { CatalogMatch, SearchPage, VideoMatch } from './music-sources';
import { MusicQuery } from './music-query';

export type Source = 'Apple Music' | 'MusicBrainz' | 'YouTube';
export type Lane = 'apple' | 'artists' | 'albums' | 'songs' | 'videos' | 'playlists';
export type Hit =
  | { source: 'Apple Music'; item: PublicMusicItem }
  | { source: 'MusicBrainz'; item: CatalogMatch }
  | { source: 'MusicBrainz'; artist: ArtistCandidate }
  | { source: 'YouTube'; item: VideoMatch };
export const sourceOf: Record<Lane, Source> = {
  apple: 'Apple Music',
  artists: 'MusicBrainz',
  albums: 'MusicBrainz',
  songs: 'MusicBrainz',
  videos: 'YouTube',
  playlists: 'YouTube',
};
export interface Providers {
  apple(
    term: string,
    filter: CatalogFilter,
    offset: number,
    signal: AbortSignal,
    previous?: MusicPage,
  ): Promise<MusicPage>;
  artists(term: string, offset: number, signal: AbortSignal): Promise<SearchPage<ArtistCandidate>>;
  catalog(
    kind: 'album' | 'track',
    term: string,
    offset: number,
    signal: AbortSignal,
  ): Promise<SearchPage<CatalogMatch>>;
  youtube(
    mode: 'videos' | 'playlists',
    term: string,
    offset: number,
    signal: AbortSignal,
  ): Promise<SearchPage<VideoMatch>>;
}
function lanes(filter: CatalogFilter, youtube: boolean): Lane[] {
  const list: Lane[] = ['apple'];
  if (filter === 'all' || filter === 'artist') list.push('artists');
  if (filter === 'all' || filter === 'album') list.push('albums');
  if (filter === 'all' || filter === 'song') list.push('songs');
  if (youtube && (filter === 'all' || filter === 'song')) list.push('videos');
  if (youtube && (filter === 'all' || filter === 'album')) list.push('playlists');
  return list;
}

function identity(hit: Hit) {
  if ('artist' in hit)
    return {
      id: 'artist/' + hit.artist.id,
      kind: 'artist',
      title: hit.artist.name,
      credit: '',
      year: '',
      album: '',
      seconds: 0,
      detail: hit.artist.detail,
    };
  const r = hit.item;
  switch (hit.source) {
    case 'Apple Music':
      return {
        id: hit.item.key,
        kind: hit.item.kind,
        title: r.title,
        credit: hit.item.artist,
        year: hit.item.year ?? '',
        album: hit.item.album ?? '',
        seconds: hit.item.duration ?? 0,
        detail: '',
      };
    case 'MusicBrainz':
      return {
        id: r.kind + '/' + r.id,
        kind: hit.item.kind === 'track' ? 'song' : 'album',
        title: r.title,
        credit: hit.item.artist,
        year: hit.item.year ?? '',
        album: hit.item.album ?? '',
        seconds: hit.item.durationSeconds ?? 0,
        detail: '',
      };
    case 'YouTube':
      return {
        id: r.kind + '/' + r.id,
        kind: hit.item.kind === 'video' ? 'song' : 'album',
        title: r.title,
        credit: hit.item.channel ?? '',
        year: '',
        album: '',
        seconds: hit.item.durationSeconds ?? 0,
        detail: hit.item.kind === 'playlist' ? 'Playlist' : 'Video',
      };
  }
}
const norm = (s: string) => s.normalize('NFKC').trim().toLocaleLowerCase('en').replace(/\s+/g, ' ');
export interface ResultRow extends ReturnType<typeof identity> {
  key: string;
  alternatives: Hit[];
  score: number;
  rank: number;
  lane: Lane;
}
interface LaneState {
  key: Lane;
  offset?: number;
  loading: boolean;
  error: boolean;
  hits: ResultRow[];
  seen: Set<string>;
  previous?: MusicPage;
  query?: string;
  filterFragment?: boolean;
  firstVideoPage?: SearchPage<VideoMatch>;
  expanding?: boolean;
  correctionTried?: boolean;
  assisted?: { query: MusicQuery; stop: AbortController };
}
const order: Lane[] = ['apple', 'artists', 'videos', 'albums', 'playlists', 'songs'];
export class UnifiedSearch {
  readonly feeds: LaneState[];
  private stop = new AbortController();
  private query: MusicQuery;
  constructor(
    readonly term: string,
    readonly filter: CatalogFilter,
    private api: Providers,
    youtube: boolean,
    private changed: () => void,
  ) {
    this.query = new MusicQuery(term);
    this.feeds = lanes(filter, youtube).map((key) => ({
      key,
      offset: 0,
      loading: false,
      error: false,
      hits: [],
      seen: new Set(),
    }));
  }
  cancel() {
    this.stop.abort();
    this.clearSpelling();
  }
  // Wait for normal results, including YouTube's own spelling probes. One
  // supplemental spelling gets independent cursors and can be removed intact.
  needsHelp() {
    // Keep the same spelling and cursors during original pagination.
    if (this.feeds.some(feed => feed.assisted)) return true;
    return this.feeds.some(feed => !feed.error) &&
      !this.feeds.some(feed => feed.hits.some(hit => hit.score >= 100));
  }
  async includeSpelling(term: string) {
    if (this.stop.signal.aborted || !this.needsHelp() || this.feeds.some(f => f.assisted) || norm(term) === norm(this.term)) return;
    const assisted = { query: new MusicQuery(term), stop: new AbortController() };
    const extra = this.feeds.filter(feed => !feed.query && !feed.error && !this.feeds.some(other =>
      other.key === feed.key && norm(other.query ?? other.previous?.matchedTerm ?? '') === norm(term)))
      .map((feed): LaneState => ({ key: feed.key, query: term, assisted, offset: 0,
        loading: false, error: false, hits: [], seen: new Set() }));
    this.feeds.push(...extra);
    await this.loadFeeds(extra);
  }
  clearSpelling() {
    const previous = this.feeds.length;
    for (let i = this.feeds.length - 1; i >= 0; i--) {
      const assisted = this.feeds[i]!.assisted;
      if (!assisted) continue;
      assisted.stop.abort();
      this.feeds.splice(i, 1);
    }
    if (previous !== this.feeds.length && !this.stop.signal.aborted) this.changed();
  }
  async load(failed = false) {
    await this.loadFeeds(this.feeds.slice(), failed);
    // A slow catalog can supply a spelling after YouTube has finished its own lookup.
    await Promise.all(this.feeds.filter(f => !f.query && !f.error && !f.loading && !f.expanding &&
      (f.key === 'videos' || f.key === 'playlists') && !f.correctionTried).map(f => this.expand(f, false)));
  }
  private async loadFeeds(feeds: LaneState[], failed = false) {
    await Promise.all(
      feeds.map(async (feed) => {
        const signal = feed.assisted?.stop.signal ?? this.stop.signal;
        const term = feed.query ?? this.term;
        if (signal.aborted || feed.loading || feed.offset == null || feed.error !== failed) return;
        const offset = feed.offset;
        feed.loading = true;
        feed.error = false;
        this.changed();
        try {
          let hits: Hit[], next: number | undefined;
          if (feed.key === 'apple') {
            const page = await this.api.apple(term, this.filter, offset, signal, feed.previous);
            hits = page.items.map((item) => ({ source: 'Apple Music', item }));
            next = page.next;
            if (signal.aborted) return;
            if (
              next != null &&
              feed.previous &&
              page.next === feed.previous.next &&
              page.directNext === feed.previous.directNext &&
              page.suggestedNext === feed.previous.suggestedNext &&
              page.fingerprint === feed.previous.fingerprint
            )
              next = undefined;
            feed.previous = page;
          } else if (feed.key === 'artists') {
            const page = await this.api.artists(term, offset, signal);
            hits = page.items.map((artist) => ({ source: 'MusicBrainz', artist }));
            next = page.nextOffset;
          } else if (feed.key === 'songs' || feed.key === 'albums') {
            const page = await this.api.catalog(
              feed.key === 'songs' ? 'track' : 'album',
              term,
              offset,
              signal,
            );
            hits = page.items.map((item) => ({ source: 'MusicBrainz', item }));
            next = page.nextOffset;
          } else {
            const page = feed.firstVideoPage ?? await this.api.youtube(feed.key, term, offset, signal);
            feed.firstVideoPage = undefined;
            hits = page.items.map((item) => ({ source: 'YouTube', item }));
            next = page.nextOffset;
          }
          if (signal.aborted) return;
          if (next != null && (!Number.isSafeInteger(next) || (feed.key !== 'apple' && next <= offset)))
            throw Error('Invalid continuation');
          for (const hit of hits) {
            const meta = identity(hit),
              key = hit.source + '/' + meta.id;
            if (feed.seen.has(key)) continue;
            const query = feed.assisted?.query ?? this.query;
            const titleScore = query.match(meta.title).score;
            const {score: combined, correction} = query.match(meta.title, meta.credit, meta.album);
            if (feed.assisted && combined < 100) continue;
            if (feed.filterFragment && !combined) continue;
            feed.seen.add(key);
            const channel = hit.source === 'YouTube' && combined ? query.channelHint(meta.credit, correction) : 0;
            const score = combined + (titleScore === 120 ? 25 : titleScore / 10) + channel;
            feed.hits.push({
              ...meta,
              key,
              alternatives: [hit],
              score,
              rank: feed.hits.length,
              lane: feed.key,
            });
          }
          feed.offset = next;
        } catch {
          if (!signal.aborted) feed.error = true;
        } finally {
          feed.loading = false;
          if (!signal.aborted) this.changed();
        }
        if (offset === 0 && !feed.query && !feed.error && (feed.key === 'videos' || feed.key === 'playlists')) {
          await this.expand(feed, true);
        }
      }),
    );
  }
  private async expand(feed: LaneState, probe: boolean) {
    const signal = this.stop.signal;
    const mode = feed.key;
    if (signal.aborted || feed.expanding || feed.correctionTried || (mode !== 'videos' && mode !== 'playlists')) return;
    if (feed.hits.some(row => this.query.match(row.title, row.credit).score >= 100)) {
      feed.correctionTried = true;
      return;
    }
    const bestCorrection = () => {
      let best: {score: number; correction?: string} = {score: 0};
      for (const lane of this.feeds) {
        if (lane.assisted) continue;
        const hint = lane.previous?.matchedTerm;
        if (hint) {
          const match = this.query.match(hint);
          if (match.correction && match.score > best.score) best = match;
        }
        for (const row of lane.hits.slice(0, 24)) {
          const match = this.query.match(row.title, row.credit);
          if (match.correction && match.score > best.score) best = match;
        }
      }
      return best.correction;
    };
    let correction = bestCorrection();
    if (!correction && !probe) return;
    feed.expanding = true;
    this.changed();
    const alternate = async (term: string, firstVideoPage?: SearchPage<VideoMatch>) => {
      const lane: LaneState = {key: mode, query: term, offset: 0, loading: false, error: false,
        hits: [], seen: feed.seen, firstVideoPage, filterFragment: !!firstVideoPage};
      this.feeds.push(lane);
      await this.loadFeeds([lane]);
    };
    try {
      if (!correction && probe) {
        // A bootleg or independent upload may have no storefront record. Try at most two
        // short first pages; only admit uploads matching the full original title/credit.
        for (const fragment of this.query.fragments()) {
          if (signal.aborted) return;
          let page: SearchPage<VideoMatch>;
          try { page = await this.api.youtube(mode, fragment, 0, signal); }
          catch { continue; }
          if (signal.aborted) return;
          if (page.items.some(item => this.query.match(item.title, item.channel).score > 0)) {
            await alternate(fragment, page);
            correction = bestCorrection();
            break;
          }
          correction = bestCorrection();
          if (correction) break;
        }
      }
      if (correction && !signal.aborted) {
        feed.correctionTried = true;
        await alternate(correction);
      }
    } finally {
      feed.expanding = false;
      if (!signal.aborted) this.changed();
    }
  }
  results(): ResultRow[] {
    const ranked = this.feeds
      .flatMap((f) => f.hits)
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.rank - b.rank ||
          // Interleave providers ahead of cycling through all of a provider's result kinds.
          order.indexOf(a.lane) - order.indexOf(b.lane),
      );
    const result: ResultRow[] = [],
      groups = new Map<string, ResultRow[]>();
    const seen = new Set<string>();
    for (const row of ranked) {
      if (seen.has(row.key)) continue;
      seen.add(row.key);
      const hit = row.alternatives[0]!;
      const corroboration =
        row.kind === 'album'
          ? row.year
          : row.kind === 'song' && row.album && row.seconds
            ? norm(row.album) + '/' + row.seconds
            : '';
      // Identical-looking YouTube uploads and same-name artists retain their independent identities.
      if (!corroboration || !row.credit || hit.source === 'YouTube') {
        result.push(row);
        continue;
      }
      const key = JSON.stringify([row.kind, norm(row.title), norm(row.credit), corroboration]),
        matches = groups.get(key) ?? [];
      const other = matches.find((v) => v.alternatives.every((a) => a.source !== hit.source));
      if (other) {
        other.alternatives.push(hit);
        continue;
      }
      const copy = { ...row, alternatives: [hit] };
      matches.push(copy);
      groups.set(key, matches);
      result.push(copy);
    }
    return result;
  }
}

// Retain visible identities during pagination and slow arrivals. Fresh matches join the end
// until the listener returns to the top, where relevance order applies again.
export function keepVisibleOrder(ranked: ResultRow[], previous: ResultRow[]): ResultRow[] {
  const byIdentity = new Map<string, ResultRow>();
  for (const row of ranked)
    for (const hit of row.alternatives) byIdentity.set(hit.source + '/' + identity(hit).id, row);
  const pinned: ResultRow[] = [],
    used = new Set<ResultRow>();
  for (const old of previous) {
    const row = byIdentity.get(old.key);
    if (row && !used.has(row)) {
      used.add(row);
      pinned.push(row.key === old.key ? row : { ...row, key: old.key });
    }
  }
  return [...pinned, ...ranked.filter((row) => !used.has(row))];
}
