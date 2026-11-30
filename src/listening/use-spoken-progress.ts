import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { playback } from '../playback';
import type { PlaybackSnapshot } from '../contracts/playback';
import type { SpokenSelection } from '../session/spoken';
import { getListeningJournal } from './native';
import type { ListeningJournal, ListeningSnapshot } from './journal';
import type { NativeProgressContext } from './native-checkpoint';
import { ListeningPlaybackRecorder } from './playback-recorder';
import { resumeSpokenSelection } from './selection';
import type { ProgressPoint, ProgressEntity } from './types';
import { readQueueJournal, setQueueSpokenContext } from '../offline/queue-journal';
import { matchesNativeQueue, recoverNativeListening, recoveredSelection, type RecoveredListening } from './recovery';
import { OfflineSpokenError, type OfflineSpokenPlan } from './offline-spoken';
import { boundedPositionMs, MAX_POSITION_SECONDS, resumePositionMs } from './position';

export interface BookmarkContext {
  entity: ProgressEntity; partId: string; positionMs: number;
  jump: (partId: string, positionMs: number) => Promise<void>;
}

export interface PreparedSpoken { selection: SpokenSelection; journal?: ListeningJournal; point?: ProgressPoint;
  lastPartId?: string; offlinePartId?: string; retry?: (selection: SpokenSelection) => Promise<void> }
export interface ListeningPresentation {
  book?: SpokenSelection;
  message?: string;
  conflict?: { local: string; remote: string; keepLocal: () => Promise<void>; useRemote: () => Promise<void> };
  markComplete?: () => Promise<void>;
  chapter?: { title: string; endSeconds: number };
  bookmarks?: BookmarkContext;
}
const label = (point: ProgressPoint, selection: SpokenSelection) => {
  const part = (selection.allParts ?? selection.parts ?? [selection.entry]).find(item => item.id === point.partId);
  const seconds = Math.floor(point.positionMs / 1000);
  return `${part?.title || selection.entry.title} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}${point.completed ? ' · Finished' : ''}`;
};

