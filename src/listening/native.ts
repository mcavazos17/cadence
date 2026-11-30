import { uuid } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { session } from '../session/native';
import { ListeningError, ListeningJournal } from './journal';
import { readQueueScope } from '../offline/queue-journal';
import type { ListeningScope } from './types';

const options: SecureStore.SecureStoreOptions = {
  keychainService: 'com.cadence.mobile.listening.v1',
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
let active: { identity: string; journal: ListeningJournal } | undefined;

/** Local journal writes use the existing native secure store's acknowledged commit. */
const scopeKey = (scope: ListeningScope | undefined) => scope && JSON.stringify([scope.origin, scope.serverId, scope.libraryId, scope.principalId, scope.deviceSessionId]);
export async function getListeningJournal(): Promise<ListeningJournal | undefined> {
  const scope = await readQueueScope();
  if (!scope) { active = undefined; return undefined; }
  const identity = JSON.stringify(scope);
  if (active?.identity === identity) return active.journal;
  const connected = () => {
    if (!session.isConnected) throw new ListeningError('network');
    if (scopeKey(session.listeningIdentity) !== scopeKey(scope)) throw new ListeningError('superseded');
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
