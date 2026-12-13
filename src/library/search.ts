import { catalogPath, parseCatalogPage, type CatalogEntry, type CatalogTrack, type CatalogRequest, type CatalogScope } from '../session/catalog';

export type SearchKind = 'all' | CatalogEntry['kind'];
export type SearchRecord = {item: CatalogEntry; name: string; compact: string; credits: string; fields: string; compactFields: string};
export const searchText = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function searchRecord(item: CatalogEntry): SearchRecord {
  const name = searchText(item.kind === 'artist' ? item.name : item.title);
  const credits = searchText(item.kind === 'track' ? [item.artist, item.album].filter(Boolean).join(' ') : item.kind === 'album' ? item.artist ?? '' : '');
  return {item, name, credits, compact: name.replaceAll(' ', ''), fields: [name, credits].filter(Boolean).join(' '),
    compactFields: [name.replaceAll(' ', ''), credits.replaceAll(' ', '')].join(' ')};
}

export function rankedLibraryMatches(records: readonly SearchRecord[], query: string): CatalogEntry[] {
  const term = searchText(query);
  if (!term) return [];
  const tokens = [...new Set(term.split(' '))], compact = term.replaceAll(' ', '');
  const hits: {row: SearchRecord; rank: number}[] = [];
  for (const row of records) {
    if (!tokens.every(token => row.fields.includes(token) || row.compactFields.includes(token))) continue;
    const rank = row.name === term || row.compact === compact ? 0 : row.name.startsWith(term) ? 1 :
      (' ' + row.name).includes(' ' + term) ? 2 : row.name.includes(term) || row.compact.includes(compact) ? 3 :
      tokens.every(token => row.name.includes(token)) ? 4 : tokens.some(token => row.name.includes(token)) ? 5 : 6;
    hits.push({row, rank});
  }
  const priority = {artist: 0, album: 1, track: 2};
  const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  return hits.sort((a,b) => a.rank - b.rank || priority[a.row.item.kind] - priority[b.row.item.kind] ||
    compare(a.row.name, b.row.name) || compare(a.row.credits, b.row.credits) || compare(a.row.item.id, b.row.item.id)).map(hit => hit.row.item);
}

/** Walk to the terminal cursor, keeping only the scoped response and rejecting loops. */
export async function readSearchPages(scope: CatalogScope, request: CatalogRequest, current: () => boolean,
  pageReady: (items: CatalogEntry[]) => void) {
  let cursor = '';
  const seen = new Set<string>();
  do {
    if (!current()) return;
    const raw = await request(catalogPath(scope, cursor));
    if (!current()) return;
    const page = parseCatalogPage(raw, scope);
    pageReady(page.items.filter(item => item.available));
    cursor = page.nextCursor ?? '';
    if (cursor && seen.has(cursor)) throw Error('Your library returned a repeated page.');
    seen.add(cursor);
  } while (cursor);
}

export function trackAlbumKey(track: CatalogTrack) {
  return track.albumId ?? ('local:album:' + JSON.stringify([searchText(track.album ?? ''), searchText(track.albumArtist ?? track.artist ?? '')]));
}
export function savedGroupTracks(group: Exclude<CatalogEntry, CatalogTrack>, records: readonly SearchRecord[]) {
  return records.flatMap(({item}) => {
    if (item.kind !== 'track') return [];
    if (group.kind === 'album') {
      if (trackAlbumKey(item) === group.id) return [item];
      const sameRelease = !item.albumId && item.album && searchText(item.album) === searchText(group.title)
        && searchText(item.albumArtist ?? item.artist ?? '') === searchText(group.artist ?? '');
      return sameRelease ? [item] : [];
    }
    if (item.artistId === group.id || item.albumArtistId === group.id) return [item];
    const name = searchText(group.name);
    return !item.artistId && searchText(item.artist ?? '') === name || !item.albumArtistId && searchText(item.albumArtist ?? '') === name ? [item] : [];
  });
}

/** Previous phone releases kept track credits as text. Those rows still yield
 * browsable local groups until the canonical paged directory supplies their IDs. */
export function groupsFromTracks(rows: readonly SearchRecord[]): CatalogEntry[] {
  const albums = new Map<string, Extract<CatalogEntry,{kind:'album'}>>();
  const artists = new Map<string, {row:Extract<CatalogEntry,{kind:'artist'}>; albums:Set<string>}>();
  for (const {item} of rows) {
    if (item.kind !== 'track') continue;
    const albumId = trackAlbumKey(item);
    if (item.album) {
      const album = albums.get(albumId);
      if (album) album.trackCount++;
      else albums.set(albumId,{kind:'album',id:albumId,title:item.album,artist:item.albumArtist ?? item.artist,trackCount:1,available:true});
    }
    const seen = new Set<string>();
    for (const [name, id] of [[item.artist,item.artistId],[item.albumArtist,item.albumArtistId]]) {
      if (!name) continue;
      const key = id ?? 'local:artist:' + searchText(name);
      if (seen.has(key)) continue;
      seen.add(key);
      let artist = artists.get(key);
      if (!artist) { artist = {row:{kind:'artist', id:key, name, trackCount:0, albumCount:0, available:true}, albums:new Set()}; artists.set(key,artist); }
      artist.row.trackCount++;
      if (item.album) artist.albums.add(albumId);
    }
  }
  return [...albums.values(), ...[...artists.values()].map(({row,albums}) => ({...row,albumCount:albums.size}))];
}

export interface LibrarySearchSnapshot {
  records: readonly SearchRecord[];
  loading: boolean;
  incomplete: boolean;
}
export interface LibrarySearchFeed {
  subscribe: (callback: () => void) => () => void;
  getSnapshot: () => LibrarySearchSnapshot;
  refresh: () => void;
  preview?: (query: string, current: () => boolean) => Promise<SearchRecord[]>;
}
