import { openDatabaseAsync } from 'expo-sqlite';
import { session } from '../session/native';
import { CatalogMirror } from './mirror';
import { ScopedLibrarySearch } from './search-feed';
import { readQueueScope } from '../offline/queue-journal';
import { listeningScopeKey } from '../listening/types';

function scope() {
  const value = session.listeningIdentity;
  return value && JSON.stringify([value.origin, value.serverId, value.libraryId, value.principalId, value.deviceSessionId]);
}

let storage: Promise<CatalogMirror> | undefined;
function store() {
  if (!storage) {
    storage = (async () => {
      const db = await openDatabaseAsync('cadence-catalog.sqlite');
      await db.execAsync('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
      const mirror = new CatalogMirror(db, scope, path => session.requestCatalog(path), () => session.capabilities.includes('library-baseline'));
      await mirror.initialize();
      return mirror;
    })().catch(error => { storage = undefined; throw error; });
  }
  return storage;
}

let activeSearch: {identity: string; feed: ScopedLibrarySearch} | undefined;
export function librarySearchFeed(identity: string) {
  if (!identity) return;
  if (activeSearch?.identity === identity) return activeSearch.feed;
  activeSearch?.feed.dispose();
  const feed = new ScopedLibrarySearch(identity, {store, request: path => session.requestCatalog(path),
    connected: () => session.isConnected && scope() === identity,
    allowed: async () => {
      const live = scope();
      return live ? live === identity : listeningScopeKey(await readQueueScope()) === identity;
    }});
  activeSearch = {identity,feed};
  return feed;
}

const lastCheck = new Map<string, number>();
let pendingImport: {scope: string} | undefined;
export function libraryCatalogChanged() {
  const identity = scope();
  if (!identity) return;
  if (activeSearch?.identity === identity) { activeSearch.feed.dispose(); activeSearch = undefined; }
  const change = pendingImport = {scope: identity};
  void store().then(mirror => mirror.syncAfterImport(identity)).then(() => {
    if (pendingImport === change) pendingImport = undefined;
  }).catch(() => { /* Keep using the server for this account until a later sync succeeds. */ });
}
export { libraryCatalogChanged as libraryImportCompleted };
function checkChanges(mirror: CatalogMirror, identity: string) {
  if (Date.now() - (lastCheck.get(identity) ?? 0) <= 30_000) return;
  lastCheck.set(identity, Date.now());
  const change = pendingImport;
  const sync = change?.scope === identity ? mirror.syncAfterImport(identity) : mirror.sync(identity);
  void sync.then(() => { if (change?.scope === identity && pendingImport === change) pendingImport = undefined; }).catch(() => { /* Resume from the committed cursor on a later request. */ });
}
export async function recentlyAddedAlbums() {
  const identity = scope();
  if (!identity) return [];
  const mirror = await store();
  if (scope() !== identity) return [];
  const albums = await mirror.newestAlbums(identity);
  return scope() === identity ? albums : [];
}

export async function cachedLibraryTracks(ids: readonly string[]) {
  const identity = scope();
  if (!identity || !ids.length) return [];
  try {
    const mirror = await store();
    if (scope() !== identity) return [];
    checkChanges(mirror, identity);
    if (pendingImport?.scope === identity) return [];
    const tracks = await mirror.tracksById(ids, identity);
    return identity === scope() && pendingImport?.scope !== identity ? tracks : [];
  } catch { return []; }
}
export async function cachedMixTracks(active: () => boolean) {
  const identity = scope();
  if (!identity || pendingImport?.scope === identity) return;
  try {
    const mirror = await store();
    checkChanges(mirror, identity);
    const tracks = await mirror.mixTracks(identity, active);
    if (identity === scope() && pendingImport?.scope !== identity && active()) return tracks;
  } catch { /* The server can supply a fresh catalog when the mirror is unavailable. */ }
}

export async function requestLibraryPage(path: string): Promise<unknown> {
  const identity = scope();
  if (!identity || !path.startsWith('/tracks?')) return session.requestCatalog(path);
  let mirror: CatalogMirror;
  try { mirror = await store(); }
  catch { return session.requestCatalog(path); }
  if (scope() !== identity) throw new Error('Catalog scope changed');
  checkChanges(mirror, identity);
  if (pendingImport?.scope === identity) return session.requestCatalog(path);
  const cached = await mirror.page(path, identity);
  return cached ?? session.requestCatalog(path);
}

export async function clearLibraryCache() {
  activeSearch?.feed.dispose(); activeSearch = undefined;
  const mirror = await store();
  pendingImport = undefined;
  lastCheck.clear();
  await mirror.clear();
}
