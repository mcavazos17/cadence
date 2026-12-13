import type { IntelligenceApi, QuerySuggestions } from '../session/intelligence';
import { canSuggest } from '../session/intelligence';
import { boundedEditDistance } from './spelling';

export interface SearchHelp {
  api: IntelligenceApi;
  choose(term: string): void;
}

export const fold = (value: string) => value.normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function eligibleQuery(query: string) {
  return canSuggest(query) && fold(query).replace(/ /g, '').length >= 4 && /\p{L}/u.test(query)
    && !/(?:www\.|[a-z0-9-]+\.(?:com|org|net|be|io|music)\b|[\\/]|[a-z]+:|\d{8,})/i.test(query);
}

// v74 can append private catalog hints to model suggestions. Only expand a
// tightly bounded spelling of the typed words. Never add a credit or version.
export function spellingOnly(query: string, suggestion: string) {
  const before = fold(query).split(' '), after = fold(suggestion).split(' ');
  if (!eligibleQuery(suggestion) || before.length !== after.length || before.length > 12) return false;
  let edits = 0;
  for (const [i, word] of before.entries()) {
    const other = after[i]!;
    if (word === other) continue;
    const length = Math.min(word.length, other.length);
    if (length < 3 || /\d/.test(word + other)) return false;
    const limit = length >= 6 ? 2 : 1;
    const distance = boundedEditDistance(word, other, limit);
    if (distance > limit) return false;
    edits += distance;
  }
  return edits > 0 && edits <= 3;
}

const recent = new WeakMap<IntelligenceApi, Map<string, { value: QuerySuggestions; until: number }>>();
export function scheduleHelp(api: IntelligenceApi, term: string, delay: number, show: (value: QuerySuggestions) => void) {
  if (!eligibleQuery(term)) return () => {};
  const controller = new AbortController();
  const cache = recent.get(api) ?? new Map<string, { value: QuerySuggestions; until: number }>();
  recent.set(api, cache);
  const key = term.trim().toLowerCase();
  const timer = setTimeout(async () => {
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) { show(hit.value); return; }
    try {
      const response = await api.search(term, controller.signal);
      if (controller.signal.aborted) return;
      const seen = new Set([fold(term)]);
      const queries = response.queries.filter(q => {
        const normalized = fold(q);
        if (!normalized || seen.has(normalized) || !canSuggest(q)) return false;
        seen.add(normalized);
        return true;
      }).slice(0, 3);
      const value = { model: response.model, queries };
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(key, { value, until: Date.now() + (response.model === 'local' ? 30000 : 300000) });
      show(value);
    } catch {
      if (!controller.signal.aborted) show({ model: 'local', queries: [] });
    }
  }, delay);
  return () => { clearTimeout(timer); controller.abort(); };
}
