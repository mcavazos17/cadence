import { uuid, label, count } from '../session/collection-wire';
import { albumReviewActions, type AlbumReviewAction, type AlbumReview, requestStatuses, type CandidatePage, type MusicCandidate, type MusicRequest, type RequestKind, type RequestOptions, type RequestPage, type RequestProvider, type RequestStatus } from './types';
const requireValue = (condition: unknown): void => { if (!condition) throw new Error('invalid_response'); };
const record = (value: unknown): Record<string, unknown> => { requireValue(value && typeof value === 'object' && !Array.isArray(value)); return value as Record<string, unknown>; };
export const validProvider = (value: unknown): value is RequestProvider => value === 'droppedneedle' || value === 'lidarr' || value === 'quarry';
export const validKind = (value: unknown): value is RequestKind => value === 'album' || value === 'track';
const timestamp = (value: unknown): string => { requireValue(typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value))); return value as string; };
function identity(raw: Record<string, unknown>) {
  requireValue(validProvider(raw.provider) && validKind(raw.kind) && label(raw.title, 500) && raw.title.trim() && label(raw.artist, 500));
  return { provider: raw.provider as RequestProvider, kind: raw.kind as RequestKind, title: raw.title as string, artist: raw.artist as string };
}
function unique<T>(items: T[], key: (value: T) => string): T[] {
  requireValue(new Set(items.map(key)).size === items.length); return items;
}
export function parseRequestOptions(value: unknown): RequestOptions {
  const raw = record(value);
  requireValue(typeof raw.allowed === 'boolean' && Array.isArray(raw.providers) && raw.providers.length <= 2 && count(raw.pollAfterSeconds) && raw.pollAfterSeconds >= 15 && raw.pollAfterSeconds <= 3600);
  const providers = (raw.providers as unknown[]).map(value => {
    const provider = record(value);
    requireValue(validProvider(provider.id) && label(provider.label, 100) && provider.label.trim() && Array.isArray(provider.kinds) && provider.kinds.length > 0 && provider.kinds.length <= 2 && provider.kinds.every(validKind));
    return { id: provider.id as RequestProvider, label: provider.label as string, kinds: unique(provider.kinds as RequestKind[], v => v) };
  });
  return { allowed: raw.allowed as boolean, providers: unique(providers, v => v.id), pollAfterSeconds: raw.pollAfterSeconds as number };
}
function candidateMetadata(item: Record<string, unknown>): Partial<MusicCandidate> {
  const fields: Partial<MusicCandidate> = {};
  for (const key of ['albumTitle', 'releaseType', 'description', 'artistDescription'] as const) {
    const value = item[key];
    if (typeof value === 'string' && value.trim() && value.length <= 6000) fields[key] = value.trim();
  }
  for (const key of ['trackCount', 'durationSeconds'] as const) {
    const value = item[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1000000) fields[key] = value;
  }
  if (Array.isArray(item.genres)) fields.genres = item.genres.slice(0, 8).filter((s): s is string => typeof s === 'string' && !!s.trim() && s.length <= 100);
    for (const key of ['musicBrainzArtistId', 'musicBrainzReleaseGroupId', 'musicBrainzRecordingId'] as const) {
    if (uuid(item[key])) fields[key] = item[key];
  }
  return fields;
}
export function parseCandidateItems(value: unknown): MusicCandidate[] {
  requireValue(Array.isArray(value) && value.length <= 100);
  const items: MusicCandidate[] = (value as unknown[]).map(value => {
    const item = record(value); requireValue(uuid(item.candidateId) && (item.year == null || count(item.year) && item.year >= 1 && item.year <= 9999));
    return { ...identity(item), ...candidateMetadata(item), candidateId: item.candidateId as string, ...(item.year == null ? {} : { year: item.year as number }) };
  });
  return unique(items, v => v.candidateId.toLowerCase());
}
export function parseCandidatePage(value: unknown): CandidatePage {
  const raw = record(value);
  requireValue(raw.nextOffset == null || count(raw.nextOffset) && raw.nextOffset <= 2147483627 && raw.nextOffset % 20 === 0);
  return { items: parseCandidateItems(raw.items), expiresUtc: timestamp(raw.expiresUtc), ...(raw.nextOffset == null ? {} : { nextOffset: raw.nextOffset as number }) };
}
export function parseMusicRequest(value: unknown): MusicRequest {
  const raw = record(value);
  requireValue(uuid(raw.id) && requestStatuses.includes(raw.status as RequestStatus) && (raw.errorCode == null || typeof raw.errorCode === 'string' && /^[a-z0-9_]{1,100}$/.test(raw.errorCode)));
  let playable: MusicRequest['playable'];
  if (raw.playable != null) {
    const media = record(raw.playable);
    requireValue(raw.status === 'available' && (media.albumId == null || uuid(media.albumId)) && Array.isArray(media.tracks) && media.tracks.length > 0 && media.tracks.length <= 1000);
    const tracks = (media.tracks as unknown[]).map(value => { const track = record(value); requireValue(uuid(track.trackId) && uuid(track.assetId)); return { trackId: track.trackId as string, assetId: track.assetId as string }; });
    playable = { tracks: unique(tracks, v => `${v.trackId.toLowerCase()}:${v.assetId.toLowerCase()}`), ...(media.albumId == null ? {} : { albumId: media.albumId as string }) };
  }
  requireValue(raw.status !== 'available' || playable);
  return { ...identity(raw), id: raw.id as string, status: raw.status as RequestStatus, createdUtc: timestamp(raw.createdUtc), updatedUtc: timestamp(raw.updatedUtc),
      ...(raw.errorCode == null ? {} : { errorCode: raw.errorCode as string }),
      ...(uuid(raw.albumFallbackId) ? { albumFallbackId: raw.albumFallbackId } : {}), ...(playable ? { playable } : {}) };
}
export function parseRequestPage(value: unknown): RequestPage {
  const raw = record(value);
  requireValue(Array.isArray(raw.items) && raw.items.length <= 100 && (raw.nextCursor == null || uuid(raw.nextCursor)));
  const items = (raw.items as unknown[]).map(parseMusicRequest);
  return { items: unique(items, v => v.id.toLowerCase()), ...(raw.nextCursor == null ? {} : { nextCursor: raw.nextCursor as string }) };
}

export function parseAlbumReview(value: unknown): AlbumReview {
  const raw = record(value);
  requireValue(uuid(raw.id) && label(raw.revision, 512) && raw.revision.trim() &&
    typeof raw.reason === 'string' && /^[a-z0-9_]{1,100}$/.test(raw.reason));
  function tracks(value: unknown): string[] {
    requireValue(Array.isArray(value) && value.length <= 512 && value.every(title => label(title, 500) && title.trim()));
    return value as string[];
  }
  requireValue(Array.isArray(raw.actions) && raw.actions.length <= 16 && raw.actions.every(action => label(action, 64)));
  const actions = (raw.actions as string[]).filter((action): action is AlbumReviewAction => albumReviewActions.includes(action as AlbumReviewAction));
  const observedTracks = tracks(raw.observedTracks);
  requireValue(!actions.includes('accept-edition') || observedTracks.length > 0);
  return { id: raw.id as string, revision: raw.revision as string, reason: raw.reason as string,
    expectedTracks: tracks(raw.expectedTracks), observedTracks, actions: unique(actions, action => action) };
}
