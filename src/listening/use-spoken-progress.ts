import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { playback } from '../playback';
import type { PlaybackSnapshot } from '../contracts/playback';
import type { SpokenSelection } from '../session/spoken';
import { getListeningJournal, getPlaybackBook } from './native';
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
  jump: (partId: string, positionMs: number, play?: boolean) => Promise<void>;
}

type StartSpoken = (selection: SpokenSelection, play?: boolean) => Promise<void>;
export interface PreparedSpoken { selection: SpokenSelection; journal?: ListeningJournal; point?: ProgressPoint;
  lastPartId?: string; offlinePartId?: string; retry?: StartSpoken }
export interface ListeningPresentation {
  atPosition?: (snapshot: PlaybackSnapshot) => Pick<ListeningPresentation, 'chapter' | 'bookmarks' | 'savedPlaces'>;
  book?: SpokenSelection;
  message?: string;
  savedPlaces?: SavedPlacesContext;
  markComplete?: () => Promise<void>;
  chapter?: { title: string; endSeconds: number };
  bookmarks?: BookmarkContext;
}
export interface SavedPlacesContext {
  entity: ProgressEntity;
  current: string;
  alternatives: readonly { id: string; label: string; source: string; completed: boolean; restore: () => Promise<void> }[];
}
const label = (point: ProgressPoint, selection: SpokenSelection) => {
  const part = (selection.allParts ?? selection.parts ?? [selection.entry]).find(item => item.id === point.partId);
  const offset = point.positionMs / 1000;
  const chapter = part?.chapters?.findLast(mark => mark.startSeconds <= offset);
  const seconds = Math.floor(offset - (chapter?.startSeconds ?? 0));
  return `${chapter?.title || part?.title || 'Another part'} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}${point.completed ? ' · Finished' : ''}`;
};

