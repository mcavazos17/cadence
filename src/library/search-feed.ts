import { catalogPath, parseCatalogPage, type CatalogEntry, type CatalogRequest } from '../session/catalog';
import { groupsFromTracks, readSearchPages, searchRecord, searchText, type LibrarySearchFeed, type LibrarySearchSnapshot, type SearchRecord } from './search';
import type { CatalogMirror } from './mirror';

interface SearchServices {
  store(): Promise<CatalogMirror>;
  allowed(): Promise<boolean>;
  connected(): boolean;
  request: CatalogRequest;
}
const freshness = 30_000;

/** A shared search index for one authenticated catalog. Typing only filters the published rows. */
export class ScopedLibrarySearch implements LibrarySearchFeed {
  private songs: SearchRecord[] = [];
  private groups: SearchRecord[] = [];
  private revision?: string;
  private directoryRevision?: string | null;
  private snapshot: LibrarySearchSnapshot = {records: [], loading: false, incomplete: true};
  private listeners = new Set<() => void>();
  private running = false;
  private disposed = false;
  private checked = 0;
  constructor(private readonly scope: string, private readonly services: SearchServices) {}
  getSnapshot = () => this.snapshot;
  subscribe = (callback: () => void) => { this.listeners.add(callback); return () => { this.listeners.delete(callback); }; };
  dispose() { this.disposed = true; this.songs = []; this.groups = []; this.publish(false, true); }
  private publish(loading = true, incomplete = true) {
    this.snapshot = {records: [...this.groups, ...this.songs], loading, incomplete};
    for (const notify of this.listeners) notify();
  }
  refresh = () => {
    if (this.disposed || this.running || Date.now() - this.checked < freshness && !this.snapshot.incomplete) return;
    this.running = true;
    this.publish();
    void this.load().catch(() => { if (!this.disposed) this.publish(false, true); }).finally(() => { this.running = false; });
  };
  // While an initial mirror is cold, return the first matching server page promptly.
  // The full index replaces this preview as soon as it is ready.
  preview = async (query: string, current: () => boolean): Promise<SearchRecord[]> => {
    if (this.songs.length || !this.snapshot.loading || this.disposed || !this.services.connected()) return [];
    const token = searchText(query).split(' ').sort((a,b) => b.length - a.length)[0];
    if (!token || !current()) return [];
    const scope = {kind:'tracks' as const,query:token};
    const raw = await this.services.request(catalogPath(scope));
    if (!current() || this.disposed || !this.services.connected()) return [];
    return parseCatalogPage(raw, scope).items.filter(item => item.available).map(searchRecord);
  };
  private async load() {
    const {services, scope} = this;
    const current = () => !this.disposed;
    const online = () => current() && services.connected();
    const allowed = async () => current() && await services.allowed() && current();
    if (!await allowed()) { this.dispose(); return; }
    const db = await services.store().catch(() => undefined);
    const loadSongs = async () => {
      const version = await db?.searchRevision(scope);
      if (!version) return false;
      if (this.revision === version) return true;
      const songs: SearchRecord[] = [];
      const loaded = await db!.readSearchTracks(scope, current, page => {
        for (const item of page) songs.push(searchRecord(item));
      });
      if (!loaded || !await allowed()) return false;
      this.revision = loaded; this.songs = songs;
      if (this.directoryRevision === undefined) this.groups = groupsFromTracks(songs).map(searchRecord);
      this.publish(); return true;
    };
    const cachedGroups = await db?.searchDirectory(scope);
    if (cachedGroups && this.directoryRevision !== cachedGroups.Revision && await allowed()) {
      const data = JSON.parse(cachedGroups.Data) as CatalogEntry[];
      this.groups = data.map(searchRecord); this.directoryRevision = cachedGroups.Revision; this.publish();
    }
    let songsReady = await loadSongs();
    let groupsReady = this.directoryRevision !== undefined;
    if (!online()) { if (await allowed()) this.publish(false, !(songsReady && groupsReady)); return; }
    // Keep the last published rows visible through a transient network failure. A missing
    // or incompatible change feed falls back to ordinary catalog pages on older servers.
    const refreshSongs = async () => {
      if (db) {
        try {
          await db.sync(scope);
          if (!online()) return false;
          if (await loadSongs()) return true;
        } catch { if (songsReady) return false; }
      }
      const songs = new Map<string, SearchRecord>();
      await readSearchPages({kind:'tracks', query:''}, services.request, online, items => {
        for (const item of items) songs.set(item.id, searchRecord(item));
        if (!songsReady && (songs.size <= 100 || songs.size % 1000 === 0)) { this.songs = [...songs.values()]; this.publish(); }
      });
      if (!online()) return false;
      this.songs = [...songs.values()]; this.revision = undefined; this.publish(); return true;
    };
    let directoryToSave: {revision: string | undefined; data: string} | undefined;
    const refreshGroups = async (revision: string | undefined) => {
      // A previously published directory can be reused only when the catalog
      // checkpoint has been confirmed current by the same sync.
      const rows: CatalogEntry[] = [];
      await Promise.all((['artists', 'albums'] as const).map(kind =>
        readSearchPages({kind}, services.request, online, items => { rows.push(...items); })));
      if (!online()) return false;
      const unique = [...new Map(rows.map(row => [row.kind + '/' + row.id, row])).values()];
      this.groups = unique.map(searchRecord);
      this.directoryRevision = null;
      this.publish();
      // Label with the checkpoint known before paging. A concurrent change then
      // forces a reread, even when it happens during the last server page.
      directoryToSave = {revision, data: JSON.stringify(unique)};
      this.directoryRevision = revision ?? null;
      return true;
    };
    const startRevision = await db?.searchRevision(scope);
    if (!groupsReady || !startRevision || this.directoryRevision !== startRevision) {
      [songsReady, groupsReady] = await Promise.all([refreshSongs().catch(() => false), refreshGroups(startRevision).catch(() => false)]);
    } else {
      songsReady = await refreshSongs().catch(() => false);
      const currentRevision = await db?.searchRevision(scope);
      if (online() && this.directoryRevision !== currentRevision) groupsReady = await refreshGroups(currentRevision).catch(() => false);
    }
    if (!await allowed()) { this.dispose(); return; }
    if (db && online() && directoryToSave) {
      await db.saveSearchDirectory(scope, directoryToSave.revision, directoryToSave.data);
    }
    if (!await allowed()) { this.dispose(); return; }
    this.checked = Date.now(); this.publish(false, !(songsReady && groupsReady));
  }
}
