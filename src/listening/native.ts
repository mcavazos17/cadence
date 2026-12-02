import { uuid } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { session } from '../session/native';
import { SessionError } from '../session/client';
import { ListeningError, ListeningJournal } from './journal';
import { readQueueScope } from '../offline/queue-journal';
import { cachedBook } from './book-cache-native';
import { bookAtPart } from './book-details';
import { listeningScopeKey, type ProgressEntity } from './types';
import { parseSpoken, spokenPath } from '../session/spoken';

/** Old downloads may predate cached chapters. Fill them in when paired and reachable. */
export async function getPlaybackBook(id: string, partId: string, offline: boolean, lastPartId?: string) {
  const identity = session.listeningIdentity ?? await readQueueScope();
  if (!identity) return;
  let page = await cachedBook(identity, id);
  const matches = page?.items.some(item => item.id === partId) && (!lastPartId || page.items.at(-1)?.id === lastPartId);
  if (!matches && session.isConnected && listeningScopeKey(identity) === listeningScopeKey(session.listeningIdentity)) {
    const scope = { kind: 'book' as const, id };
    page = parseSpoken(await session.requestCatalog(spokenPath(scope)), scope);
  }
  if (!page || (lastPartId && page.items.at(-1)?.id !== lastPartId) ||
      listeningScopeKey(identity) !== listeningScopeKey(session.listeningIdentity ?? await readQueueScope())) return;
  return bookAtPart(page, id, partId, offline);
}

const options: SecureStore.SecureStoreOptions = {
  keychainService: 'com.cadence.mobile.listening.v1',
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
let active: { identity: string; journal: ListeningJournal } | undefined;

/** Local journal writes use the existing native secure store's acknowledged commit. */
export async function getListeningJournal(): Promise<ListeningJournal | undefined> {
  const scope = await readQueueScope();
  if (!scope) { active = undefined; return undefined; }
  const identity = JSON.stringify(scope);
  if (active?.identity === identity) return active.journal;
  const connected = () => {
    if (!session.isConnected) throw new ListeningError('network');
    if (listeningScopeKey(session.listeningIdentity) !== listeningScopeKey(scope)) throw new ListeningError('superseded');
  };
  const journal = new ListeningJournal(scope, {
    currentScope: readQueueScope,
    get: entity => { connected(); return session.getProgress(entity); },
    post: (entity, write) => { connected(); return session.writeProgress(entity, write); },
  }, {
    read: key => SecureStore.getItemAsync(key, options),
    write: (key, value) => SecureStore.setItemAsync(key, value, options),
  }, () => uuid.v4());
  active = { identity, journal };
  return journal;
}

/** Read-only shelf projection. Opening the list never mutates or rebases a progress lane. */
export async function readShelfProgress(entity: ProgressEntity) {
  const journal = await getListeningJournal();
  if (!journal) return session.getProgress(entity);
  const view = await journal.load(entity);
  if (view.pending.length || view.protectedLocal || !session.isConnected) return view.local;
  try {
    const remote = await session.getProgress(entity);
    const latest = journal.getSnapshot(entity);
    return latest && (latest.pending.length || latest.protectedLocal || latest.local.revision > remote.revision) ? latest.local : remote;
  } catch (error) {
    if (error instanceof SessionError && error.code === 'network' && listeningScopeKey(await readQueueScope()) === listeningScopeKey(journal.scope) && view.local.revision) return view.local;
    throw error;
  }
}
