import type { Enrichment } from './shared-profiles';
import { plain, publicUrl, type JsonFetch } from './provider';

export interface ListeningNotes extends Enrichment {
  source: string;
  url: string;
  facts: string[];
  description?: string;
  descriptionSource?: { source: string; url: string };
}
const row = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
const key = (value: unknown) => plain(value, 300).normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const term = (s: string) => s.trim().length >= 1 && s.length <= 250 && !/[\u0000-\u001f]|:\/\//.test(s);
const cleanYear = (v: unknown) => /^(\d{4})(?:-|$)/.exec(String(v ?? ''))?.[1];
const workTitle = (s: unknown) => key(s).replace(/\s*\((?:unabridged|abridged)\)$/, '');
const api = (endpoint: string, params: Record<string, string>) =>
  endpoint + '?' + Object.entries(params).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

export async function trackNotes(get: JsonFetch, title: string, artist: string, album: string, duration?: number): Promise<ListeningNotes | undefined> {
  if (![title, artist, album].every(term)) return;
  const response = row(await get(api('https://itunes.apple.com/search', { term: title + ' ' + artist, media: 'music', entity: 'song', country: 'US', limit: '40' })));
  if (!Array.isArray(response.results)) return;
  const matches = response.results.map(row).filter(r => r.kind === 'song' && r.wrapperType === 'track' && key(r.trackName) === key(title)
    && key(r.artistName) === key(artist) && key(r.collectionName) === key(album)
    && (!duration || typeof r.trackTimeMillis !== 'number' || Math.abs(duration - r.trackTimeMillis / 1000) <= 3));
  if (matches.length !== 1) return;
  const found = matches[0]!;
  const url = publicUrl(found.trackViewUrl, ['music.apple.com', 'itunes.apple.com']);
  if (!url || !Number.isSafeInteger(found.trackId) || Number(found.trackId) <= 0) return;
  const year = cleanYear(found.releaseDate);
  const track = Number.isSafeInteger(found.trackNumber) && Number(found.trackNumber) > 0 ? 'Track ' + found.trackNumber : '';
  const disc = Number(found.discCount) > 1 && Number.isSafeInteger(found.discNumber) && Number(found.discNumber) > 0 ? 'Disc ' + found.discNumber : '';
  const facts = [plain(found.primaryGenreName, 80), year, disc, track, found.trackExplicitness === 'explicit' ? 'Explicit' : ''].filter((v): v is string => !!v);
  return facts.length ? { source: 'Apple Music', url, facts } : undefined;
}

async function openLibrary(get: JsonFetch, title: string, author: string, wantDescription: boolean): Promise<ListeningNotes | undefined> {
  const response = row(await get(api('https://openlibrary.org/search.json', {
    title, author, fields: 'key,title,author_name,first_publish_year', limit: '12',
  })));
  if (!Array.isArray(response.docs) || Number(response.numFound ?? response.num_found) > response.docs.length) return;
  const matches = response.docs.map(row).filter(r => workTitle(r.title) === workTitle(title)
    && Array.isArray(r.author_name) && r.author_name.some(name => key(name) === key(author)));
  if (matches.length !== 1) return;
  const found = matches[0]!;
  const id = /^(?:\/works\/)?(OL[1-9]\d*W)$/.exec(String(found.key))?.[1];
  if (!id) return;
  const url = 'https://openlibrary.org/works/' + id;
  const year = cleanYear(found.first_publish_year);
  const notes: ListeningNotes = { source: 'Open Library', url, facts: year ? ['First published ' + year] : [] };
  try {
    const work = row(await get(url + '.json'));
    if (work.key === '/works/' + id && workTitle(work.title) === workTitle(title)) {
      const subjects = Array.isArray(work.subjects) ? work.subjects.map(s => plain(s, 80)).filter(Boolean) : [];
      notes.facts.push(...[...new Set(subjects)].slice(0, 3));
      if (wantDescription) notes.description = plain(typeof work.description === 'string' ? work.description : row(work.description).value, 1400);
    }
  } catch { /* The search result can still supply the work's first publication year. */ }
  return notes.facts.length || notes.description ? notes : undefined;
}

export async function bookNotes(get: JsonFetch, title: string, author: string, wantDescription: boolean): Promise<ListeningNotes | undefined> {
  if (![title, author].every(term)) return;
  const work = await openLibrary(get, title, author, wantDescription).catch(() => undefined);
  if (work && (!wantDescription || work.description)) return work;
  try {
    const response = row(await get(api('https://itunes.apple.com/search', { term: title + ' ' + author, media: 'audiobook', entity: 'audiobook', country: 'US', limit: '15' })));
    const matches = Array.isArray(response.results) ? response.results.map(row).filter(r => r.wrapperType === 'audiobook'
      && workTitle(r.collectionName) === workTitle(title) && key(r.artistName) === key(author)) : [];
    if (matches.length === 1) {
      const book = matches[0]!;
      const url = publicUrl(book.collectionViewUrl, ['books.apple.com', 'itunes.apple.com']);
      const facts = [plain(book.primaryGenreName, 80)].filter(Boolean);
      const description = wantDescription ? plain(book.description, 1400) : undefined;
      if (url && description && work) return { ...work, description, descriptionSource: { source: 'Apple Books', url } };
      if (url && (description || (!work && facts.length))) return { source: 'Apple Books', url, facts, description };
    }
  } catch { /* Preserve any independently matched bibliographic facts. */ }
  return work;
}
