import { plain } from '../metadata/provider';
import { readPublicDirectory, type DirectoryFetch } from '../discovery/public-directory';
import { previewSearchTerm, type PreviewEdition, type PreviewListing, type PreviewSelection, type SampleTrack } from './previews';

function readDeezerDirectory(fetchDirectory: DirectoryFetch, url: URL, signal?: AbortSignal) {
  if (url.origin !== 'https://api.deezer.com' || url.username || url.password ||
      !/^\/(?:search(?:\/album)?|album\/[1-9]\d*\/tracks)$/.test(url.pathname)) throw new Error('Unsupported preview catalog.');
  return readPublicDirectory(fetchDirectory, url, signal, 384 * 1024);
}

type Row = Record<string, unknown>;
function object(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
}
function entries(value: unknown) {
  const data = object(value);
  if (data.error || !Array.isArray(data.data)) throw new Error('Deezer catalog is unavailable.');
  return data.data.map(object);
}
function key(value: unknown) {
  return plain(value, 300).normalize('NFKC').trim().toLocaleLowerCase('en').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\.$/,'');
}
function numberId(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function sample(row: Row): SampleTrack | undefined {
  if (!numberId(row.id) || row.readable === false || typeof row.preview !== 'string' || !row.preview.startsWith('https://')) return;
  const title = plain(row.title, 300), artist = plain(object(row.artist).name, 300);
  if (title && artist) return { id:row.id, title, artist };
}
const albumKey = (value: unknown) => key(value).replace(/\s*[-–—]\s*(single|ep)$/, '').replace(/\.$/,'');
const base = 'https://api.deezer.com';
export async function deezerEditions(fetcher: DirectoryFetch, pick: PreviewSelection, signal?: AbortSignal): Promise<PreviewEdition[]> {
  const term = previewSearchTerm(pick);
  if (!term) return [];
  const url = new URL(pick.kind === 'album' ? '/search/album' : '/search', base);
  url.searchParams.set('q', term); url.searchParams.set('limit','40');
  const results = new Map<number, PreviewEdition>();
  for (const row of entries(await readDeezerDirectory(fetcher,url,signal))) {
    const isAlbum = pick.kind === 'album';
    const titleKey = isAlbum ? albumKey : key;
    if (!numberId(row.id) || key(object(row.artist).name) !== key(pick.artist) || titleKey(row.title) !== titleKey(pick.title)) continue;
    const album = plain(isAlbum ? row.title : object(row.album).title,300);
    if (!isAlbum && pick.albumTitle && albumKey(album) !== albumKey(pick.albumTitle)) continue;
    const song = isAlbum ? undefined : sample(row);
    if (!isAlbum && !song) continue;
    results.set(row.id, { id:row.id, kind:pick.kind, album, song,
      trackCount:numberId(row.nb_tracks) ? row.nb_tracks : undefined,
      rating:row.explicit_lyrics === true ? 'Explicit' : undefined });
  }
  return [...results.values()];
}
export async function deezerSamples(fetcher: DirectoryFetch, edition: PreviewEdition, signal?: AbortSignal): Promise<PreviewListing> {
  if (!numberId(edition.id)) throw new Error('Invalid catalog ID.');
  const tracks = edition.kind === 'track' ? (edition.song ? [edition.song] : []) :
    entries(await readDeezerDirectory(fetcher,new URL('/album/'+edition.id+'/tracks?limit=100',base),signal))
      .map(sample).filter((item): item is SampleTrack => !!item);
  return { album:edition.album,tracks,trackCount:edition.trackCount };
}
