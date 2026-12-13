import { mbid, plain, type JsonFetch } from '../metadata/provider';
import type { MusicCandidate, RequestKind } from '../music-requests/types';

export interface CatalogMatch { id: string; kind: RequestKind; title: string; artist: string; album?: string; year?: string; durationSeconds?: number }
export interface VideoMatch { id: string; kind: 'video' | 'playlist'; title: string; channel?: string; durationSeconds?: number }
export type VideoMode = 'videos' | 'playlists' | 'tracks';
export interface SearchPage<T> { items: T[]; nextOffset?: number; skipped?: number }
const size = 20;
const object = (raw: unknown): Record<string, unknown> => raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string,unknown> : {};
const playlistId = /^(?:PL|OLAK5uy_|RDCLAK5uy_)[A-Za-z0-9_-]{10,80}$/;
export function videoQuery(mode: VideoMode, query: string, offset: number) {
  if (!['videos','playlists','tracks'].includes(mode) || !Number.isSafeInteger(offset) || offset < 0 || offset > 2147483634 || offset % 12 ||
    !query.trim() || query.length > 200 || /[\u0000-\u001f\u007f]/.test(query) || (mode === 'tracks' && !playlistId.test(query))) throw new Error('Invalid YouTube search.');
  return '/music-requests/shared/youtube-search?' + new URLSearchParams({mode, q:query.trim(), offset:String(offset)});
}
export function readVideoPage(raw: unknown, mode: VideoMode, offset: number): SearchPage<VideoMatch> {
  const page = object(raw);
  if (!Array.isArray(page.items) || page.items.length > 12 || (page.nextOffset != null && page.nextOffset !== offset + 12))
    throw new Error('Unreadable YouTube results.');
  const items: VideoMatch[] = page.items.map(value => {
    const v = object(value);
    const kind = mode === 'playlists' ? 'playlist' : 'video';
    if (v.kind !== kind || typeof v.id !== 'string' || !(kind === 'video' ? /^[A-Za-z0-9_-]{11}$/ : playlistId).test(v.id) ||
      typeof v.title !== 'string' || !v.title.trim()) throw new Error('Invalid YouTube result.');
    return { id:v.id, kind, title:v.title, channel:typeof v.channel === 'string' ? v.channel : undefined,
      durationSeconds:typeof v.durationSeconds === 'number' && Number.isFinite(v.durationSeconds) && v.durationSeconds >= 0 ? v.durationSeconds : undefined };
  });
  return {items, skipped:typeof page.skipped === 'number' && Number.isInteger(page.skipped) && page.skipped >= 0 && page.skipped <= 12 ? page.skipped : 0, nextOffset:page.nextOffset == null ? undefined : offset + 12};
}

export async function catalogMatches(get: JsonFetch, kind: RequestKind, term: string, offset: number): Promise<SearchPage<CatalogMatch>> {
  if (!Number.isSafeInteger(offset) || offset < 0 || !term.trim() || term.length > 200) throw new Error('Invalid music catalog search.');
  const entity = kind === 'track' ? 'recording' : 'release-group';
  const words = term.normalize('NFKC').trim().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (!words.length) throw new Error('Enter an artist or title.');
  const field = kind === 'track' ? 'recording' : 'releasegroup';
  const query = words.map(w => '(' + field + ':"' + w + '" OR artist:"' + w + '")').join(' AND ');
  const params = new URLSearchParams({fmt:'json', query, limit:String(size), offset:String(offset)});
  const page = object(await get('https://musicbrainz.org/ws/2/' + entity + '?' + params));
  const rows = page[entity + 's'];
  if (!Array.isArray(rows) || rows.length > size || page.offset !== offset || typeof page.count !== 'number' || !Number.isSafeInteger(page.count))
    throw new Error('Unreadable MusicBrainz results.');
  const items: CatalogMatch[] = [];
  for (const entry of rows) {
    const r = object(entry);
    const title = plain(r.title, 500);
    if (typeof r.id !== 'string' || !mbid.test(r.id) || !title) continue;
    const artist = Array.isArray(r['artist-credit']) ? r['artist-credit'].map(credit => {
      const c = object(credit);
      return plain(c.name ?? object(c.artist).name, 250) + (typeof c.joinphrase === 'string' ? c.joinphrase : '');
    }).join('').trim() : '';
    const album = Array.isArray(r.releases) ? plain(object(r.releases[0]).title, 250) : undefined;
    items.push({id:r.id.toLowerCase(), kind, title, artist, album, durationSeconds:typeof r.length === 'number' && r.length > 0 ? Math.round(r.length / 1000) : undefined, year:/^\d{4}/.exec(plain(r['first-release-date'], 20))?.[0]});
  }
  const position = offset + rows.length;
  return {items, nextOffset:rows.length && position < page.count ? position : undefined};
}

export function exactMatch(row: CatalogMatch, candidates: MusicCandidate[]) {
  return candidates.find(c => c.kind === row.kind && (row.kind === 'track' ? c.musicBrainzRecordingId : c.musicBrainzReleaseGroupId)?.toLowerCase() === row.id);
}
