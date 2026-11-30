/** Credential-free wire types and strict response parsing for personal library state. */
export interface Page<T> { items: T[]; nextCursor?: string }
export interface PlaylistSummary { id: string; name: string; revision: number }
export interface Playlist extends PlaylistSummary { entries: { id: string; trackId: string }[] }
export interface PlaylistEdit {
  baseRevision: number; action: 'create' | 'rename' | 'add' | 'move' | 'remove' | 'delete';
  name?: string; entryId?: string; trackId?: string; after?: string | null;
}
export interface MusicHistory { items: { trackId: string; playedUtc: string }[]; nextCursor?: number }
export interface Bookmark { id: string; partId: string; positionMs: number; label: string; revision: number; deleted: boolean }
export type BookmarkEdit = Omit<Bookmark, 'id' | 'revision' | 'label'> & { baseRevision: number; label?: string };
export interface DownloadIdentity { trackId: string; assetId: string; byteLength: number; sha256: string; eTag: string }
export const uuid = (v: unknown): v is string => typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) && v !== '00000000-0000-0000-0000-000000000000';
export const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
export const label = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(v);
const requireValue = (condition: unknown): void => { if (!condition) throw new Error('invalid_response'); };
function record(v: unknown): Record<string, unknown> {
  requireValue(v && typeof v === 'object' && !Array.isArray(v)); return v as Record<string, unknown>;
}
export function parsePage<T>(v: unknown, item: (value: unknown) => T): Page<T> {
  const raw = record(v);
  requireValue(Array.isArray(raw.items) && raw.items.length <= 100 && (raw.nextCursor == null || uuid(raw.nextCursor)));
  return { items: (raw.items as unknown[]).map(item), nextCursor: raw.nextCursor == null ? undefined : raw.nextCursor as string };
}
export function parseId(value: unknown): string { requireValue(uuid(value)); return value as string; }
export function parseSummary(value: unknown): PlaylistSummary {
  const raw = record(value);
  requireValue(uuid(raw.id) && label(raw.name, 128) && raw.name.trim() && count(raw.revision) && raw.revision > 0);
  return { id: raw.id as string, name: raw.name as string, revision: raw.revision as number };
}
export function parsePlaylist(value: unknown): Playlist {
  const raw = record(value), summary = parseSummary(value);
  requireValue(Array.isArray(raw.entries) && raw.entries.length <= 2000);
  const ids = new Set<string>();
  const entries = (raw.entries as unknown[]).map(v => {
    const entry = record(v);
    requireValue(uuid(entry.id) && uuid(entry.trackId) && !ids.has((entry.id as string).toLowerCase()));
    ids.add((entry.id as string).toLowerCase());
    return { id: entry.id as string, trackId: entry.trackId as string };
  });
  return { ...summary, entries };
}
export function validPlaylistEdit(v: PlaylistEdit): boolean {
  if (!count(v.baseRevision) || !['create', 'rename', 'add', 'move', 'remove', 'delete'].includes(v.action)) return false;
  if (['create', 'rename'].includes(v.action) && (!label(v.name, 128) || !v.name.trim())) return false;
  if (['add', 'move', 'remove'].includes(v.action) && !uuid(v.entryId)) return false;
  return (v.action !== 'add' || uuid(v.trackId)) && (v.after == null || (uuid(v.after) && v.after.toLowerCase() !== v.entryId?.toLowerCase()));
}
export function parseHistory(value: unknown): MusicHistory {
  const raw = record(value);
  requireValue(Array.isArray(raw.items) && raw.items.length <= 100 && (raw.nextCursor == null || (count(raw.nextCursor) && raw.nextCursor > 0)));
  return { items: (raw.items as unknown[]).map(v => {
    const item = record(v);
    requireValue(uuid(item.trackId) && typeof item.playedUtc === 'string' && item.playedUtc.length <= 64 && Number.isFinite(Date.parse(item.playedUtc)));
    return { trackId: item.trackId as string, playedUtc: item.playedUtc as string };
  }), nextCursor: raw.nextCursor == null ? undefined : raw.nextCursor as number };
}
export function parseBookmark(value: unknown): Bookmark {
  const raw = record(value);
  requireValue(uuid(raw.id) && uuid(raw.partId) && count(raw.positionMs) && label(raw.label, 256) &&
    count(raw.revision) && raw.revision > 0 && typeof raw.deleted === 'boolean');
  return { id: raw.id as string, partId: raw.partId as string, positionMs: raw.positionMs as number,
    label: raw.label as string, revision: raw.revision as number, deleted: raw.deleted as boolean };
}
export function validBookmarkEdit(v: BookmarkEdit): boolean {
  return count(v.baseRevision) && uuid(v.partId) && count(v.positionMs) && (v.label == null || label(v.label, 256)) && typeof v.deleted === 'boolean';
}
export function parseDownload(value: unknown): DownloadIdentity {
  const raw = record(value);
  requireValue(uuid(raw.trackId) && uuid(raw.assetId) && count(raw.byteLength) && raw.byteLength > 0 &&
    typeof raw.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(raw.sha256) &&
    typeof raw.eTag === 'string' && /^"[^"\u0000-\u0020\u007f]{1,256}"$/.test(raw.eTag));
  return { trackId: raw.trackId as string, assetId: raw.assetId as string, byteLength: raw.byteLength as number,
    sha256: raw.sha256 as string, eTag: raw.eTag as string };
}
