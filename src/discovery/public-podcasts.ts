import { readAppleDirectory, type DirectoryFetch } from './apple-directory';

export interface PublicPodcast {
  title: string;
  publisher: string;
  feedUrl: string;
  appleUrl?: string;
  artwork?: { id: number; url: string };
}

const maxResults = 25;

function httpsUrl(raw: unknown): URL | undefined {
  if (typeof raw !== 'string' || raw.length > 2048 || /[\u0000-\u0020\u007f]/.test(raw)) return;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash) return url;
  } catch { /* Some directory records have obsolete or malformed feed addresses. */ }
}

function label(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 400) : '';
}

/** Directory thumbnails are always fetched without Cadence credentials. */
export function directoryCoverUrl(raw: unknown): string | undefined {
  const url = httpsUrl(raw);
  if (url && /^is[0-9]+(?:-ssl)?\.mzstatic\.com$/.test(url.hostname) && url.pathname.startsWith('/image/thumb/') &&
      !url.search && /\.(jpg|jpeg|png)$/i.test(url.pathname)) return url.href;
}

function parseResults(payload: unknown): PublicPodcast[] {
  if (!payload || typeof payload !== 'object' || !('results' in payload) || !Array.isArray(payload.results)) {
    throw new Error('The podcast directory returned an unreadable response.');
  }
  const seen = new Set<string>();
  const results: PublicPodcast[] = [];
  for (const item of payload.results.slice(0, maxResults)) {
    if (!item || item.kind !== 'podcast') continue;
    const title = label(item.collectionName) || label(item.trackName);
    const feed = httpsUrl(item.feedUrl);
    if (!title || !feed || seen.has(feed.href)) continue;
    seen.add(feed.href);
    const page = httpsUrl(item.collectionViewUrl ?? item.trackViewUrl);
    const url = directoryCoverUrl(item.artworkUrl100);
    const artwork = url && Number.isSafeInteger(item.collectionId) && item.collectionId > 0 ? { url, id: Number(item.collectionId) } : undefined;
    results.push({ ...(artwork ? { artwork } : {}), title, publisher: label(item.artistName), feedUrl: feed.href,
      appleUrl: page?.origin === 'https://podcasts.apple.com' ? page.href : undefined });
  }
  return results;
}

/** Called on an explicit directory search. No account, device grant or private feed address is required. */
export async function searchDirectory(fetchDirectory: DirectoryFetch, input: string, signal?: AbortSignal): Promise<PublicPodcast[]> {
  const term = input.trim();
  if (term.length < 2 || term.length > 160) throw new Error('Enter a podcast name between 2 and 160 characters.');
  // A pasted personal feed link can contain a subscriber token. Its destination is Add RSS feed.
  if (/[a-z][a-z0-9+.-]*:\/\//i.test(term)) throw new Error('Use Add RSS feed for a feed address.');
  const url = new URL('https://itunes.apple.com/search');
  for (const [key, value] of Object.entries({ term, media: 'podcast', entity: 'podcast', country: 'US', limit: String(maxResults) })) {
    url.searchParams.set(key, value);
  }
  return parseResults(await readAppleDirectory(fetchDirectory, url, signal));
}
