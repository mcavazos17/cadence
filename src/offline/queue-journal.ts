import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { AudioPlaylist } from 'expo-audio';
import type { MediaQueueItem } from '../contracts/playback';
import { journalDescriptor, parseJournal, type SavedQueue } from './queue-model';
import { parseNativeContext, type NativeProgressContext } from '../listening/native-checkpoint';
import type { ListeningScope } from '../listening/types';

interface JournalModule {
  journalAttach?(playlist: AudioPlaylist, descriptor: string): void;
  journalDetach?(playlist: AudioPlaylist): void;
  journalRead?(): Promise<string>;
  journalPrepareReapproval?(): Promise<string>;
  journalClear?(): Promise<string>;
  journalSetSpoken?(playlist: AudioPlaylist, descriptor: string | null): boolean;
  scope?(): Promise<string>;
}
const native = Platform.OS === 'android' ? requireOptionalNativeModule<JournalModule>('CadenceOffline') : null;
let activePlaylist: AudioPlaylist | undefined;
// Older binaries remain playable; native queue persistence requires the updated Android module.
export function queueJournalAttach(playlist: AudioPlaylist, items: readonly MediaQueueItem[]): void {
  activePlaylist = playlist;
  try { native?.journalAttach?.(playlist, journalDescriptor(items)); } catch { /* Never log source-bearing bridge errors. */ }
}
export function queueJournalDetach(playlist: AudioPlaylist): void {
  try { native?.journalDetach?.(playlist); } catch { /* Playback teardown must still finish. */ }
  if (activePlaylist === playlist) activePlaylist = undefined;
}
/** Broker-owned retained local identity; never refreshes or asks the network. */
export async function readQueueScope(): Promise<ListeningScope | undefined> {
  if (!native?.scope) return;
  const raw = await native.scope();
  if (raw.length > 8192) throw new Error('The saved account could not be read.');
  const result = JSON.parse(raw) as { ok?: boolean; value?: Record<string, unknown> };
  if (!result.ok) throw new Error('The saved account could not be read.');
  if (!result.value) return;
  const scope = result.value;
  for (const key of ['origin', 'serverId', 'principalId', 'libraryId', 'sessionId']) {
    if (typeof scope[key] !== 'string' || !scope[key] || (scope[key] as string).length > 2048 || /[\x00-\x1f\x7f]/.test(scope[key] as string)) {
      throw new Error('The saved account could not be read.');
    }
  }
  const origin = new URL(scope.origin as string);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('The saved account could not be read.');
  return { origin: origin.origin, serverId: scope.serverId as string, principalId: scope.principalId as string,
    libraryId: scope.libraryId as string, deviceSessionId: scope.sessionId as string };
}
export function setQueueSpokenContext(context: NativeProgressContext | null, resumeSequence = 0): boolean {
  if (!activePlaylist || !native?.journalSetSpoken) return false;
  if (!Number.isSafeInteger(resumeSequence) || resumeSequence < 0) throw new Error('The saved listening position is invalid.');
  const descriptor = context ? JSON.stringify({ ...parseNativeContext(context), sequenceFloor: resumeSequence }) : null;
  return native.journalSetSpoken(activePlaylist, descriptor);
}
export async function readQueueJournal(requireReadable = false): Promise<SavedQueue | undefined> {
  if (!native?.journalRead) return;
  try {
    const raw = await native.journalRead();
    if (raw.length > 65536) throw new Error();
    const result = JSON.parse(raw) as { ok?: boolean; value?: unknown };
    if (result.ok !== true || !('value' in result)) throw new Error();
    return result.value === null ? undefined : parseJournal(result.value);
  } catch {
    if (requireReadable) throw new Error('The saved queue could not be read.');
    return;
  }
}
export async function clearQueueJournal(): Promise<void> {
  if (!native?.journalClear) return;
  const raw = await native.journalClear();
  if (raw.length > 65536 || JSON.parse(raw)?.ok !== true) throw new Error('The saved queue could not be cleared.');
}

/** The native journal marks eligible streamed music while its original device session is still identifiable. */
export async function prepareQueueReapproval(): Promise<void> {
  if (!native?.journalPrepareReapproval) return;
  const failure = 'Cadence could not save your queue for device approval. Try again.';
  try {
    const raw = await native.journalPrepareReapproval();
    if (raw.length > 1024) throw new Error();
    const result = JSON.parse(raw);
    if (result?.ok !== true || typeof result.value !== 'boolean') throw new Error();
  } catch { throw new Error(failure); }
}