export function useSpokenProgress(snapshot: PlaybackSnapshot, enabled: boolean, retry: StartSpoken) {
  const [message, setMessage] = useState<string>();
  const [active, setActive] = useState<{ selection: SpokenSelection; journal: ListeningJournal; lastPartId: string;
    offlinePartId?: string; retry?: StartSpoken }>();
  const [view, setView] = useState<ListeningSnapshot>();
  const [displayBook, setDisplayBook] = useState<{ queue: PlaybackSnapshot['queue']; selection: SpokenSelection }>();
  const activeRef = useRef(active); activeRef.current = active;
  const lifecycle = useRef(0);
  const resume = useRef<() => Promise<void>>(async () => undefined);
  const [recorder] = useState(() => new ListeningPlaybackRecorder(Date.now, () => setMessage('Your listening position could not be saved. Try again before closing Cadence.')));
  useEffect(() => { if (!enabled) { recorder.clear(); setActive(undefined); setView(undefined); } }, [enabled, recorder]);
  useEffect(() => {
    const record = () => recorder.observe(playback.getSnapshot());
    const unsubscribe = playback.subscribe(record);
    record();
    return unsubscribe;
  }, [recorder]);
  useEffect(() => {
    if (active && snapshot.queue[snapshot.index]?.mediaKind === 'music') {
      setActive(undefined); setView(undefined);
    }
  }, [active, recorder, snapshot]);
  useEffect(() => {
    if (!active?.selection.entity) return;
    const { journal, selection } = active;
    const changed = () => {
      const next = journal.getSnapshot(selection.entity!);
      setView(next);
      if (next?.nativeContext && matchesNativeQueue(next.nativeContext, playback.getSnapshot())) setQueueSpokenContext(next.nativeContext);
    };
    changed(); return journal.subscribe(changed);
  }, [active, recorder]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') void recorder.checkpoint(playback.getSnapshot());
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
    if (selection.mediaKind === 'audiobook' && selection.completeBook) {
      setDisplayBook({ queue: playback.getSnapshot().queue, selection });
    }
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
  async function prepareOffline(plan: OfflineSpokenPlan, retryOffline: StartSpoken, requested?: SpokenSelection): Promise<PreparedSpoken | undefined> {
    ++lifecycle.current; await recover(); recorder.clear(); setQueueSpokenContext(null); setMessage(plan.notice);
    const item = plan.item;
    if (item.mediaKind === 'music') throw new OfflineSpokenError('Choose music directly from Downloads.');
    const selection = plan.selection ?? { entry: { id: item.id, kind: 'part' as const, title: item.title, author: item.artist, durationSeconds: item.durationSeconds },
      mediaKind: item.mediaKind, collectionTitle: item.albumTitle || item.title, startSeconds: 0, resume: false };
    if (requested && (requested.entry.id !== item.id || requested.entity?.id !== selection.entity?.id || requested.entity?.kind !== selection.entity?.kind)) {
      throw new OfflineSpokenError('That saved position is in another part. Download that part to continue offline.');
    }
    const journal = selection.entity ? await getListeningJournal() : undefined;
    const loaded = journal && selection.entity ? await journal.load(selection.entity) : undefined;
    const lastPartId = plan.lastPartId!;
    const resume = requested?.resume !== false && loaded?.local.partId === item.id && !loaded.local.completed;
    const duration = selection.entity?.kind === 'rss' || item.durationKind === 'estimate' ? undefined : item.durationSeconds;
    const startSeconds = requested?.resume === false ? requested.startSeconds : resume ? resumePositionMs(loaded.local.positionMs, duration) / 1000 : 0;
    if (!Number.isFinite(startSeconds) || startSeconds < 0 || startSeconds > MAX_POSITION_SECONDS || (duration !== undefined && startSeconds > duration)) {
      throw new OfflineSpokenError('The saved position is outside this downloaded part. Open the book in Library to choose a position.');
    }
    if (!loaded || !journal) return { selection: { ...selection, startSeconds } };
    if (!resume && loaded.local.partId && loaded.local.partId !== item.id) setMessage('Your saved position is in another part. Playing this selected downloaded part from the beginning.');
    return { selection: { ...selection, startSeconds, resume }, journal, point: loaded.local, lastPartId,
      offlinePartId: item.id, retry: retryOffline };
  }
  function forgetBook(id: string) {
    const selection = activeRef.current?.selection;
    const entity = selection?.entity;
    if (!selection || entity?.kind !== 'books' || entity.id !== id) return [];
    ++lifecycle.current;
    recorder.clear(); setQueueSpokenContext(null);
    setActive(undefined); setView(undefined); setMessage(undefined); setDisplayBook(undefined);
    return (selection.allParts ?? selection.parts ?? [selection.entry]).map(part => part.id);
  }
  async function clear() {
    ++lifecycle.current;
    const recovered = await recover();
    if (!recovered) await recorder.checkpoint(playback.getSnapshot());
    setQueueSpokenContext(null);
    recorder.clear(); setActive(undefined); setView(undefined); setMessage(undefined);
  }
  async function recover(stillCurrent: () => boolean = () => true, requireReadable = false): Promise<RecoveredListening | undefined> {
    const generation = lifecycle.current;
    const owns = () => generation === lifecycle.current && stillCurrent();
    return recoverNativeListening(getListeningJournal, () => readQueueJournal(requireReadable), owns);
  }
  async function reattach(recovered: RecoveredListening | undefined, stillCurrent: () => boolean = () => true) {
    if (!recovered || !stillCurrent()) return;
    const { checkpoint, journal } = recovered;
    const selected = recoveredSelection(checkpoint, playback.getSnapshot(), active?.selection);
    const next = journal.getSnapshot(checkpoint.entity);
    if (!selected || next?.nativeContext?.bindingId !== checkpoint.bindingId) return;
    const parts = selected.allParts!;
    setQueueSpokenContext(next.nativeContext, checkpoint.sequence);
    recorder.begin(checkpoint.entity, journal, parts.map(item => item.id), new Map(parts.flatMap(item => item.durationSeconds === undefined ? [] : [[item.id, item.durationSeconds]])));
    if (!stillCurrent()) return;
    const sameEntity = active?.selection.entity?.kind === selected.entity?.kind && active?.selection.entity?.id === selected.entity?.id;
    setActive({ selection: selected, journal, lastPartId: checkpoint.lastPartId,
      ...(sameEntity ? { retry: active?.retry, offlinePartId: active?.offlinePartId } : {}) }); setView(next);
    void journal.flush(checkpoint.entity).catch(() => setMessage('Your position is saved on this device and is waiting to sync.'));
  }
  resume.current = async () => { const generation = lifecycle.current; const owns = () => generation === lifecycle.current;
    const recovered = await recover(owns); if (owns()) await reattach(recovered, owns); };
  const currentItem = snapshot.queue[snapshot.index];
  const activeSelection = active?.selection;
  const activeBook = activeSelection?.entity?.kind === 'books' && currentItem &&
    (activeSelection.allParts ?? activeSelection.parts ?? [activeSelection.entry]).some(part => part.id === currentItem.id)
    ? activeSelection.entity.id : undefined;
  const bookArtId = currentItem?.artworkRef?.kind === 'books' ? currentItem.artworkRef.id : undefined;
  const bookId = currentItem?.mediaKind === 'audiobook' ? bookArtId ?? activeBook : undefined;
  const shown = displayBook?.queue === snapshot.queue ? displayBook.selection : undefined;
  const accurate = activeSelection?.completeBook && activeSelection.entity?.id === bookId ? activeSelection : shown;
  const lastPartId = activeSelection?.entity?.id === bookId ? active?.lastPartId : undefined;
  const offline = !!currentItem?.downloadId;
  useEffect(() => {
    if (!bookId || !currentItem || accurate) return;
    let current = true;
    const queue = snapshot.queue;
    void getPlaybackBook(bookId, currentItem.id, offline, lastPartId).then(selection => {
      if (current && selection) setDisplayBook({ queue, selection });
    }).catch(() => undefined);
    return () => { current = false; };
  }, [snapshot.queue, bookId, currentItem?.id, accurate, offline, lastPartId, enabled]);
  const selection = accurate ?? activeSelection;
  const currentPart = selection && (selection.allParts ?? selection.parts ?? [selection.entry]).find(part => part.id === currentItem?.id);
  const progressDuration = active?.selection.entity?.kind === 'rss' || currentItem?.durationKind === 'estimate'
    ? snapshot.durationSeconds > 0 ? snapshot.durationSeconds : undefined : currentPart?.durationSeconds ?? currentItem?.durationSeconds;
  const selectionGeneration = lifecycle.current;
  async function restorePlace(point: ProgressPoint) {
    if (selectionGeneration !== lifecycle.current || !active?.selection.entity || !currentPart || !point.partId) return;
    const { journal } = active;
    const source = selection ?? active.selection;
    const entity = active.selection.entity;
    if ((active.offlinePartId || offline) && currentPart.id !== point.partId) throw Error('Open this title in Library or download the other part to use this place.');
    const parts = source.allParts ?? source.parts ?? [source.entry];
    if (!parts.some(item => item.id === point.partId)) throw Error('Open this title from Library to load all parts before using this place.');
    const chosen = resumeSpokenSelection({ ...source, resume: true }, { ...point, completed: false });
    const playing = playback.getSnapshot();
    if (playing.queue[playing.index]?.id !== currentPart.id) throw Error('The playing part changed. Open Saved places again.');
    await journal.rememberPosition(entity, currentPart.id, boundedPositionMs(playing.positionSeconds, progressDuration));
    if (selectionGeneration !== lifecycle.current) return;
    if (point.completed) {
      recorder.clear(); await playback.pause();
      if (selectionGeneration !== lifecycle.current) return;
      setQueueSpokenContext(null);
      await journal.record(entity, { action: 'complete', partId: point.partId, positionMs: point.positionMs });
      await journal.flush(entity);
    } else if (offline && !active.retry) {
      await playback.seek(chosen.startSeconds); await recorder.checkpoint(playback.getSnapshot(), 'seek'); await playback.play();
    } else await (active.retry ?? retry)({ ...chosen, resume: false });
  }
  function atPosition(live: PlaybackSnapshot): Pick<ListeningPresentation, 'chapter' | 'bookmarks' | 'savedPlaces'> {
    if (live.queue !== snapshot.queue || live.index !== snapshot.index) return {};
    const chapterIndex = currentPart?.chapters?.findLastIndex(chapter => chapter.startSeconds <= live.positionSeconds) ?? -1;
    const chapter = currentPart?.chapters?.[chapterIndex];
    const chapterEnd = currentPart?.chapters?.[chapterIndex + 1]?.startSeconds ?? currentPart?.durationSeconds;
    const livePoint = view && currentPart ? { ...view.local, partId: currentPart.id,
      positionMs: boundedPositionMs(live.positionSeconds, progressDuration) } : undefined;
    return {
      savedPlaces: active?.selection.entity && livePoint && view ? {
        entity: active.selection.entity,
        current: label(livePoint, selection ?? active.selection),
        alternatives: view.savedPlaces.filter(({ point }) => point.partId !== livePoint.partId || point.completed !== livePoint.completed ||
          point.epoch !== livePoint.epoch || Math.floor(point.positionMs / 1000) !== Math.floor(livePoint.positionMs / 1000)).map(({ point, source }) => ({
          id: [point.partId, point.positionMs, point.epoch, point.completed].join('/'), label: label(point, selection ?? active.selection),
          source: source === 'server' ? 'Server' : 'This device', completed: point.completed, restore: () => restorePlace(point),
        })),
      } : undefined,
      bookmarks: active?.selection.entity && currentPart ? {
        entity: active.selection.entity, partId: currentPart.id, positionMs: boundedPositionMs(live.positionSeconds, progressDuration),
        jump: async (partId, positionMs, play = true) => {
          if (offline && partId !== currentPart.id) throw Error('Download that part to play its bookmark.');
          const selected = resumeSpokenSelection({ ...(selection ?? active.selection), resume: true }, { revision: 0, epoch: 0, partId, positionMs, completed: false });
          if (offline && !active.retry) {
            await playback.seek(selected.startSeconds); await recorder.checkpoint(playback.getSnapshot(), 'seek');
            if (play) await playback.play();
          } else await (active.retry ?? retry)({ ...selected, resume: false }, play);
        },
      } : undefined,
      chapter: chapter && chapterEnd !== undefined && chapterEnd > live.positionSeconds ? { title: chapter.title, endSeconds: chapterEnd } : undefined,
    };
  }
  const presentation: ListeningPresentation = {
    book: currentPart && currentItem?.mediaKind === 'audiobook' && selection?.entity?.kind === 'books' ? selection : undefined,
    atPosition,
    message: message || (view?.status === 'error' ? 'Your position is saved on this device. Server sync will retry when you listen again.' : undefined),
    markComplete: active?.selection.entity && !view?.local.completed && active.lastPartId === currentItem?.id ? async () => {
      const live = playback.getSnapshot();
      if (live.queue !== snapshot.queue || live.index !== snapshot.index) return;
      recorder.clear(); await playback.pause();
      setQueueSpokenContext(null);
      await active.journal.record(active.selection.entity!, { action: 'complete', partId: currentItem!.id,
        positionMs: boundedPositionMs(live.positionSeconds, progressDuration) });
      await active.journal.flush(active.selection.entity!);
    } : undefined,
  };
  return { prepare, prepareOffline, persistStart, activate, clear, forgetBook, recover, reattach, presentation,
    pause: async () => { await playback.pause(); await recorder.checkpoint(playback.getSnapshot()); },
    seek: async (seconds: number) => { await playback.seek(seconds); await recorder.checkpoint({ ...playback.getSnapshot(), positionSeconds: seconds }, 'seek'); },
  };
}
