import { readAppleDirectory, type DirectoryFetch } from './apple-directory';
import { validReviewTracks } from '../music-requests/types';

export interface AlbumEdition {
  id: number; title: string; artist: string; trackCount: number; date?: string; rating?: string;
}
type Row = Record<string, unknown>;
const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").trim().replace(/\s+/g, ' ');
const albumKey = (s: string) => fold(s).replace(/\s+[-–—]\s*(ep|single)$/, '');
const editionSuffix = /\s*(?:\(|\[|\s[-–—]\s)(?:deluxe|expanded|anniversary|remaster(?:ed)?|special|bonus|standard|collector.s)(?:[\s-][^([\]]*)?[)\]]?$/;
const id = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 300 && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
function results(value: unknown): Row[] {
  if (!value || typeof value !== 'object' || !('results' in value) || !Array.isArray(value.results)) throw Error('Catalog response unavailable.');
  return value.results.filter((row): row is Row => !!row && typeof row === 'object' && !Array.isArray(row));
}
function release(row: Row): AlbumEdition | undefined {
  if (row.wrapperType !== 'collection' || row.collectionType !== 'Album' || !id(row.collectionId) || !id(row.trackCount)
    || !text(row.artistName) || !text(row.collectionName)) return;
  const date = typeof row.releaseDate === 'string' ? /^\d{4}-\d{2}-\d{2}/.exec(row.releaseDate)?.[0] : undefined;
  const rating = row.collectionExplicitness === 'explicit' ? 'Explicit' : row.collectionExplicitness === 'cleaned' ? 'Clean' : undefined;
  return {id: row.collectionId, title: row.collectionName.trim(), artist: row.artistName.trim(), trackCount: row.trackCount, date, rating};
}
export async function findAlbumEditions(fetcher: DirectoryFetch, artist: string, album: string, signal?: AbortSignal): Promise<AlbumEdition[]> {
  if (!text(artist) || !text(album) || [artist, album].some(v => v.includes('://'))) return [];
  const url = new URL('https://itunes.apple.com/search');
  const term = fold(artist) === albumKey(album) ? artist : artist + ' ' + album;
  url.search = new URLSearchParams({term, country: 'US', media: 'music', entity: 'album', limit: '100'}).toString();
  const found = new Map<number, AlbumEdition>(), wanted = albumKey(album);
  for (const row of results(await readAppleDirectory(fetcher, url, signal, 1024 * 1024))) {
    const item = release(row);
    if (!item || fold(item.artist) !== fold(artist)) continue;
    const title = albumKey(item.title);
    if (title === wanted || title.replace(editionSuffix, '').trim() === wanted) found.set(item.id, item);
  }
  return [...found.values()].sort((a, b) => Number(albumKey(b.title) === wanted) - Number(albumKey(a.title) === wanted) || a.title.localeCompare(b.title) || a.id - b.id);
}

export async function editionTracks(fetcher: DirectoryFetch, selected: AlbumEdition, signal?: AbortSignal): Promise<string[]> {
  const incomplete = () => Error('The complete ordered track list is unavailable for this edition.');
  if (!id(selected.id) || selected.trackCount > 200) throw incomplete();
  const url = new URL('https://itunes.apple.com/lookup');
  url.search = new URLSearchParams({id: String(selected.id), country: 'US', entity: 'song', limit: '200'}).toString();
  const rows = results(await readAppleDirectory(fetcher, url, signal, 1024 * 1024));
  const album = rows.map(release).find(item => item?.id === selected.id);
  if (!album || fold(album.artist) !== fold(selected.artist) || fold(album.title) !== fold(selected.title) || album.trackCount !== selected.trackCount) throw incomplete();
  const songs = rows.filter(row => row.collectionId === album.id && row.wrapperType === 'track' && row.kind === 'song').map(row => {
    if (!id(row.discNumber) || !id(row.trackNumber) || !text(row.trackName)) throw incomplete();
    return {disc: row.discNumber, number: row.trackNumber, title: row.trackName.trim()};
  }).sort((a, b) => a.disc - b.disc || a.number - b.number);
  const titles = songs.map(song => song.title);
  if (songs.length !== album.trackCount || !validReviewTracks(titles)) throw incomplete();
  for (let i = 0; i < songs.length; i++) {
    const {disc, number} = songs[i]!, previous = songs[i - 1];
    if (!previous) { if (disc !== 1 || number !== 1) throw incomplete(); }
    else if (disc === previous.disc) { if (number !== previous.number + 1) throw incomplete(); }
    else if (disc !== previous.disc + 1 || (number !== 1 && number !== i + 1)) throw incomplete();
  }
  return titles;
}
