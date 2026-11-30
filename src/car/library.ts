import type { QueueItem } from '../contracts/playback';
import { catalogPath, parseCatalogPage, type CatalogScope } from '../session/catalog';
import { uuid } from '../session/collection-wire';
import { isPlayableSlot, validPlaylistId } from '../session/discovery-wire';
import type { SessionClient, Track } from '../session/client';
import type { DownloadSnapshot } from '../offline/model';
import { resolveMusicEntries } from '../session/collections';
import { spokenRows } from './spoken-library';

export interface CarRow { id: string; title: string; subtitle?: string; browse?: true }
const folder = (id: string, title: string): CarRow => ({ id, title, browse: true });
const size = 40;
type CatalogApi = Pick<SessionClient, 'listeningIdentity' | 'capabilities' | 'requestCatalog' | 'playlists' | 'playlist' | 'discoveryPlaylists' | 'discoveryPlaylistTracks'>;

function fromTrack(t: Track): QueueItem {
  return { id: t.id, title: t.title, artist: t.artist, albumTitle: t.album, artworkAlbumId: t.albumId,
    durationSeconds: t.durationMs == null ? undefined : t.durationMs / 1000,
    mediaKind: 'music', catalogSource: { trackId: t.id } };
}
function songId(t: QueueItem) { return 'song/' + t.id + (t.catalogSource?.assetId ? '/' + t.catalogSource.assetId : ''); }
const searchScope = (query = ''): CatalogScope => ({ kind: 'tracks', query });
const more = (rows: CarRow[], id: string, cursor?: string | number) => cursor == null ? rows :
  [...rows, folder(id + '?' + encodeURIComponent(String(cursor)), 'More')];
const offset = (cursor: string) => {
  if (cursor && !/^\d{1,8}$/.test(cursor)) throw new Error('Invalid page.');
  return Number(cursor);
};

/** Car hosts do not page lists themselves. The More folder carries the server cursor;
 * playable IDs contain only catalog identities. Source credentials stay in SessionClient. */
export class CarLibrary {
  private pages = new Map<string, QueueItem[]>();
  private account?: string;
  constructor(private readonly api: CatalogApi, private readonly getDownloads: () => Promise<DownloadSnapshot>) {}

  private cache(queue: QueueItem[], key: string) {
    const scope = JSON.stringify(this.api.listeningIdentity);
    if (this.account !== scope) { this.pages.clear(); this.account = scope; }
    this.pages.delete(key);
    this.pages.set(key, queue);
    if (this.pages.size > 12) this.pages.delete(this.pages.keys().next().value!);
    return queue.map(item => ({ id: songId(item), title: item.title, subtitle: item.artist }));
  }

  private async catalog(scope: CatalogScope, key: string, cursor = '') {
    const path = catalogPath(scope, cursor).replace('take=100', 'take=' + size);
    const page = parseCatalogPage(await this.api.requestCatalog(path), scope);
    const playable = page.items.flatMap(item => item.kind === 'track' && item.available ? [fromTrack(item)] : []);
    const rows: CarRow[] = this.cache(playable, key + '?' + cursor);
    for (const item of page.items) {
      if (item.kind === 'album') rows.push({ ...folder('album/' + item.id, item.title), subtitle: item.artist });
      if (item.kind === 'artist') rows.push(folder('artist/' + item.id, item.name));
    }
    return more(rows, key, page.nextCursor);
  }

  async search(query: string) {
    const term = query.trim().slice(0, 160);
    return this.catalog(searchScope(term), 'search/' + encodeURIComponent(term));
  }

