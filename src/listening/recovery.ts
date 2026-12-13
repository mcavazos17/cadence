import type { PlaybackSnapshot } from '../contracts/playback';
import type { SpokenEntry, SpokenSelection } from '../session/spoken';
import type { ListeningJournal } from './journal';
import { parseNativeCheckpoint, type NativeProgressCheckpoint, type NativeProgressContext } from './native-checkpoint';

export interface RecoveredListening { checkpoint: NativeProgressCheckpoint; journal: ListeningJournal }
/** Must run before queue restoration can replace the native journal file. No remote GET occurs. */
export async function recoverNativeListening(
  getJournal: () => Promise<ListeningJournal | undefined>,
  read: () => Promise<{ spoken?: NativeProgressCheckpoint } | undefined>,
  stillCurrent: () => boolean,
): Promise<RecoveredListening | undefined> {
  if (!stillCurrent()) return;
  const saved = await read();
  if (!saved?.spoken || !stillCurrent()) return;
  const journal = await getJournal();
  if (!journal || !stillCurrent()) return;
  const checkpoint = parseNativeCheckpoint(saved.spoken);
  const view = await journal.importNativeCheckpoint(checkpoint);
  if (!stillCurrent() || view.nativeContext?.bindingId !== checkpoint.bindingId) return;
  return { checkpoint, journal };
}

/** Use resolved queue metadata, including offline metadata, without making up missing titles. */
export function matchesNativeQueue(context: NativeProgressContext, snapshot: PlaybackSnapshot): boolean {
  return snapshot.queue.length === context.partIds.length && snapshot.queue.every((item, index) => item.id === context.partIds[index] &&
    item.mediaKind === (context.entity.kind === 'books' ? 'audiobook' : 'podcast'));
}
export function recoveredSelection(checkpoint: NativeProgressCheckpoint, snapshot: PlaybackSnapshot, previous?: SpokenSelection): SpokenSelection | undefined {
  if (!matchesNativeQueue(checkpoint, snapshot)) return;
  const current = snapshot.queue[snapshot.index];
  if (!current || !Number.isFinite(snapshot.positionSeconds) || snapshot.positionSeconds < 0) return;
  const previousParts = previous?.allParts ?? previous?.parts ?? (previous ? [previous.entry] : []);
  if (previous?.entity?.kind === checkpoint.entity.kind && previous.entity.id === checkpoint.entity.id &&
    checkpoint.partIds.every(id => previousParts.some(part => part.id === id))) {
    const index = previousParts.findIndex(part => part.id === current.id);
    return { ...previous, entry: previousParts[index]!, allParts: previousParts,
      parts: current.mediaKind === 'audiobook' ? previousParts.slice(index, index + 100) : undefined,
      startSeconds: snapshot.positionSeconds, resume: true };
  }
  const parts: SpokenEntry[] = snapshot.queue.map(item => ({ id: item.id, kind: checkpoint.entity.kind === 'rss' ? 'episode' : 'part',
    title: item.title, author: item.artist, durationSeconds: item.durationSeconds }));
  return { entity: checkpoint.entity, entry: parts[snapshot.index]!, parts: current.mediaKind === 'audiobook' ? parts.slice(snapshot.index) : undefined,
    allParts: parts, mediaKind: current.mediaKind as 'audiobook' | 'podcast', collectionTitle: current.albumTitle || current.title,
    collectionAuthor: current.artist,
    startSeconds: snapshot.positionSeconds, resume: true };
}
