import { requireNativeModule } from 'expo';
import { playback } from '../playback';
import { session } from '../session/native';
import { downloads } from '../offline/native';
import { resolveQueueReference, restoreQueueJournal } from '../offline/queue-restore';
import { readQueueJournal } from '../offline/queue-journal';
import { CarLibrary, type CarRow } from './library';
import { carSpokenSelection } from './spoken-library';
import { carSpoken, checkpointCarSpoken, conflictMessage } from './spoken-playback';
import { phoneProgress } from './phone-controls';
import { createCarArtwork } from './artwork-native';
import { itemCovers } from './artwork';

const bridge = requireNativeModule<{ reply(id: string, json: string): void; publish(state: string): boolean; artworkKey(value: string): string }>('CadenceAuto');
const library = new CarLibrary(session, downloads.snapshot);
const artwork = createCarArtwork(value => bridge.artworkKey(value));
let unsubscribe: (() => void) | undefined;
let generation = 0;
let lastCheckpoint = 0;
let syncing = false;

function sessionSnapshot() {
  const s = playback.getSnapshot(), track = s.queue[s.index];
  return { id: track?.id, title: track?.mediaKind === 'audiobook' ? track.albumTitle || track.title : track?.title, artist: track?.artist, album: track?.albumTitle,
    artKey: track && artwork.key(itemCovers(track)),
    duration: Math.round(s.durationSeconds * 1000), position: Math.round(s.positionSeconds * 1000),
    rate: s.controls?.rate, status: s.status, error: s.error?.message, next: s.index + 1 < s.queue.length,
    previous: s.index > 0 || s.positionSeconds > 0 };
}