  async browse(path: string): Promise<CarRow[]> {
    const [key, encoded = ''] = path.split('?');
    const cursor = decodeURIComponent(encoded);
    if (key === 'root') return [folder('library','Library'), folder('playlists','Playlists'), folder('downloads','Downloads'), folder('queue','Play queue')];
    if (key === 'library') return [folder('songs','Songs'),folder('albums','Albums'),folder('artists','Artists'),
      ...(this.api.capabilities.includes('spoken-collections') ? [folder('books','Audiobooks'),folder('shows','Imported podcasts')] : []),
      ...(this.api.capabilities.includes('podcast-rss') ? [folder('feeds','Podcast subscriptions')] : [])];
    if (key === 'songs') return this.catalog(searchScope(), key, cursor);
    if (key === 'albums' || key === 'artists') return this.catalog({kind: key}, key, cursor);
    if (key === 'downloads') {
      const list = (await this.getDownloads()).items.filter(t => t.state === 'complete');
      const start = offset(cursor);
      return more(list.slice(start, start + size).map(t => ({id: 'download/' + t.id, title: t.title, subtitle: t.artist})), key,
        start + size < list.length ? start + size : undefined);
    }
    if (key === 'playlists') {
      const rows: CarRow[] = [];
      if (this.api.capabilities.includes('music-collections')) rows.push(folder('personal','Your playlists'));
      if (this.api.capabilities.includes('spotify-discovery')) rows.push(folder('imported','From Spotify'));
      return rows;
    }
    if (key === 'personal') {
      const p = await this.api.playlists(cursor || undefined);
      return more(p.items.map(t => folder('playlist/' + t.id, t.name)), key, p.nextCursor);
    }
    if (key === 'imported') {
      const p = await this.api.discoveryPlaylists(offset(cursor));
      return more(p.items.map(t => folder('spotify/' + t.id, t.name)), key, p.nextOffset);
    }
    const spoken = await spokenRows(p=>this.api.requestCatalog(p),key!,cursor);
    if (spoken) return spoken;
    const [type, id] = key!.split('/');
    if (type === 'search') return this.catalog(searchScope(decodeURIComponent(id ?? '')), key!, cursor);
    if (type === 'spotify' && validPlaylistId(id)) {
      const p = await this.api.discoveryPlaylistTracks(id, offset(cursor), size);
      const q = p.items.filter(isPlayableSlot).map(t => ({ ...fromTrack({id:t.trackId,title:t.title,artist:t.artist,album:t.album,available:true}),
        catalogSource:{trackId:t.trackId,assetId:t.assetId} }));
      return more(this.cache(q, path), key!, p.nextOffset);
    }
    if (!uuid(id)) throw new Error('Unknown media item.');
    if (type === 'album' || type === 'artist') return this.catalog({kind:type === 'album' ? 'albumTracks' : 'artistTracks',id}, key!, cursor);
    if (type === 'playlist') {
      const start = offset(cursor);
      const p = await this.api.playlist(id);
      const tracks = await resolveMusicEntries(p.entries.slice(start,start+size).map(e=>({key:e.id,trackId:e.trackId})), t=>this.detail(t));
      return more(this.cache(tracks.flatMap(row => row.track?.available ? [fromTrack(row.track)] : []), path),
        key!, start+size < p.entries.length ? start+size : undefined);
    }
    throw new Error('Unknown media folder.');
  }

  private async detail(id: string) {
    const raw = await this.api.requestCatalog('/tracks/' + id);
    const track = parseCatalogPage({items:[raw],total:1}, searchScope()).items[0];
    if (!track || track.kind !== 'track' || track.id !== id || !track.available) throw new Error('Song unavailable.');
    return track;
  }

  async selection(itemId: string): Promise<{ queue: QueueItem[]; index: number }> {
    const [kind,id,asset,...extra] = itemId.split('/');
    if (kind !== 'song' || !uuid(id) || (asset !== undefined && !uuid(asset)) || extra.length) throw new Error('Unknown song.');
    if (this.account === JSON.stringify(this.api.listeningIdentity)) {
      for (const queue of Array.from(this.pages.values()).reverse()) {
        const index = queue.findIndex(t => songId(t) === itemId);
        if (index >= 0) return {queue,index};
      }
    }
    const song = fromTrack(await this.detail(id));
    if (asset) song.catalogSource = { trackId: id, assetId: asset };
    return {queue:[song],index:0};
  }
}