export function useSpokenProgress(snapshot: PlaybackSnapshot, enabled: boolean, retry: (selection: SpokenSelection) => Promise<void>) {
  const [message, setMessage] = useState<string>();
  const [active, setActive] = useState<{ selection: SpokenSelection; journal: ListeningJournal; lastPartId: string;
    offlinePartId?: string; retry?: (selection: SpokenSelection) => Promise<void> }>();
  const [view, setView] = useState<ListeningSnapshot>();
  const current = useRef(snapshot); current.current = snapshot;
  const lifecycle = useRef(0);
  const resume = useRef<() => Promise<void>>(async () => undefined);
  const [recorder] = useState(() => new ListeningPlaybackRecorder(Date.now, () => setMessage('Your listening position could not be saved. Try again before closing Cadence.')));
  useEffect(() => { if (!enabled) { recorder.clear(); setActive(undefined); setView(undefined); } }, [enabled, recorder]);
  useEffect(() => {
    recorder.observe(snapshot);
    // A book with conflicting saved positions waits for a choice while the old song is still in the queue.
    const entity = active?.selection.entity;
    if (entity && snapshot.queue[snapshot.index]?.mediaKind === 'music' && !active.journal.getSnapshot(entity)?.conflict) {
      setActive(undefined); setView(undefined);
    }
  }, [active, recorder, snapshot]);
  useEffect(() => {
    if (!active?.selection.entity) return;
    const { journal, selection } = active;
    const changed = () => {
      const next = journal.getSnapshot(selection.entity!);
      setView(next);
      if (next?.conflict) { recorder.clear(); setQueueSpokenContext(null); void playback.pause().catch(() => undefined); }
      else if (next?.nativeContext && matchesNativeQueue(next.nativeContext, current.current)) setQueueSpokenContext(next.nativeContext);
    };
    changed(); return journal.subscribe(changed);
  }, [active, recorder]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') void recorder.checkpoint(current.current);
      else void resume.current().catch(() => setMessage('Your listening position could not be recovered. Keep Cadence open and try again.'));
    });
    return () => listener.remove();
  }, [recorder]);

  async function prepare(selection: SpokenSelection): Promise<PreparedSpoken | undefined> {
    ++lifecycle.current;
    await recover();
    // Selection may fetch a newer server point before resolving the next queue.
    // The previous player must no longer record against that newly read revision.
    recorder.clear(); setQueueSpokenContext(null); setActive(undefined); setView(undefined);
    setMessage(undefined);
    const journal = enabled && selection.entity ? await getListeningJournal() : undefined;
    if (!journal || !selection.entity) return { selection };
    let loaded;
    try { loaded = await journal.refresh(selection.entity); }
    catch {
      loaded = await journal.load(selection.entity);
      setMessage('Using the position saved on this device. It will sync when your server is available.');
    }
    if (loaded.conflict) { setActive({ selection, journal, lastPartId: (selection.allParts ?? selection.parts ?? [selection.entry]).at(-1)!.id }); setView(loaded); return undefined; }
    return { selection: resumeSpokenSelection(selection, loaded.local), journal, point: loaded.local };
  }
  async function persistStart(prepared: PreparedSpoken, partIds: readonly string[], queueReady?: Promise<void>) {
    const { selection, journal, point } = prepared;
    if (!journal || !selection.entity) return;
    const parts = selection.allParts ?? selection.parts ?? [selection.entry];
    const lastPartId = prepared.lastPartId ?? parts.at(-1)!.id;
    return journal.bindNative(selection.entity, partIds, lastPartId, () => {
      const playing = playback.getSnapshot();
      const decoded = playing.queue[playing.index]?.id === selection.entry.id && playing.durationSeconds > 0 ? playing.durationSeconds : undefined;
      const duration = selection.entity?.kind === 'rss' ? decoded : selection.entry.durationSeconds;
      return { action: point?.completed ? 'reopen' : selection.resume ? 'advance' : 'seek', partId: selection.entry.id,
        positionMs: boundedPositionMs(selection.startSeconds, duration) };
    }, queueReady);
  }
  async function activate(prepared: PreparedSpoken, notice?: string, current: () => boolean = () => true, saved?: NativeProgressContext) {
    if (!current()) return;
    if (notice) setMessage(notice);
    const { selection, journal } = prepared;
    if (!journal || !selection.entity) { recorder.clear(); setActive(undefined); setView(undefined); return; }
    const context = saved ?? await persistStart(prepared, playback.getSnapshot().queue.map(item => item.id));
    if (!current()) return;
    if (!context || !matchesNativeQueue(context, playback.getSnapshot())) throw Error('The listening queue changed before playback.');
    setQueueSpokenContext(context);
    const parts = selection.allParts ?? selection.parts ?? [selection.entry];
    const lastPartId = context.lastPartId;
    recorder.begin(selection.entity, journal, parts.map(item => item.id), new Map(parts.flatMap(item => item.durationSeconds === undefined ? [] : [[item.id, item.durationSeconds]])));
    setActive({ selection, journal, lastPartId, offlinePartId: prepared.offlinePartId, retry: prepared.retry }); setView(journal.getSnapshot(selection.entity));
    void journal.flush(selection.entity).catch(() => setMessage('Your position is saved on this device and is waiting to sync.'));
  }
  async function prepareOffline(plan: OfflineSpokenPlan, retryOffline: (selection: SpokenSelection) => Promise<void>, requested?: SpokenSelection): Promise<PreparedSpoken | undefined> {
    ++lifecycle.current; await recover(); recorder.clear(); setQueueSpokenContext(null); setMessage(plan.notice);
    const item = plan.item;
    if (item.mediaKind === 'music') throw new OfflineSpokenError('Choose music directly from Downloads.');
    const selection = plan.selection ?? { entry: { id: item.id, kind: 'part' as const, title: item.title, author: item.artist, durationSeconds: item.durationSeconds },
      mediaKind: item.mediaKind, collectionTitle: item.albumTitle || item.title, startSeconds: 0, resume: false };
    if (requested && (requested.entry.id !== item.id || requested.entity?.id !== selection.entity?.id || requested.entity?.kind !== selection.entity?.kind)) {
      throw new OfflineSpokenError('That saved position is in another part. Download that part to continue offline.');
    }
    const journal = selection.entity ? await getListeningJournal() : undefined;
    if (!journal || !selection.entity) return { selection };
    const loaded = await journal.load(selection.entity);
    const lastPartId = plan.lastPartId!;
    if (loaded.conflict) { setActive({ selection, journal, lastPartId, offlinePartId: item.id, retry: retryOffline }); setView(loaded); return; }
    const resume = requested?.resume !== false && loaded.local.partId === item.id && !loaded.local.completed;
    const duration = selection.entity.kind === 'rss' || item.durationKind === 'estimate' ? undefined : item.durationSeconds;
    const startSeconds = requested?.resume === false ? requested.startSeconds : resume ? resumePositionMs(loaded.local.positionMs, duration) / 1000 : 0;
    if (!Number.isFinite(startSeconds) || startSeconds < 0 || startSeconds > MAX_POSITION_SECONDS || (duration !== undefined && startSeconds > duration)) {
      throw new OfflineSpokenError('The saved position is outside this downloaded part. Open the book in Library to choose a position.');
    }
    if (!resume && loaded.local.partId && loaded.local.partId !== item.id) setMessage('Your saved position is in another part. Playing this selected downloaded part from the beginning.');
    return { selection: { ...selection, startSeconds, resume }, journal, point: loaded.local, lastPartId,
      offlinePartId: item.id, retry: retryOffline };
  }
  async function clear() {
    ++lifecycle.current;
    const recovered = await recover();
    if (!recovered) await recorder.checkpoint(current.current);
    setQueueSpokenContext(null);
    recorder.clear(); setActive(undefined); setView(undefined); setMessage(undefined);
  }
  async function recover(stillCurrent: () => boolean = () => true): Promise<RecoveredListening | undefined> {
    const generation = lifecycle.current;
    const owns = () => generation === lifecycle.current && stillCurrent();
    const journal = await getListeningJournal();
    return recoverNativeListening(journal, readQueueJournal, owns);
  }
  async function reattach(recovered: RecoveredListening | undefined, stillCurrent: () => boolean = () => true) {
    if (!recovered || !stillCurrent()) return;
    const { checkpoint, journal } = recovered;
    const selected = recoveredSelection(checkpoint, playback.getSnapshot(), active?.selection);
    const next = journal.getSnapshot(checkpoint.entity);
    if (!selected || next?.nativeContext?.bindingId !== checkpoint.bindingId) return;
    const parts = selected.allParts!;
    if (next.conflict) { recorder.clear(); setQueueSpokenContext(null); await playback.pause(); }
    else {
      setQueueSpokenContext(next.nativeContext, checkpoint.sequence);
      recorder.begin(checkpoint.entity, journal, parts.map(item => item.id), new Map(parts.flatMap(item => item.durationSeconds === undefined ? [] : [[item.id, item.durationSeconds]])));
    }
    if (!stillCurrent()) return;
    const sameEntity = active?.selection.entity?.kind === selected.entity?.kind && active?.selection.entity?.id === selected.entity?.id;
    setActive({ selection: selected, journal, lastPartId: checkpoint.lastPartId,
      ...(sameEntity ? { retry: active?.retry, offlinePartId: active?.offlinePartId } : {}) }); setView(next);
    void journal.flush(checkpoint.entity).catch(() => setMessage('Your position is saved on this device and is waiting to sync.'));
  }
  resume.current = async () => { const generation = lifecycle.current; const owns = () => generation === lifecycle.current;
    const recovered = await recover(owns); if (owns()) await reattach(recovered, owns); };
  async function resolve(keepLocal: boolean) {
    if (!active?.selection.entity || !view?.conflict) return;
    recorder.clear(); await playback.pause();
    const local = view.local;
    const resolved = await active.journal.resolveConflict(active.selection.entity, keepLocal ? { choice: 'apply-local', intent: {
      action: local.completed ? 'complete' : 'seek', partId: local.partId || active.selection.entry.id, positionMs: local.positionMs,
    } } : { choice: 'keep-remote' });
    if (active.offlinePartId && resolved.local.partId && resolved.local.partId !== active.offlinePartId) {
      setMessage('Kept the saved server position. Download that part to continue offline.'); return;
    }
    await (active.retry ?? retry)({ ...active.selection, resume: true });
  }
  const currentItem = snapshot.queue[snapshot.index];
  const currentPart = active && (active.selection.allParts ?? active.selection.parts ?? [active.selection.entry]).find(part => part.id === currentItem?.id);
  const chapterIndex = currentPart?.chapters?.findLastIndex(chapter => chapter.startSeconds <= snapshot.positionSeconds) ?? -1;
  const chapter = currentPart?.chapters?.[chapterIndex];
  const chapterEnd = currentPart?.chapters?.[chapterIndex + 1]?.startSeconds ?? currentPart?.durationSeconds;
  const progressDuration = active?.selection.entity?.kind === 'rss' || currentItem?.durationKind === 'estimate'
    ? snapshot.durationSeconds > 0 ? snapshot.durationSeconds : undefined : currentPart?.durationSeconds ?? currentItem?.durationSeconds;
  const presentation: ListeningPresentation = {
    book: currentPart && active?.selection.entity?.kind === 'books' ? active.selection : undefined,
    bookmarks: active?.selection.entity && currentPart && !view?.conflict ? {
      entity: active.selection.entity, partId: currentPart.id, positionMs: boundedPositionMs(snapshot.positionSeconds, progressDuration),
      jump: async (partId, positionMs) => {
        const selected = resumeSpokenSelection({ ...active.selection, resume: true }, { revision: 0, epoch: 0, partId, positionMs, completed: false });
        await (active.retry ?? retry)({ ...selected, resume: false });
      },
    } : undefined,
    chapter: chapter && chapterEnd !== undefined && chapterEnd > snapshot.positionSeconds ? { title: chapter.title, endSeconds: chapterEnd } : undefined,
    message: message || (view?.status === 'error' ? 'Your position is saved on this device. Server sync will retry when you listen again.' : undefined),
    conflict: active && view?.conflict ? { local: label(view.local, active.selection), remote: label(view.conflict.current, active.selection),
      keepLocal: () => resolve(true), useRemote: () => resolve(false) } : undefined,
    markComplete: active?.selection.entity && !view?.local.completed && !view?.conflict && active.lastPartId === currentItem?.id ? async () => {
      recorder.clear(); await playback.pause();
      setQueueSpokenContext(null);
      await active.journal.record(active.selection.entity!, { action: 'complete', partId: currentItem!.id,
        positionMs: boundedPositionMs(snapshot.positionSeconds, progressDuration) });
      await active.journal.flush(active.selection.entity!);
    } : undefined,
  };
  return { prepare, prepareOffline, persistStart, activate, clear, recover, reattach, presentation,
    pause: async () => { await playback.pause(); await recorder.checkpoint(playback.getSnapshot()); },
    seek: async (seconds: number) => { await playback.seek(seconds); await recorder.checkpoint({ ...playback.getSnapshot(), positionSeconds: seconds }, 'seek'); },
  };
}
