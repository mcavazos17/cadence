import { readPublicDirectory, type DirectoryFetch } from './public-directory';

function words(text: string): string[] {
  return text.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

// Optimal string alignment includes adjacent transpositions such as "Wset".
export function boundedEditDistance(a: string, b: string, limit: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return Infinity;
  let last = Array.from({ length: b.length + 1 }, (_, i) => i), beforeLast = last;
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(last[j]! + 1, current[j - 1]! + 1, last[j - 1]! + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        current[j] = Math.min(current[j]!, beforeLast[j - 2]! + 1);
      }
    }
    if (Math.min(...current) > limit) return Infinity;
    beforeLast = last;
    last = current;
  }
  return last[b.length]!;
}
function near(a: string, b: string): boolean {
  if (a === b) return true;
  const length = Math.max(a.length, b.length);
  const limit = length >= 8 ? 2 : 1;
  return length >= 3 && length <= 64 && boundedEditDistance(a, b, limit) <= limit;
}

export function relevance(term: string, ...fields: (string | undefined)[]): number {
  const query = words(term);
  if (!query.length) return 0;
  const combined = query.join(' ');
  const labels = fields.filter((f): f is string => !!f).map(words);
  if (labels.some(label => label.join(' ') === combined)) return 4;
  const tokens = labels.flat();
  if (query.every(token => tokens.includes(token))) return 3;
  if (labels.some(label => near(combined.replace(/ /g, ''), label.join('')))) return 2;
  return query.every(token => tokens.some(found => near(token, found))) ? 1 : 0;
}

export type SuggestSpelling = (term: string, signal?: AbortSignal) => Promise<string | undefined>;

export function similarSpelling(term: string, item: unknown): item is string {
  if (typeof item !== 'string' || !item.trim() || item.length > 120 || !/^[\p{L}\p{M}\p{N} '&’.,()-]+$/u.test(item)) return false;
  const original = words(term), candidate = words(item);
  return candidate.join(' ') !== original.join(' ') && (near(candidate.join(''), original.join('')) ||
    candidate.length === original.length && original.every((word, i) => near(word, candidate[i]!)));
}

export function createSpellingLookup(fetcher: DirectoryFetch, now = Date.now): SuggestSpelling {
  const cache = new Map<string, { value?: string; until: number }>();
  return async (term, signal) => {
    const key = term.trim().toLowerCase();
    // Only send ordinary search words. URLs, codes and pasted feed credentials stay out of public lookup.
    if (key.length < 3 || key.length > 120 || !/^[\p{L}\p{M}\p{N} '&’.,()-]+$/u.test(key) || !/\p{L}/u.test(key) || signal?.aborted) return;
    const cached = cache.get(key);
    if (cached && cached.until > now()) return cached.value;
    const url = new URL('https://en.wikipedia.org/w/api.php');
    for (const [name, value] of Object.entries({ action:'query', list:'search', srsearch:term.trim(), format:'json',
      srinfo:'suggestion|rewrittenquery', srenablerewrites:'1', srlimit:'3', srprop:'' })) url.searchParams.set(name, value);
    try {
      const raw = await readPublicDirectory((address, init) => fetcher(address, { ...init,
        headers: {...init.headers, 'User-Agent':'Cadence/0.1.0 (+https://github.com/mcavazos17/cadence)'} }), url, signal, 32768) as {
        query?: { searchinfo?: { suggestion?: unknown; rewrittenquery?: unknown }; search?: {title?: unknown}[] }
      };
      const info = raw?.query?.searchinfo;
      const titles = Array.isArray(raw?.query?.search) ? raw.query.search.slice(0, 3).map(row => row?.title) : [];
      const value = [info?.suggestion, info?.rewrittenquery, ...titles].find((item): item is string => similarSpelling(key, item))?.trim();
      if (!signal?.aborted) {
        cache.set(key, { value, until: now() + 300000 });
        if (cache.size > 60) cache.delete(cache.keys().next().value!);
      }
      return value;
    } catch {
      // Optional spelling evidence must never prevent a literal search from completing.
      return;
    }
  };
}
