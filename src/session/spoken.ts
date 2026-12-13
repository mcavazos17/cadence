export type SpokenScope = { kind: 'books' | 'shows' | 'feeds' }
  | { kind: 'book' | 'show' | 'episodes'; id: string };
export interface SpokenChapter { title: string; startSeconds: number }
export interface SpokenEntry {
  id: string;
  /** Undefined on legacy servers. Null means this exact part is currently unavailable. */
  trackId?: string | null;
  kind: 'book' | 'show' | 'feed' | 'part' | 'episode';
  title: string;
  author?: string;
  description?: string;
  durationSeconds?: number;
  publishedUtc?: string;
  chapters?: SpokenChapter[];
  artworkRef?: { kind: 'podcast-feeds' | 'podcast-episodes'; id: string };
}
export interface SpokenPage {
  items: SpokenEntry[];
  next?: string;
  title?: string;
  author?: string;
  narrator?: string;
  metadataSource?: string;
  series?: string;
  description?: string;
}
function bookAttribution(credit: unknown): { metadataSource?: string } {
  if (!credit || typeof credit !== 'object') return {};
  const fields = credit as { narratorSource?: unknown; descriptionSource?: unknown; descriptionCredit?: { label?: unknown } };
  const parts = [fields.narratorSource, fields.descriptionSource, fields.descriptionCredit?.label]
    .filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 150);
  return parts.length ? { metadataSource: [...new Set(parts)].join(' · ') } : {};
}
export interface SpokenSelection {
  entry: SpokenEntry;
  /** The bounded remainder of an ordered book, starting with entry. */
  parts?: readonly SpokenEntry[];
  allParts?: readonly SpokenEntry[];
  entity?: { kind: 'books' | 'episodes' | 'rss'; id: string };
  resume?: boolean;
  mediaKind: 'audiobook' | 'podcast';
  collectionTitle: string;
  collectionAuthor?: string;
  collectionNarrator?: string;
  /** Set only when the selection came from the complete book detail. */
  completeBook?: boolean;
  startSeconds: number;
}
export class SpokenError extends Error {
  constructor() { super('This collection could not be loaded. Try again.'); }
}
export class SpokenPartUnavailable extends Error {
  constructor() { super('This part is unavailable. Choose another part or try again when its audio is back online.'); }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(value: unknown): string { if (typeof value !== 'string' || !uuid.test(value)) throw new SpokenError(); return value; }
function obj(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SpokenError(); return value as Record<string, unknown>; }
function str(value: unknown, optional = false): string | undefined { if (optional && value == null) return undefined; if (typeof value !== 'string' || value.length > 16000) throw new SpokenError(); return value; }
function time(value: unknown): number | undefined { if (value == null) return undefined; if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new SpokenError(); return value; }
function list(value: unknown, limit: number): unknown[] { if (!Array.isArray(value) || value.length > limit) throw new SpokenError(); return value; }

export function spokenPath(scope: SpokenScope, next = ''): string {
  switch (scope.kind) {
    case 'books': case 'shows': return `/spoken/${scope.kind}?take=100${next ? `&after=${id(next)}` : ''}`;
    case 'book': case 'show': if (next) throw new SpokenError(); return `/spoken/${scope.kind === 'book' ? 'books' : 'shows'}/${id(scope.id)}`;
    case 'feeds': if (next) throw new SpokenError(); return '/podcasts/feeds';
    case 'episodes': {
      if (next && (!/^\d+$/.test(next) || !Number.isSafeInteger(Number(next)))) throw new SpokenError();
      return `/podcasts/feeds/${id(scope.id)}/episodes?take=100&offset=${next || '0'}`;
    }
  }
}

export function parseSpoken(raw: unknown, scope: SpokenScope): SpokenPage {
  const data = obj(raw);
  if (scope.kind === 'book' || scope.kind === 'show') {
    if (id(data.id) !== scope.id || data.kind !== (scope.kind === 'book' ? 'books' : 'shows')) throw new SpokenError();
    let chapterCount = 0;
    const items = list(data.parts, 512).map(value => {
      const part = obj(value), duration = time(part.durationMs);
      let last = -1;
      const chapters = list(part.chapters, 4096).map(rawChapter => {
        const chapter = obj(rawChapter), start = time(chapter.startMs);
        if (start === undefined || start <= last || (duration !== undefined && start >= duration) || ++chapterCount > 4096) throw new SpokenError();
        last = start;
        return { title: str(chapter.title)!, startSeconds: start / 1000 };
      });
      return { kind: 'part' as const, id: id(part.assetId), title: str(part.title)!, description: str(part.description, true),
        ...(part.trackId === undefined ? {} : { trackId: part.trackId === null ? null : id(part.trackId) }),
        durationSeconds: duration === undefined ? undefined : duration / 1000, publishedUtc: str(part.publishedUtc, true), chapters };
    });
    if (new Set(items.map(item => item.id)).size !== items.length) throw new SpokenError();
    return { items, title: str(data.title), author: str(data.author, true), narrator: str(data.narrator, true),
      series: str(data.series, true), description: str(data.description, true), ...bookAttribution(data.metadataCredit) };
  }
  const items = list(data.items, 100).map((value: unknown) => {
    const item = obj(value);
    const kind = scope.kind === 'books' ? 'book' : scope.kind === 'shows' ? 'show' : scope.kind === 'feeds' ? 'feed' : 'episode';
    if (scope.kind === 'episodes' && id(item.feedId) !== scope.id) throw new SpokenError();
    return { kind, id: id(item.id), title: str(item.title)!, author: str(item.author, true), description: str(item.description, true),
      durationSeconds: time(item.durationSeconds), publishedUtc: str(item.publishedUtc, true),
      ...(item.hasArtwork === true && (kind === 'feed' || kind === 'episode') ? { artworkRef: { kind: kind === 'feed' ? 'podcast-feeds' : 'podcast-episodes', id: id(item.id) } } : {}) } as SpokenEntry;
  });
  if (new Set(items.map(item => item.id)).size !== items.length) throw new SpokenError();
  let next: string | undefined;
  if (scope.kind === 'books' || scope.kind === 'shows') next = data.nextCursor == null ? undefined : id(data.nextCursor);
  if (scope.kind === 'episodes' && data.nextOffset != null) {
    if (!Number.isSafeInteger(data.nextOffset) || (data.nextOffset as number) < 1) throw new SpokenError();
    next = String(data.nextOffset);
  }
  return { items, next };
}
export function parsePodcastDetail(raw: unknown, expectedId: string, feedId?: string): SpokenEntry {
  const data = obj(raw); if (id(data.id) !== expectedId) throw new SpokenError();
  return parseSpoken({ items: [data] }, feedId ? { kind: 'episodes', id: feedId } : { kind: 'feeds' }).items[0]!;
}

export interface SpokenSnapshot extends SpokenPage { scope: SpokenScope; revision: number; loading: boolean; loadingMore: boolean; error?: string }
export class SpokenPager {
  private revision = 0;
  private loadedPages = 0;
  private listeners = new Set<() => void>();
  private state: SpokenSnapshot;
  constructor(private request: (path: string) => Promise<unknown>, scope: SpokenScope) { this.state = { scope, revision: 0, items: [], loading: false, loadingMore: false }; }
  getSnapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private publish(next: SpokenSnapshot) { this.state = next; for (const fn of this.listeners) fn(); }
  clear() { ++this.revision; this.loadedPages = 0; this.publish({ scope: this.state.scope, revision: this.revision, items: [], loading: false, loadingMore: false }); }
  select(scope: SpokenScope) {
    const revision = ++this.revision;
    this.loadedPages = 0;
    this.publish({ scope, revision, items: [], loading: true, loadingMore: false });
    return this.fetch(scope, '', revision);
  }
  refresh() {
    if (this.state.loading || this.state.loadingMore) return Promise.resolve();
    const revision = ++this.revision;
    this.publish({ ...this.state, revision, loading: true, error: undefined });
    return this.fetch(this.state.scope, '', revision, this.loadedPages);
  }
  more() {
    if (!this.state.next || this.state.loading || this.state.loadingMore) return Promise.resolve();
    this.publish({ ...this.state, loadingMore: true, error: undefined });
    return this.fetch(this.state.scope, this.state.next, this.revision);
  }
  private async fetch(scope: SpokenScope, next: string, revision: number, restorePages = 1) {
    try {
      const previousPages = next ? this.loadedPages : 0;
      const items = new Map((next ? this.state.items : []).map(item => [item.id, item]));
      const seen = new Set<string>();
      let page: SpokenPage;
      do {
        seen.add(next);
        page = parseSpoken(await this.request(spokenPath(scope, next)), scope);
        if (revision !== this.revision) return;
        if (page.next && (seen.has(page.next) || (scope.kind === 'episodes' && Number(page.next) <= Number(next)))) throw new SpokenError();
        page.items.forEach(item => items.set(item.id, item));
        next = page.next ?? '';
      } while (next && seen.size < restorePages);
      this.loadedPages = previousPages + seen.size;
      this.publish({ ...page, scope, revision, items: [...items.values()], loading: false, loadingMore: false });
    } catch {
      if (revision === this.revision) this.publish({ ...this.state, loading: false, loadingMore: false, error: new SpokenError().message });
    }
  }
}
