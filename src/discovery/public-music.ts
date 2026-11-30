import { readAppleDirectory, type DirectoryFetch } from './apple-directory';
import { plain, publicUrl } from '../metadata/provider';
import { directoryCoverUrl } from './public-podcasts';
import { relevance, similarSpelling } from './spelling';
import { readPublicDirectory } from './public-directory';

export type CatalogFilter = 'all' | 'artist' | 'album' | 'song';
export interface PublicMusicItem {
  key: string; kind: Exclude<CatalogFilter, 'all'>; id: number; title: string; artist: string;
  artistId?: number; albumId?: number; album?: string; albumArtist?: string; year?: string; genre?: string;
  count?: number; duration?: number; artwork?: {id: number; url: string}; catalogUrl?: string;
}
export interface MusicBrowse { term: string; filter: CatalogFilter; artist?: PublicMusicItem; album?: PublicMusicItem }
export interface MusicPage { items: PublicMusicItem[]; next?: number; fingerprint: string; album?: PublicMusicItem; matchedTerm?: string }
export const validMusicTerm = (s: string) => s.trim().length >= 2 && s.trim().length <= 160 && !/:\/\/|[\u0000-\u001f]/.test(s);
const id = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;
const pageSize = 24;
const entities = { all: 'musicArtist,album,song', artist: 'musicArtist', album: 'album', song: 'song' };

function parse(raw: unknown): PublicMusicItem | undefined {
  if (!raw || typeof raw !== 'object') return;
  const row = raw as Record<string, unknown>;
  const kind = row.wrapperType === 'artist' ? 'artist' : row.wrapperType === 'collection' && row.collectionType === 'Album' ? 'album' :
    row.wrapperType === 'track' && row.kind === 'song' ? 'song' : undefined;
  if (!kind) return;
  const number = kind === 'artist' ? row.artistId : kind === 'album' ? row.collectionId : row.trackId;
  const artist = plain(row.artistName, 250), album = plain(row.collectionName, 250);
  const title = kind === 'artist' ? artist : kind === 'album' ? album : plain(row.trackName, 250);
  if (!id(number) || !title || !artist) return;
  const albumId = id(row.collectionId) ? row.collectionId : undefined;
  const duration = id(row.trackTimeMillis) ? Math.round(row.trackTimeMillis / 1000) : undefined;
  const url = directoryCoverUrl(row.artworkUrl100);
  const catalogUrl = publicUrl(row.collectionViewUrl ?? row.artistLinkUrl ?? row.trackViewUrl, ['music.apple.com', 'itunes.apple.com']);
  return { key: kind + ':' + number, kind, id: number, artist, title, album, albumId,
    ...(url && albumId ? { artwork: { url, id: albumId } } : {}),
    ...(catalogUrl ? { catalogUrl } : {}),
    albumArtist: plain(row.collectionArtistName, 250) || (kind === 'album' ? artist : undefined),
    artistId: id(row.artistId) ? row.artistId : undefined, year: /^\d{4}/.exec(plain(row.releaseDate, 40))?.[0],
    genre: plain(row.primaryGenreName, 100), count: id(row.trackCount) ? row.trackCount : undefined, duration };
}

