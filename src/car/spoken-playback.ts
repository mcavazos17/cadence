import { playback } from '../playback';
import { session } from '../session/native';
import { getListeningJournal } from '../listening/native';
import { recoverNativeListening, matchesNativeQueue } from '../listening/recovery';
import { readQueueJournal, setQueueSpokenContext } from '../offline/queue-journal';
import { boundedPositionMs } from '../listening/position';
import { resumeSpokenSelection } from '../listening/selection';
import type { PreparedSpoken } from '../listening/use-spoken-progress';
import type { SpokenSelection } from '../session/spoken';
import type { OfflineSpokenPlan } from '../listening/offline-spoken';
import { phoneProgress } from './phone-controls';
import type { ListeningJournal } from '../listening/journal';
import type { NativeProgressContext } from '../listening/native-checkpoint';

export const conflictMessage = 'Review the saved listening position in Cadence on your phone when parked.';
const always = () => true;
let watched: { binding: string; stop: () => void } | undefined;

// The native player keeps checkpointing while JS is suspended. Every accepted or
// locally queued write advances its CAS revision just as it does on the phone.
function followJournal(journal: ListeningJournal, context: NativeProgressContext) {
  if (watched?.binding === context.bindingId) return;
  watched?.stop();
  const update = () => {
    const view = journal.getSnapshot(context.entity);
    const next = view?.nativeContext;
    if (phoneProgress() || !next || next.bindingId !== context.bindingId || !matchesNativeQueue(next, playback.getSnapshot())) {
      watched?.stop();
      watched = undefined;
      return;
    }
    if (!view.conflict) setQueueSpokenContext(next);
  };
  watched = { binding: context.bindingId, stop: journal.subscribe(update) };
  update();
}

export async function checkpointCarSpoken(current = always) {
  if (phoneProgress()) return;
  const recovered = await recoverNativeListening(await getListeningJournal(),readQueueJournal,current);
  if (!recovered || !current()) return;
  if (matchesNativeQueue(recovered.checkpoint, playback.getSnapshot())) {
    followJournal(recovered.journal, recovered.checkpoint);
  }
  // Persisted native checkpoints also cover suspended JS, service restarts and OS seeks.
  const state = await recovered.journal.flush(recovered.checkpoint.entity);
  if (current() && state.conflict && matchesNativeQueue(recovered.checkpoint,playback.getSnapshot())) {
    setQueueSpokenContext(null);
    await playback.pause();
    throw new Error(conflictMessage);
  }
}

export async function carSpoken(selection: SpokenSelection, current: () => boolean, resume: boolean, offline?: OfflineSpokenPlan) {
  const phone = phoneProgress();
  let prepared: PreparedSpoken | undefined;
  if (phone) {
    const retry = async (chosen: SpokenSelection) => carSpoken(chosen, always, true, offline);
    prepared = offline ? await phone.prepareOffline(offline,retry,selection) : await phone.prepare(selection);
    if (!prepared) throw new Error(conflictMessage);
  } else {
    await checkpointCarSpoken(current);
    if (!current()) return;
    const journal = selection.entity && (offline || session.capabilities.includes('listening-progress')) ? await getListeningJournal() : undefined;
    if (!journal || !selection.entity) prepared = {selection};
    else {
      const point = offline ? await journal.load(selection.entity) :
        await journal.refresh(selection.entity).catch(()=>journal.load(selection.entity!));
      if (point.conflict) throw new Error(conflictMessage);
      if (offline && point.local.partId && point.local.partId !== offline.item.id && !point.local.completed) {
        throw new Error('Open this book on your phone when parked to choose a downloaded part.');
      }
      prepared = {selection:resumeSpokenSelection(selection,point.local),point:point.local,journal,lastPartId:offline?.lastPartId};
    }
  }
  if (!current()) return;
  const s = prepared.selection;
  const { items, notice } = offline ? { items:[offline.item],notice:offline.notice } : await session.queueSpoken(s,current);
  if (!current()) return;
  const queued = playback.setQueue(items,0,s.startSeconds,s.mediaKind==='audiobook' && s.resume);
  const ids = items.map(x=>x.id);
  const parts = s.allParts ?? s.parts ?? [s.entry];
  const last = prepared.lastPartId ?? parts.at(-1)!.id;
  const bind = phone ? phone.persistStart(prepared,ids,queued) : s.entity && prepared.journal
    ? prepared.journal.bindNative(s.entity,ids,last,()=>{
      const snap=playback.getSnapshot();
      const duration=s.entity?.kind==='rss' ? snap.queue[snap.index]?.id===s.entry.id && snap.durationSeconds>0 ? snap.durationSeconds:undefined : s.entry.durationSeconds;
      return {action:prepared.point?.completed?'reopen':s.resume?'advance':'seek',partId:s.entry.id,positionMs:boundedPositionMs(s.startSeconds,duration)};
    },queued) : Promise.resolve(undefined);
  const [ready,saved] = await Promise.allSettled([queued,bind]);
  if (!current()) return;
  if (ready.status==='rejected') throw ready.reason;
  if (saved.status==='rejected') { await playback.stop(); throw saved.reason; }
  if (phone) await phone.activate(prepared,notice,current,saved.value);
  else if (saved.value) {
    if (!matchesNativeQueue(saved.value,playback.getSnapshot()) || !setQueueSpokenContext(saved.value)) {
      await playback.stop();
      throw new Error('The listening queue changed.');
    }
    followJournal(prepared.journal!, saved.value);
    void prepared.journal!.flush(s.entity!).catch(()=>undefined);
  }
  if (resume && current()) await playback.play();
}
