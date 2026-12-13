import { uuid } from './collection-wire';

export const INTELLIGENCE_CAPABILITY = 'cadence-intelligence';
export type Model = 'local' | 'gpt-6-luna' | 'gpt-6.2-sol';
export interface Recording {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
}
export interface DuplicateGroup { tracks: Recording[]; reason: string }
export interface DuplicatePage { groups: DuplicateGroup[]; nextAfter: number | null }
export interface Comparison {
  model: Model;
  summary: string;
  signals: string[];
  cautions: string[];
  fields: { name: string; current: string | null; suggested: string; source: string }[];
  duplicates: Recording[];
}
export interface QuerySuggestions { model: Model; queries: string[] }
export interface IntelligenceApi {
  search(query: string, signal?: AbortSignal): Promise<QuerySuggestions>;
  duplicates(after?: number, signal?: AbortSignal): Promise<DuplicatePage>;
  track(id: string, signal?: AbortSignal): Promise<Comparison>;
  review(id: string, revision: number, signal?: AbortSignal): Promise<Comparison>;
}

/** Match the server's limits before offering a query to the model. */
export function canSuggest(query: string): boolean {
  const value = query.trim();
  return value.length >= 2 && value.length <= 160 && !/[\u0000-\u001f\u007f-\u009f@]|:\/\/|spotify:|sk-|bearer /i.test(value);
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid Cadence Intelligence data.');
}
function record(value: unknown) {
  check(typeof value === 'object' && value && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function text(value: unknown, limit = 4096) {
  check(typeof value === 'string' && value.trim() && value.length <= limit);
  return value.trim();
}
function optionalText(value: unknown) {
  return value == null || typeof value === 'string' && !value.trim() ? null : text(value);
}
function number(value: unknown) {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
  return value;
}
function list<T>(value: unknown, max: number, parse: (item: unknown) => T) {
  check(Array.isArray(value) && value.length <= max);
  return value.map(item => parse(item));
}
function model(value: unknown) {
  check(value === 'local' || value === 'gpt-6-luna' || value === 'gpt-6.2-sol');
  return value;
}
function recording(value: unknown): Recording {
  const row = record(value);
  check(uuid(row.id));
  return { id: row.id, title: text(row.title), artist: text(row.artist),
    album: optionalText(row.album), durationMs: row.durationMs == null ? null : number(row.durationMs) };
}
function comparison(value: unknown): Comparison {
  const row = record(value);
  return {
    model: model(row.model), summary: text(row.summary),
    signals: list(row.signals, 32, text), cautions: list(row.cautions, 32, text),
    fields: list(row.fields, 32, item => {
      const field = record(item);
      return { name: text(field.name), current: optionalText(field.current),
        suggested: text(field.suggested), source: text(field.source) };
    }),
    duplicates: list(row.duplicates, 100, recording),
  };
}

/** All calls go through SessionClient's protected, generation-checked transport. */
export function intelligence(request: (path: string, init: RequestInit) => Promise<unknown>): IntelligenceApi {
  const post = (path: string, signal?: AbortSignal, body: object = {}) =>
    request('/intelligence/' + path, { method: 'POST', body: JSON.stringify(body), signal });
  return {
    async search(query, signal) {
      check(canSuggest(query));
      const term = query.trim();
      const result = record(await post('search', signal, { query: term }));
      const options = list(result.queries, 12, item => text(item, 160)).filter(q => q.length >= 2);
      check(options.every(canSuggest));
      return { model: model(result.model), queries: Array.from(new Set(options)).filter(q => q !== term) };
    },
    async duplicates(after = 0, signal) {
      const result = record(await request('/intelligence/duplicates?take=40&after=' + number(after), { signal }));
      const groups = list(result.groups, 40, item => {
        const group = record(item), tracks = list(group.tracks, 100, recording);
        check(tracks.length >= 2 && new Set(tracks.map(t => t.id.toLowerCase())).size === tracks.length);
        return { tracks, reason: text(group.reason) };
      });
      const nextAfter = result.nextAfter == null ? null : number(result.nextAfter);
      check(nextAfter === null || (nextAfter > after && groups.length > 0));
      return { groups, nextAfter };
    },
    async track(id, signal) {
      check(uuid(id));
      return comparison(await post('tracks/' + id, signal));
    },
    async review(id, revision, signal) {
      check(/^[a-zA-Z0-9]{22}$/.test(id));
      return comparison(await post('reviews/' + id, signal, { revision: number(revision) }));
    },
  };
}