export function createMusicBrowse(fetcher: DirectoryFetch, now = Date.now) {
  // Apple search returns the same records for different offsets. Grow the result window on demand; merge by public ID.
  const recent = new Map<string, { until: number; page: MusicPage }>();
  async function catalogSpelling(term: string, filter: CatalogFilter, signal?: AbortSignal) {
    const entity = { all: 'track', artist: 'artist', song: 'track', album: 'album' }[filter];
    const url = new URL('https://api.deezer.com/search/' + entity);
    url.searchParams.set('q', term); url.searchParams.set('limit', '8');
    try {
      const raw = await readPublicDirectory(fetcher, url, signal, 128 * 1024) as {
        data?: { name?: unknown; title?: unknown; title_short?: unknown; artist?: {name?: unknown}; album?: {title?: unknown} }[]
      };
      if (!Array.isArray(raw?.data)) return;
      for (const row of raw.data.slice(0, 8)) {
        // A live/remastered edition can supply a spelling, but never the identity to request.
        const base = plain(row?.title, 250).replace(/\s*\((?:live|remastered|deluxe|expanded)\b[^)]*\)$/i, '');
        const names = filter === 'artist' ? [row?.name] : [row?.title_short, row?.title, base,
          ...(filter === 'all' ? [row?.artist?.name, row?.album?.title] : [])];
        const match = names.find((name): name is string => similarSpelling(term, name));
        if (match) return match;
      }
    } catch { /* The literal catalog response remains available. */ }
  }
  async function search(browse: MusicBrowse, offset: number, signal?: AbortSignal): Promise<MusicPage> {
    const { filter, artist, album } = browse;
    const term = (artist?.title ?? browse.term).trim();
    if ((!album && !validMusicTerm(term)) || !Number.isSafeInteger(offset) || offset < 0 || offset >= 200 || (album && !id(album.albumId)))
      throw new Error('Enter an artist, album or song title.');
    const limit = Math.min(200, offset ? offset * 2 : pageSize);
    const url = new URL('https://itunes.apple.com/' + (album ? 'lookup' : 'search'));
    const params: Record<string, string> = album ? { id: String(album.albumId), entity: 'song', limit: '200' } :
      { term, media: 'music', entity: entities[filter], limit: String(limit) };
    if (artist && !album) params.attribute = 'artistTerm';
    for (const [k,v] of Object.entries({ country: 'US', ...params })) url.searchParams.set(k, v);
    const key = JSON.stringify([url.href, artist?.id]);
    const hit = recent.get(key);
    if (hit && hit.until > now()) return hit.page;
    const raw = await readAppleDirectory(fetcher, url, signal, 1024 * 1024);
    if (!raw || typeof raw !== 'object' || !('results' in raw) || !Array.isArray(raw.results)) throw new Error('Unreadable music catalog.');
    const parsed = raw.results.map(parse).filter((row): row is PublicMusicItem => !!row);
    const albumRecord = album && parsed.find(row => row.kind === 'album' && row.id === album.albumId);
    const items = parsed.filter(row => (!album || row.kind === 'song' && row.albumId === album.albumId) &&
      (!artist || album || row.artistId === artist.id) && (album || filter === 'all' || row.kind === filter))
      .map(row => albumRecord ? { ...row, albumArtist: albumRecord.artist } : row);
    const page = { items: [...new Map(items.map(row => [row.key, row])).values()],
      next: !album && limit < 200 && raw.results.length >= limit ? limit : undefined,
      fingerprint: parsed.map(row => row.key).join(' '), album: albumRecord };
    if (!signal?.aborted) {
      recent.set(key, { until: now() + 5 * 60_000, page });
      if (recent.size > 60) recent.delete(recent.keys().next().value!);
    }
    return page;
  }
  return async (browse: MusicBrowse, offset = 0, signal?: AbortSignal): Promise<MusicPage> => {
    const page = await search(browse, offset, signal);
    if (browse.artist || browse.album || offset || signal?.aborted) return page;
    const scores = page.items.map(item => ({ item, score: relevance(browse.term, item.title, item.artist, item.album) }));
    if (scores.some(row => row.score > 0)) {
      return { ...page, items: scores.sort((a, b) => b.score - a.score).map(row => row.item) };
    }
    const matchedTerm = await catalogSpelling(browse.term, browse.filter, signal);
    if (!matchedTerm || signal?.aborted) return page;
    try {
      const corrected = await search({ ...browse, term: matchedTerm }, 0, signal);
      if (corrected.items.some(item => relevance(matchedTerm, item.title, item.artist, item.album))) {
        const items = [...new Map([...corrected.items, ...page.items].map(item => [item.key, item])).values()];
        return { ...corrected, items, matchedTerm };
      }
    } catch { /* The initial results remain usable if the optional alternate lookup fails. */ }
    return page;
  };
}
