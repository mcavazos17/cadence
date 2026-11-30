import type { QueueItem } from '../contracts/playback';
import { catalogPath, parseCatalogPage, type CatalogScope } from '../session/catalog';
import { uuid } from '../session/collection-wire';
import { isPlayableSlot, validPlaylistId, savedTracksId } from '../session/discovery-wire';
import type { SessionClient, Track } from '../session/client';
import type { DownloadSnapshot } from '../offline/model';
import { resolveMusicEntries } from '../session/collections';
import { spokenRows } from './spoken-library';
import { itemCovers, type CarCover } from './artwork';

type Style = 'list' | 'grid';
type Icon = 'music' | 'podcasts' | 'books' | 'downloads' | 'songs' | 'albums' | 'artists' | 'playlists' | 'queue' | 'recent' | 'next';
export interface CarRow { id: string; title: string; subtitle?: string; browse?: true; icon?: Icon; style?: Style; childrenStyle?: Style; covers?: CarCover[] }
const folder = (id: string, title: string, icon: Icon, childrenStyle: Style = 'list'): CarRow =>
  ({ id, title, icon, childrenStyle, style: icon === 'next' ? 'list' : 'grid', browse: true });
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
  [...rows, folder(id + '?' + encodeURIComponent(String(cursor)), 'More', 'next')];
const offset = (cursor: string) => {
  if (cursor && !/^\d{1,8}$/.test(cursor)) throw new Error('Invalid page.');
  return Number(cursor);
};

/** Car hosts do not page lists themselves. The More folder carries the server cursor;
 * playable IDs contain only catalog identities. Source credentials stay in SessionClient. */
export class CarLibrary {
  private pages = new Map<string, QueueItem[]>();
  private spokenPages = new Map<string, { expires: number; pending: Promise<CarRow[] | undefined>; rows?: CarRow[] }>();
  private account?: string;
  constructor(private readonly api: CatalogApi, private readonly getDownloads: () => Promise<DownloadSnapshot>) {}

  private currentAccount() {
    const scope = JSON.stringify(this.api.listeningIdentity);
    if (this.account !== scope) { this.pages.clear(); this.spokenPages.clear(); this.account = scope; }
    return scope;
  }
  private cache(queue: QueueItem[], key: string, account: string | undefined) {
    if (this.currentAccount() !== account) throw new Error('Library changed.');
    this.pages.delete(key);
    this.pages.set(key, queue);
    if (this.pages.size > 12) this.pages.delete(this.pages.keys().next().value!);
    return queue.map(item => ({ id: songId(item), title: item.title, subtitle: item.artist, icon: 'songs' as const, style: 'list' as const, covers: itemCovers(item) }));
  }

  private async catalog(scope: CatalogScope, key: string, cursor = '') {
    const account = this.currentAccount();
    const path = catalogPath(scope, cursor).replace('take=100', 'take=' + size);
    const page = parseCatalogPage(await this.api.requestCatalog(path), scope);
    const playable = page.items.flatMap(item => item.kind === 'track' && item.available ? [fromTrack(item)] : []);
    const rows: CarRow[] = this.cache(playable, key + '?' + cursor, account);
    for (const item of page.items) {
      if (item.kind === 'album') rows.push({ ...folder('album/' + item.id, item.title, 'albums'), subtitle: item.artist, style: 'grid', covers: [{ kind: 'albums', id: item.id }] });
      if (item.kind === 'artist') rows.push({ ...folder('artist/' + item.id, item.name, 'artists'), style: 'grid', covers: [{ kind: 'artists', id: item.id }] });
    }
    return more(rows, key, page.nextCursor);
  }

