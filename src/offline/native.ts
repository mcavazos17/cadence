import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { session } from '../session/native';
import { playback } from '../playback';
import type { MediaQueueItem } from '../contracts/playback';
import { offlineSpokenPlan, parseOfflinePlayback, type OfflineSpokenPlan } from '../listening/offline-spoken';
import { readQueueJournal, readQueueScope } from './queue-journal';
import { listeningScopeKey } from '../listening/types';
import { cachedBook } from '../listening/book-cache-native';
import { DownloadError, downloadDescriptor, emptyDownloads, importedDownloadDescriptor, resolveAssetIdentity, requireTrackId,
  type DownloadSnapshot, type ImportedDownloadPart } from './model';

interface OfflineModule {
  version(): number;
  scope(): Promise<string>;
  snapshot(): Promise<string>;
  enqueue(descriptor: string): Promise<string>;
  configure(wifiOnly: boolean, limitBytes: number): Promise<string>;
  retry(id: string): Promise<string>;
  remove(id: string): Promise<string>;
  clear(): Promise<string>;
  playback(id: string): Promise<string>;
}
const native = Platform.OS === 'android' ? requireOptionalNativeModule<OfflineModule>('CadenceOffline') : null;
const available = native?.version() === 1;
function module(): OfflineModule { if (!available || !native) throw new DownloadError('unavailable'); return native; }
async function result<T>(promise: Promise<string>): Promise<T> {
  try {
    const raw = await promise;
    if (raw.length > 2_000_000) throw new DownloadError('storage');
    const value = JSON.parse(raw) as { ok?: boolean; value?: T; code?: string };
    if (value.ok !== true) throw new DownloadError(value.code ?? 'storage');
    return value.value as T;
  } catch (error) { if (error instanceof DownloadError) throw error; throw new DownloadError('storage'); }
}

export const downloads = {
  available,
  snapshot: (): Promise<DownloadSnapshot> => available ? result(module().snapshot()) : Promise.resolve(emptyDownloads),
  async enqueueTrack(id: string): Promise<DownloadSnapshot> {
    requireTrackId(id);
    // Capture the native account lease before the catalog request. A switch during either
    // await cannot attach an earlier server's metadata to the newly selected account.
    const expectedScope = await result<unknown>(module().scope());
    if (!expectedScope) throw new DownloadError('approval_required');
    const descriptor = downloadDescriptor(await session.requestCatalog(`/tracks/${id}`), id);
    return result(module().enqueue(JSON.stringify({ ...descriptor, expectedScope })));
  },
  async enqueueEpisode(episode: { id: string; title: string; showTitle?: string; durationSeconds?: number }): Promise<DownloadSnapshot> {
    requireTrackId(episode.id);
    const expectedScope = await result<unknown>(module().scope());
    if (!expectedScope) throw new DownloadError('approval_required');
    // The native worker gates this against the protected identity endpoint and
    // verifies its authoritative SHA-256 before marking a podcast available offline.
    return result(module().enqueue(JSON.stringify({ expectedScope, trackId: episode.id, assetId: episode.id,
      title: episode.title, artist: episode.showTitle, durationSeconds: episode.durationSeconds,
      spoken: { entity: { kind: 'rss', id: episode.id }, lastPartId: episode.id },
      resourceKind: 'episode', mediaKind: 'podcast' })));
  },
  async enqueueAsset(part: ImportedDownloadPart): Promise<DownloadSnapshot> {
    requireTrackId(part.id);
    const expectedScope = await result<unknown>(module().scope());
    if (!expectedScope) throw new DownloadError('approval_required');
    const trackId = resolveAssetIdentity(await session.requestCatalog(`/assets/${part.id}/identity`), part.id);
    const descriptor = importedDownloadDescriptor(await session.requestCatalog(`/tracks/${trackId}`), trackId, part);
    return result(module().enqueue(JSON.stringify({ ...descriptor, expectedScope })));
  },
  configure: (wifiOnly: boolean, limitBytes: number): Promise<DownloadSnapshot> => result(module().configure(wifiOnly, limitBytes)),
  retry: (id: string): Promise<DownloadSnapshot> => result(module().retry(id)),
  remove: (id: string): Promise<DownloadSnapshot> => result(module().remove(id)),
  clear: (): Promise<DownloadSnapshot> => available ? result(module().clear()) : Promise.resolve(emptyDownloads),
  resolve: async (id: string): Promise<MediaQueueItem> => parseOfflinePlayback(await result(module().playback(id)), id).item,
  async resolveSpoken(id: string): Promise<OfflineSpokenPlan> {
    const scope = await readQueueScope();
    if (!scope) throw new DownloadError('approval_required');
    const item = parseOfflinePlayback(await result(module().playback(id)), id);
    const saved = item.item.mediaKind === 'audiobook' && !item.provenance ? await readQueueJournal() : undefined;
    const entity = item.provenance?.entity ?? saved?.spoken?.entity;
    const details = entity?.kind === 'books' ? await cachedBook(scope, entity.id) : undefined;
    if (listeningScopeKey(scope) !== listeningScopeKey(await readQueueScope())) throw new DownloadError('approval_required');
    return offlineSpokenPlan(item, saved?.spoken, details);
  },
  async play(id: string) {
    const item = await downloads.resolve(id);
    await playback.setQueue([item]);
    await playback.play();
  },
};
