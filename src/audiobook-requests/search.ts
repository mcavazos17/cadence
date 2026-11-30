import { relevance, type SuggestSpelling } from '../discovery/spelling';
import type { AudiobookRequestsClient, BookSearch } from './client';

export interface EditionResults extends BookSearch { matchedTerm?: string }

function waitForSearch(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
    if (signal.aborted) finish();
  });
}

export async function searchBookEditions(api: Pick<AudiobookRequestsClient, 'search'>, term: string, signal: AbortSignal,
  suggest: SuggestSpelling, wait = waitForSearch): Promise<EditionResults> {
  const started = Date.now();
  const direct = await api.search(term);
  const ranked = direct.items.map(item => ({ item, score: relevance(term, item.title, item.author) }));
  if (ranked.some(row => row.score > 0)) {
    return { ...direct, items: ranked.sort((a, b) => b.score - a.score).map(row => row.item) };
  }
  if (signal.aborted) return direct;
  const matchedTerm = await suggest(term, signal);
  if (!matchedTerm || signal.aborted) return direct;
  // Cadence accepts one provider search every two seconds. Only the actual edition
  // results from that server carry a candidate ID the app can request.
  await wait(Math.max(0, 2100 - (Date.now() - started)), signal);
  if (signal.aborted) return direct;
  const corrected = await api.search(matchedTerm);
  if (!corrected.items.some(item => relevance(matchedTerm, item.title, item.author))) return direct;
  return { ...corrected, matchedTerm };
}