function publish() {
  const s = playback.getSnapshot(), track = s.queue[s.index];
  if (track && track.mediaKind !== 'music' && s.status === 'playing' && !phoneProgress() && !syncing && Date.now()-lastCheckpoint>=15000) {
    lastCheckpoint=Date.now(); syncing=true;
    void checkpointCarSpoken().catch(error=>{
      if (error instanceof Error && error.message===conflictMessage) bridge.publish(JSON.stringify({status:'error',error:conflictMessage}));
    }).finally(()=>{syncing=false;});
  }
  const connected = bridge.publish(JSON.stringify(sessionSnapshot()));
  if (!connected) { unsubscribe?.(); unsubscribe = undefined; }
}
async function online() {
  if (!session.isConnected && !await session.restore()) throw new Error('Pair Cadence on your phone to browse your library.');
}
type Task = { request: string; action: string; value: string; expiresAt: number };
async function browse(t: Task): Promise<CarRow[]> {
  if (t.action === 'search') { await online(); return library.search(t.value); }
  if (t.value === 'recent') {
    const snapshot = playback.getSnapshot();
    let item = snapshot.queue[snapshot.index];
    if (!item) {
      const saved = await readQueueJournal();
      const reference = saved?.items[saved.index];
      if (!reference) return [];
      if (reference.kind !== 'offline') await online();
      item = await resolveQueueReference(reference);
    }
    return [{ id:'resume',title:item.mediaKind === 'audiobook' ? item.albumTitle || item.title : item.title,subtitle:item.artist,icon:'recent',covers:itemCovers(item) }];
  }
  if (t.value === 'queue') return playback.getSnapshot().queue.map((item,index) =>
    ({id:'queue/' + index + '/' + encodeURIComponent(item.id), title:item.title, subtitle:item.artist,icon:'queue',covers:itemCovers(item)}));
  if (t.value !== 'root' && !/^downloads(?:\?|$)/.test(t.value)) await online();
  return library.browse(t.value);
}
async function transport(t: Task) {
  // A later steering-wheel command supersedes an in-flight search or slow authorization.
  const revision = ++generation;
  const current = () => revision === generation && Date.now() < t.expiresAt;
  const resume = t.action !== 'prepare' && t.action !== 'prepareSearch';
  if (t.value === 'resume' && (t.action === 'select' || t.action === 'prepare')) {
    if (!playback.getSnapshot().queue.length) {
      try { await online(); } catch { /* A downloaded queue can resume offline. */ }
      await checkpointCarSpoken(current);
      await restoreQueueJournal(current);
    }
    if (current() && resume) await playback.play();
    return;
  }
  switch (t.action) {
    case 'pause':
      if (phoneProgress()) return phoneProgress()!.pause();
      await playback.pause(); await checkpointCarSpoken(current); return;
    case 'stop':
      if (phoneProgress()) await phoneProgress()!.clear(); else await checkpointCarSpoken(current);
      if (current()) await playback.stop(); return;
    case 'next': return playback.next();
    case 'previous': return playback.previous();
    case 'seek':
      if (phoneProgress()) return phoneProgress()!.seek(Number(t.value) / 1000);
      await playback.seek(Number(t.value) / 1000); await checkpointCarSpoken(current); return;
    case 'play':
      if (!playback.getSnapshot().queue.length) {
        try { await online(); } catch { /* Retained downloads may still resume. */ }
        await checkpointCarSpoken(current);
        await restoreQueueJournal(current);
      }
      if (playback.getSnapshot().queue.length) { if (current()) await playback.play(); return; }
      break;
    case 'prepare': case 'select': case 'voice': case 'prepareSearch': break;
    default: throw new Error('Unknown playback command.');
  }
  let id = t.value;
  if (t.action === 'voice' || t.action === 'prepareSearch' || t.action === 'play') {
    if (!id.trim() && playback.getSnapshot().queue.length) { if (resume && current()) await playback.play(); return; }
    await online();
    const results = await library.search(id);
    const exact = results.find(item => item.title.toLowerCase() === id.trim().toLowerCase());
    const choices = exact?.browse && /^(feed|show)\//.test(exact.id) ? await library.browse(exact.id) : results;
    const match = exact && !exact.browse ? exact : choices.find(item => !item.browse);
    if (!match) throw new Error('No matching audio in your library.');
    id = match.id;
  }
  if (id.startsWith('queue/')) {
    const [, position, encoded] = id.split('/');
    const index = Number(position), expected = decodeURIComponent(encoded ?? '');
    if (resume && current()) await playback.selectQueueItem(index, expected);
    return;
  }
  if (/^(book|episode|rss)\//.test(id)) {
    await online();
    const selection=await carSpokenSelection(p=>session.requestCatalog(p),id);
    if (current()) await carSpoken(selection,current,resume);
    return;
  }
  if (id.startsWith('download/')) {
    const key = id.slice('download/'.length);
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('Unknown download.');
    const plan = await downloads.resolveSpoken(key);
    const item = plan.item;
    if (item.mediaKind !== 'music') {
      const selection = plan.selection ?? {entry:{kind:'part' as const,id:item.id,title:item.title,durationSeconds:item.durationSeconds},
        mediaKind:item.mediaKind,collectionTitle:item.albumTitle || item.title,startSeconds:0,resume:false};
      if (current()) await carSpoken(selection,current,resume,plan);
      return;
    }
    if (phoneProgress()) await phoneProgress()!.clear(); else await checkpointCarSpoken(current);
    if (current()) await playback.setQueue([item]);
  } else {
    await online();
    const scope = JSON.stringify(session.listeningIdentity);
    const {queue,index} = await library.selection(id);
    const items = await session.queue(queue);
    if (scope !== JSON.stringify(session.listeningIdentity)) return;
    if (phoneProgress()) await phoneProgress()!.clear(); else await checkpointCarSpoken(current);
    if (current()) await playback.setQueue(items,index);
  }
  if (resume && current()) await playback.play();
}

/** Android can wake the shared React runtime without launching the phone Activity. */
export async function carTask(task: Task) {
  try {
    if (task.action === 'artwork') {
      const fileUri = await artwork.file(task.value);
      bridge.reply(task.request, JSON.stringify({ok:true, fileUri}));
      return;
    }
    unsubscribe ??= playback.subscribe(publish);
    if (task.action === 'attach') {
      bridge.reply(task.request, JSON.stringify({ ok:true, snapshot:sessionSnapshot() }));
      return;
    }
    publish();
    const items = task.action === 'browse' || task.action === 'search' ? await browse(task) : undefined;
    if (!items) await transport(task);
    bridge.reply(task.request, JSON.stringify({ ok:true, items: items?.map(({covers,...row}) => ({...row,artKey:artwork.key(covers)})) }));
  } catch (error) {
    const message = error instanceof Error && /^(Pair Cadence|No matching audio|Review the saved|Open this book)/.test(error.message)
      ? error.message : 'Cadence could not load this music. Check your connection on the phone.';
    bridge.reply(task.request, JSON.stringify({ ok:false, message }));
  }
}