  async search(query: string) {
    const term = query.trim().slice(0, 160);
    const music = this.catalog(searchScope(term), 'search/' + encodeURIComponent(term));
    if (!term) return music;
    const account = this.currentAccount();
    const sources = [...(this.api.capabilities.includes('spoken-collections') ? ['books','shows'] : []),
      ...(this.api.capabilities.includes('podcast-rss') ? ['feeds'] : [])];
    const [songs, ...shelves] = await Promise.allSettled([music, ...sources.map(kind => this.spoken(kind,''))]);
    if (account !== this.currentAccount()) throw new Error('Library changed.');
    if (songs!.status === 'rejected' && !shelves.some(s => s.status === 'fulfilled')) throw songs!.reason;
    const normalized = term.toLowerCase();
    const seen = new Set<string>();
    const matches = [...shelves.flatMap(s => s.status === 'fulfilled' ? s.value ?? [] : []),
      ...[...this.spokenPages.values()].flatMap(page => page.rows?.filter(row => /^(rss|episode)\//.test(row.id)) ?? [])]
      .filter(row => row.icon !== 'next' && (row.title + ' ' + (row.subtitle || '')).toLowerCase().includes(normalized))
      .filter(row => { if (seen.has(row.id)) return false; seen.add(row.id); return true; });
    const tracks = songs!.status === 'fulfilled' ? songs!.value ?? [] : [];
    return [...matches, ...tracks];
  }

  private spoken(key: string, cursor: string) {
    const account = this.currentAccount(), page = key + '?' + cursor;
    const cached = this.spokenPages.get(page);
    if (cached && cached.expires > Date.now()) return cached.pending;
    const pending = spokenRows(p => this.api.requestCatalog(p), key, cursor).then(rows => {
      if (this.currentAccount() !== account) throw new Error('Library changed.');
      const saved = this.spokenPages.get(page);
      if (saved?.pending === pending) saved.rows = rows;
      return rows;
    }).catch(error => {
      if (this.spokenPages.get(page)?.pending === pending) this.spokenPages.delete(page);
      throw error;
    });
    this.spokenPages.delete(page); this.spokenPages.set(page, {expires: Date.now() + 60000, pending});
    if (this.spokenPages.size > 16) this.spokenPages.delete(this.spokenPages.keys().next().value!);
    return pending;
  }

  async browse(path: string): Promise<CarRow[]> {
    const account = this.currentAccount();
    const [key, encoded = ''] = path.split('?');
    const cursor = decodeURIComponent(encoded);
    const imported = this.api.capabilities.includes('spoken-collections'), rss = this.api.capabilities.includes('podcast-rss');
    if (key === 'root') return [folder('music','Music','music'), folder('podcasts','Podcasts','podcasts','grid'),
      folder('books','Audiobooks','books','grid'), folder('downloads','Downloads','downloads')];
    if (key === 'library' || key === 'music') return [
      ...(this.api.capabilities.includes('spotify-discovery') ? [folder('spotify/'+savedTracksId,'Liked Songs','playlists')] : []),
      folder('albums','Albums','albums','grid'), folder('artists','Artists','artists','grid'), folder('songs','Songs','songs'),
      folder('playlists','Playlists','playlists'), folder('queue','Play queue','queue'),
      ...(key === 'library' && imported ? [folder('books','Audiobooks','books','grid'),folder('shows','Imported podcasts','podcasts','grid')] : []),
      ...(key === 'library' && rss ? [folder('feeds','Podcast subscriptions','podcasts','grid')] : [])];
    if (key === 'podcasts') {
      const pages = await Promise.all([...(rss ? ['feeds'] : []), ...(imported ? ['shows'] : [])]
        .map(kind => this.spoken(kind,'')));
      return pages.flatMap(page => page ?? []);
    }
    if (key === 'books' && !imported) return [];
    if (key === 'songs') return this.catalog(searchScope(), key, cursor);
    if (key === 'albums' || key === 'artists') return this.catalog({kind: key}, key, cursor);
    if (key === 'downloads') {
      const list = (await this.getDownloads()).items.filter(t => t.state === 'complete');
      const start = offset(cursor);
      return more(list.slice(start, start + size).map(t => ({id: 'download/' + t.id, title: t.title, subtitle: t.artist, icon: 'downloads', style: 'list',
        covers: t.spoken?.entity.kind === 'books' ? [{kind:'books',id:t.spoken.entity.id}] :
          [{ kind: t.resourceKind === 'episode' ? 'podcast-episodes' : 'tracks', id:t.trackId }]})), key,
        start + size < list.length ? start + size : undefined);
    }
    if (key === 'playlists') {
      const rows: CarRow[] = [];
      if (this.api.capabilities.includes('music-collections')) rows.push(folder('personal','Your playlists','playlists'));
      if (this.api.capabilities.includes('spotify-discovery')) rows.push(folder('imported','From Spotify','playlists'));
      return rows;
    }
    if (key === 'personal') {
      const p = await this.api.playlists(cursor || undefined);
      return more(p.items.map(t => folder('playlist/' + t.id, t.name,'playlists')), key, p.nextCursor);
    }
    if (key === 'imported') {
      const p = await this.api.discoveryPlaylists(offset(cursor));
      return more(p.items.map(t => folder('spotify/' + t.id, t.name,'playlists')), key, p.nextOffset);
    }
    if (/^(books|shows|feeds|feed\/|show\/)/.test(key!)) return await this.spoken(key!,cursor) ?? [];
    const [type, id] = key!.split('/');
    if (type === 'search') return this.catalog(searchScope(decodeURIComponent(id ?? '')), key!, cursor);
    if (type === 'spotify' && validPlaylistId(id)) {
      const p = await this.api.discoveryPlaylistTracks(id, offset(cursor), size);
      const q = p.items.filter(isPlayableSlot).map(t => ({ ...fromTrack({id:t.trackId,title:t.title,artist:t.artist,album:t.album,available:true}),
        catalogSource:{trackId:t.trackId,assetId:t.assetId} }));
      return more(this.cache(q, path, account), key!, p.nextOffset);
    }
    if (!uuid(id)) throw new Error('Unknown media item.');
    if (type === 'album' || type === 'artist') return this.catalog({kind:type === 'album' ? 'albumTracks' : 'artistTracks',id}, key!, cursor);
    if (type === 'playlist') {
      const start = offset(cursor);
      const p = await this.api.playlist(id);
      const tracks = await resolveMusicEntries(p.entries.slice(start,start+size).map(e=>({key:e.id,trackId:e.trackId})), t=>this.detail(t));
      return more(this.cache(tracks.flatMap(row => row.track?.available ? [fromTrack(row.track)] : []), path, account),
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
