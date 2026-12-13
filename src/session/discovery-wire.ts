import { count, uuid } from './collection-wire';

export const DISCOVERY_CAPABILITY = 'spotify-discovery';
export const MOOD_CAPABILITY = 'mood-mixes';
export const HISTORY_PROFILE_CAPABILITY = 'spotify-history-profile';
export const moodIds = ['chill', 'focus', 'energize'] as const;
export type MixMood = typeof moodIds[number];
export const DISCOVERY_PAGE_SIZE = 50;
export const MAX_DISCOVERY_PAGE_SIZE = 100;
export type DiscoveryStatus = 'matched' | 'missing' | 'ambiguous';
export interface PlayableDiscoveryTrack { title: string; artist: string; album?: string; trackId: string; assetId: string }
export interface DiscoverySlot {
  key: string; title: string; artist: string; album?: string; status: DiscoveryStatus; trackId?: string; assetId?: string;
  spotifyTrackUrl?: string;
}
export interface DiscoveryPlaylist { id: string; name: string; description?: string; trackCount: number; kind?: 'savedTracks' }
// Stable virtual playlist ID used by Cadence servers, including releases before the kind field.
export const savedTracksId = '03e59fae2eb6cdd1cbfd08eac460f3f0829f79de564280ab0595bf385712e623';
export interface DiscoverySummary {
  playlists: number; savedTracks: number; history: number; savedAlbums: number; followedArtists: number;
  matched: number; missing: number; ambiguous: number;
}
export interface OffsetPage<T> { items: T[]; nextOffset?: number }
export interface DiscoveryWeek { weekOf: string; timeZone: string; items: (PlayableDiscoveryTrack & { reason: string })[] }
export interface DiscoveryMood { mood: MixMood; items: DiscoveryWeek['items'] }
export interface RediscoveryTrack extends PlayableDiscoveryTrack {historyPlays: number; historyMinutes: number; lastPlayedAt: string; reason: string}
export interface RediscoveryMix {coverageEnd: string | null; cutoffDate: string | null; eligible: number; items: RediscoveryTrack[]}
export function historyTimestamp(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,7})?Z$/.test(raw) && Number.isFinite(Date.parse(raw));
}
export function discoveryRediscovery(raw: unknown): RediscoveryMix {
  const value=record(raw);
  if (value.coverageEnd !== null && !historyTimestamp(value.coverageEnd)) return invalid();
  if (value.cutoffDate !== null && (typeof value.cutoffDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.cutoffDate))) return invalid();
  const eligible=number(value.eligible);
  if (!Array.isArray(value.items) || value.items.length>50 || value.items.length>eligible) return invalid();
  const ids=new Set<string>();
  const items=value.items.map(rawItem=>{
    const item=record(rawItem), pick=discoveryPick(item);
    if (ids.has(pick.trackId) || !historyTimestamp(item.lastPlayedAt) || typeof item.historyMinutes !== 'number' || !Number.isFinite(item.historyMinutes) || item.historyMinutes<0) return invalid();
    ids.add(pick.trackId);
    return {...pick,historyPlays:number(item.historyPlays), historyMinutes:item.historyMinutes, lastPlayedAt:item.lastPlayedAt};
  });
  return {coverageEnd:value.coverageEnd,cutoffDate:value.cutoffDate,eligible,items};
}
export interface SuggestedRelease { releaseGroupId: string; title: string; artist: string; reason: string }
export interface DiscoverySuggestions { weekOf: string; timeZone: string; items: SuggestedRelease[]; status: 'ready' | 'no_seeds' | 'unavailable' }
export interface DiscoveryAcquisition { enabled: boolean; allowAlbums: boolean; likedOnly?: boolean; queued: number; submitted: number; review: number }
export function validPlaylistId(id: unknown): id is string { return typeof id === 'string' && /^[0-9a-f]{64}$/.test(id); }
function invalid(): never { throw new Error('invalid_response'); }
function record(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : invalid();
}
function text(raw: unknown, optional = false): string {
  if (optional && raw == null) return '';
  return typeof raw === 'string' && (optional || raw.trim().length > 0) && raw.length <= 8192 && !raw.includes('\u0000') ? raw : invalid();
}
function number(raw: unknown): number { return count(raw) ? raw : invalid(); }
export function discoverySummary(raw: unknown): DiscoverySummary {
  const v = record(raw);
  return { playlists: number(v.playlists), savedTracks: number(v.savedTracks), history: number(v.history),
    savedAlbums: number(v.savedAlbums), followedArtists: number(v.followedArtists), matched: number(v.matched),
    missing: number(v.missing), ambiguous: number(v.ambiguous) };
}
export function discoveryPlaylist(raw: unknown): DiscoveryPlaylist {
  const v = record(raw);
  const id = validPlaylistId(v.id) ? v.id : invalid();
  return { id, name: text(v.name), description: text(v.description, true) || undefined, trackCount: number(v.trackCount),
    kind: v.kind === 'savedTracks' || id === savedTracksId ? 'savedTracks' : undefined };
}
export function discoverySlot(raw: unknown): DiscoverySlot {
  const v = record(raw);
  const base = { key: text(v.key), title: text(v.title), artist: text(v.artist, true), album: text(v.album, true) || undefined };
  if (v.status === 'matched' && uuid(v.trackId) && uuid(v.assetId)) return { ...base, status: 'matched', trackId: v.trackId, assetId: v.assetId };
  if ((v.status === 'missing' || v.status === 'ambiguous') && v.trackId == null && v.assetId == null) {
    const slot: DiscoverySlot = { ...base, status: v.status };
    const prefix = 'spotify:track:';
    if (typeof v.spotifyUri === 'string' && v.spotifyUri.length === prefix.length + 22 && /^spotify:track:[A-Za-z0-9]{22}$/.test(v.spotifyUri)) {
      slot.spotifyTrackUrl = 'https://open.spotify.com/track/' + v.spotifyUri.slice(prefix.length);
    }
    return slot;
  }
  return invalid();
}
export function discoveryPage<T>(raw: unknown, offset: number, decode: (item: unknown) => T, take = DISCOVERY_PAGE_SIZE, filtered = false): OffsetPage<T> {
  const v = record(raw);
  if (!Array.isArray(v.items) || v.items.length > take) return invalid();
  if (v.nextOffset != null && (!count(v.nextOffset) || v.nextOffset <= offset ||
    (filtered ? v.nextOffset < offset + v.items.length : v.nextOffset !== offset + v.items.length))) return invalid();
  return { items: v.items.map(decode), nextOffset: v.nextOffset == null ? undefined : v.nextOffset as number };
}
export function discoveryWeek(raw: unknown): DiscoveryWeek {
  const v = record(raw);
  if (typeof v.weekOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.weekOf) || typeof v.timeZone !== 'string' || !v.timeZone ||
      !Array.isArray(v.items) || v.items.length > 100) return invalid();
  return { weekOf: v.weekOf, timeZone: v.timeZone, items: v.items.map(discoveryPick) };
}
function discoveryPick(raw: unknown): DiscoveryWeek['items'][number] {
  const track = record(raw);
  if (!uuid(track.trackId) || !uuid(track.assetId)) return invalid();
  return { trackId: track.trackId, assetId: track.assetId, title: text(track.title), artist: text(track.artist, true),
    album: text(track.album, true) || undefined, reason: text(track.reason) };
}
export function discoveryMood(raw: unknown, mood: MixMood): DiscoveryMood {
  const v = record(raw);
  if (v.mood !== mood || !Array.isArray(v.items) || v.items.length > 25) return invalid();
  return { mood, items: v.items.map(discoveryPick) };
}
export function isPlayableSlot(slot: DiscoverySlot): slot is DiscoverySlot & PlayableDiscoveryTrack {
  return slot.status === 'matched' && !!slot.trackId && !!slot.assetId;
}
export function discoverySuggestions(raw: unknown): DiscoverySuggestions {
  const v = record(raw);
  if (!Array.isArray(v.items) || v.items.length > 100 || !['ready', 'no_seeds', 'unavailable'].includes(String(v.status)) ||
      typeof v.weekOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.weekOf)) return invalid();
  return { weekOf: v.weekOf, timeZone: text(v.timeZone), status: v.status as DiscoverySuggestions['status'], items: v.items.map(item => {
    const row = record(item);
    if (!uuid(row.releaseGroupId)) return invalid();
    return { releaseGroupId: row.releaseGroupId, title: text(row.title), artist: text(row.artist), reason: text(row.reason) };
  }) };
}
export function discoveryAcquisition(raw: unknown): DiscoveryAcquisition {
  const v = record(raw);
  if (typeof v.enabled !== 'boolean' || typeof v.allowAlbums !== 'boolean' || (v.likedOnly !== undefined && typeof v.likedOnly !== 'boolean')) return invalid();
  return { enabled: v.enabled, allowAlbums: v.allowAlbums, likedOnly: v.likedOnly, queued: number(v.queued), submitted: number(v.submitted), review: number(v.review) };
}
