import type { DownloadProvenance } from '../listening/offline-spoken';
export interface DownloadDescriptor {
  trackId: string; assetId: string; title: string; artist?: string; album?: string; durationSeconds?: number;
  resourceKind?: 'track' | 'episode'; mediaKind?: 'music' | 'podcast' | 'audiobook';
  spoken?: DownloadProvenance;
}
export interface DownloadItem extends DownloadDescriptor {
  id: string;
  state: 'queued' | 'downloading' | 'waiting' | 'complete' | 'error';
  downloadedBytes: number; totalBytes: number; error?: string;
}
export interface DownloadSnapshot {
  available: boolean; wifiOnly: boolean; limitBytes: number; usedBytes: number;
  reservedBytes: number; freeBytes: number; items: readonly DownloadItem[];
}
export const emptyDownloads: DownloadSnapshot = Object.freeze({
  available: false, wifiOnly: true, limitBytes: 2 * 1024 ** 3, usedBytes: 0, reservedBytes: 0, freeBytes: 0, items: [],
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const supported = new Set(['mp3', 'flac', 'm4a', 'm4b', 'aac', 'ogg', 'opus', 'wav']);
const messages: Record<string, string> = {
  unavailable: 'Downloads are available in the updated Android app.',
  invalid_source: 'This track does not have a supported file to download.',
  approval_required: 'Connect this account again before downloading. Saved files remain available offline unless you sign out.',
  storage: 'Download storage could not be read or saved.',
  storage_limit: 'Free some download space or raise the storage limit, then retry.',
  waiting_wifi: 'Waiting for unmetered Wi-Fi.',
  network: 'The connection was interrupted. The download will retry.',
  asset_changed: 'The server file changed. Retry to download its new version.',
  redirect_rejected: 'The server redirected this download. Check its direct HTTPS address.',
  server_response: 'The server could not provide a consistent original file. Try again later.',
  corrupt: 'This saved file failed verification. Retry to download it again.',
  download_limit: 'The download list is full. Remove some saved items first.',
  not_found: 'This download was removed.',
  not_downloaded: 'Wait for this download to finish before playing offline.',
  unsupported: 'This server does not support verified episode downloads yet.',
  downloads_disabled: 'This server has not allowed managed downloads. Existing saved files remain available offline.',
  provenance_conflict: 'This saved file is linked to a different book or episode. Remove it and download it from the intended collection.',
};
export class DownloadError extends Error {
  constructor(readonly code: string) { super(messages[code] ?? 'The download could not be completed.'); this.name = 'DownloadError'; }
}
export function downloadMessage(code?: string) { return code ? messages[code] ?? 'The download could not be completed.' : undefined; }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DownloadError('invalid_source');
  return value as Record<string, unknown>;
}
function text(value: unknown, required = false): string | undefined {
  if (value == null && !required) return undefined;
  if (typeof value !== 'string' || value.length > 512 || (required && !value.trim()) || /[\x00-\x1f\x7f]/.test(value)) throw new DownloadError('invalid_source');
  return value;
}
export function requireTrackId(id: string): string {
  if (!uuid.test(id)) throw new DownloadError('invalid_source');
  return id;
}
/** Select an exact available original asset; a logical track ID is not a file identity. */
export function downloadDescriptor(raw: unknown, expectedTrackId: string, expectedAssetId?: string): DownloadDescriptor {
  requireTrackId(expectedTrackId);
  if (expectedAssetId) requireTrackId(expectedAssetId);
  const track = object(raw);
  if (track.id !== expectedTrackId || track.available !== true || !Array.isArray(track.assets)) throw new DownloadError('invalid_source');
  const asset = track.assets.map(object).find(value => typeof value.id === 'string' && uuid.test(value.id) &&
    (!expectedAssetId || value.id === expectedAssetId) &&
    value.available === true && typeof value.format === 'string' && supported.has(value.format.toLowerCase()) &&
    typeof value.sizeBytes === 'number' && Number.isSafeInteger(value.sizeBytes) && value.sizeBytes > 0 && value.sizeBytes <= 8 * 1024 ** 3);
  if (!asset) throw new DownloadError('invalid_source');
  const duration = asset.durationMs ?? track.durationMs;
  if (duration != null && (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0)) throw new DownloadError('invalid_source');
  return { trackId: expectedTrackId, assetId: asset.id as string, title: text(track.title, true)!, artist: text(track.artist),
    album: text(track.album), durationSeconds: typeof duration === 'number' ? duration / 1000 : undefined,
    resourceKind: 'track', mediaKind: track.mediaKind === 'podcast' || track.mediaKind === 'audiobook' ? track.mediaKind : 'music' };
}
export interface ImportedDownloadPart {
  id: string; title: string; author?: string; collectionTitle?: string; durationSeconds?: number; mediaKind: 'audiobook' | 'podcast';
  spoken?: DownloadProvenance;
}
export function resolveAssetIdentity(raw: unknown, assetId: string): string {
  requireTrackId(assetId);
  const identity = object(raw);
  if (identity.assetId !== assetId || typeof identity.trackId !== 'string') throw new DownloadError('invalid_source');
  return requireTrackId(identity.trackId);
}
export function importedDownloadDescriptor(raw: unknown, trackId: string, part: ImportedDownloadPart): DownloadDescriptor {
  const descriptor = downloadDescriptor(raw, trackId, part.id);
  if (!['audiobook', 'podcast'].includes(part.mediaKind) || (part.durationSeconds != null &&
    (!Number.isFinite(part.durationSeconds) || part.durationSeconds < 0))) throw new DownloadError('invalid_source');
  return { ...descriptor, title: text(part.title, true)!, artist: text(part.author), album: text(part.collectionTitle),
    durationSeconds: part.durationSeconds ?? descriptor.durationSeconds, mediaKind: part.mediaKind, spoken: part.spoken };
}
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.ceil(bytes / 1024)} KB`;
}
