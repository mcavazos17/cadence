import { openDatabaseAsync } from 'expo-sqlite';
import { session } from '../session/native';
import { CatalogMirror } from './mirror';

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
      const mirror = new CatalogMirror(db, scope, path => session.requestCatalog(path));
      await mirror.initialize();
      return mirror;
    })().catch(error => { storage = undefined; throw error; });
  }
  return storage;
}

const lastCheck = new Map<string, number>();
let pendingImport: {scope: string} | undefined;
export function libraryCatalogChanged() {
  const identity = scope();
  if (!identity) return;
  const change = pendingImport = {scope: identity};
  void store().then(mirror => mirror.syncAfterImport(identity)).then(() => {
    if (pendingImport === change) pendingImport = undefined;
  }).catch(() => { /* Keep using the server for this account until a later sync succeeds. */ });
}
export { libraryCatalogChanged as libraryImportCompleted };
export async function requestLibraryPage(path: string): Promise<unknown> {
  const identity = scope();
  if (!identity || !path.startsWith('/tracks?')) return session.requestCatalog(path);
  let mirror: CatalogMirror;
  try { mirror = await store(); }
  catch { return session.requestCatalog(path); }
  if (scope() !== identity) throw new Error('Catalog scope changed');
  if (Date.now() - (lastCheck.get(identity) ?? 0) > 30_000) {
    lastCheck.set(identity, Date.now());
    const change = pendingImport;
    const sync = change?.scope === identity ? mirror.syncAfterImport(identity) : mirror.sync(identity);
    void sync.then(() => { if (pendingImport === change) pendingImport = undefined; }).catch(() => { /* A later foreground request resumes from the committed cursor. */ });
  }
  if (pendingImport?.scope === identity) return session.requestCatalog(path);
  const cached = await mirror.page(path, identity);
  return cached ?? session.requestCatalog(path);
}

export async function clearLibraryCache() {
  const mirror = await store();
  pendingImport = undefined;
  lastCheck.clear();
  await mirror.clear();
}
