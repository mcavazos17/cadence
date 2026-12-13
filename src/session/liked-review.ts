import type { IntelligenceApi } from './intelligence';
import { youtubeVideoId, youtubeWatchUrl } from '../music-requests/youtube';
import { uuid } from './collection-wire';
import { historyTimestamp } from './discovery-wire';

export const RECORDING_REVIEW_CAPABILITY = 'spotify-recording-reviews';
export const RECORDING_REVIEW_PATH = '/discovery/recording-reviews';
const statuses = ['pending', 'importing', 'imported', 'declined', 'failed'] as const;
export type RecordingReviewStatus = typeof statuses[number];
export type RecordingReviewFilter = RecordingReviewStatus | 'all';
export interface HistoryReviewOrder { sort: 'rank' | 'plays'; filter: 'all' | 'rediscovery' }
export interface RecordingReviewCandidate {
  videoId: string; title?: string; channel?: string; durationSeconds?: number; source?: string; caveat?: string;
}
export interface RecordingReview {
  id: string; rank: number; title: string; artist: string; album?: string; durationMs?: number; dateLabel?: string;
  historyPlays?: number; historyMinutes?: number; lastPlayedAt?:string; candidate: RecordingReviewCandidate | null; status: RecordingReviewStatus;
  revision: number; trackId?: string; assetId?: string; errorCode?: string;
}
export type RecordingReviewCounts = Record<RecordingReviewStatus, number>;
export interface RecordingReviewPage {
  items: RecordingReview[]; nextAfter: number | null; counts: RecordingReviewCounts; canApprove: boolean;
}
export interface RecordingReviewApi {
  intelligence?: IntelligenceApi;
  list(status?: RecordingReviewFilter, after?: number, take?: number, order?:HistoryReviewOrder): Promise<RecordingReviewPage>;
  get(id: string): Promise<RecordingReview>;
  search(id: string, query?: string): Promise<RecordingReviewCandidate[]>;
  replace(id: string, revision: number, url: string): Promise<RecordingReview>;
  decline(id: string, revision: number): Promise<RecordingReview>;
  approve(id: string, revision: number): Promise<RecordingReview>;
}
function check(value: unknown): asserts value { if (!value) throw new Error('Invalid recording review data.'); }
function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value)); return value as Record<string, unknown>;
}
function number(value: unknown, integer = true) {
  check(typeof value === 'number' && Number.isFinite(value) && value >= 0 && (!integer || Number.isSafeInteger(value))); return value;
}
function text(value: unknown) { check(typeof value === 'string' && value.trim().length && value.length <= 4096); return value; }
function optionalText(value: unknown) { return value == null || value === '' ? undefined : text(value); }
function optionalNumber(value: unknown, integer = true) { return value == null ? undefined : number(value, integer); }
function optionalId(value: unknown) { if (value == null) return undefined; check(uuid(value)); return value; }
function rowId(value: unknown): string { check(typeof value === 'string' && /^[a-zA-Z0-9]{22}$/.test(value)); return value; }
function candidate(value: unknown): RecordingReviewCandidate {
  const r = record(value);
  check(typeof r.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(r.videoId));
  return { videoId: r.videoId, title: optionalText(r.title), channel: optionalText(r.channel),
    durationSeconds: optionalNumber(r.durationSeconds, false), source: optionalText(r.source), caveat: optionalText(r.caveat) };
}
function decode(value: unknown): RecordingReview {
  const r = record(value), rank = number(r.rank), status = r.status as RecordingReviewStatus;
  check(rank >= 1 && statuses.includes(status));
  check(r.lastPlayedAt==null || historyTimestamp(r.lastPlayedAt));
  return { id: rowId(r.id), rank, status, title: text(r.title), artist: text(r.artist), album: optionalText(r.album),
    dateLabel: optionalText(r.dateLabel), durationMs: optionalNumber(r.durationMs), historyPlays: optionalNumber(r.historyPlays),
    historyMinutes: optionalNumber(r.historyMinutes, false), lastPlayedAt:r.lastPlayedAt??undefined, candidate: r.candidate == null ? null : candidate(r.candidate),
    revision: number(r.revision), trackId: optionalId(r.trackId), assetId: optionalId(r.assetId), errorCode: optionalText(r.errorCode) };
}

export function recordingReviews(request: (path: string, init?: RequestInit) => Promise<unknown>): RecordingReviewApi {
  const path = (id: string) => RECORDING_REVIEW_PATH + '/' + rowId(id);
  async function item(id: string, target: string, init?: RequestInit) {
    const result = decode(await request(target, init)); check(result.id === id); return result;
  }
  function decide(id: string, action: string, revision: number, url?: string) {
    return item(id, path(id) + '/' + action, { method: 'POST', body: JSON.stringify({ revision: number(revision), url }) });
  }
  return {
    async list(status = 'pending', after, take = 50, order) {
      check(status === 'all' || statuses.includes(status)); check(number(take) >= 1 && take <= 100);
      const query = new URLSearchParams({ status, take: String(take) });
      if (order) {
        check((order.sort==='rank'||order.sort==='plays') && (order.filter==='all'||order.filter==='rediscovery'));
        query.set('sort',order.sort);query.set('filter',order.filter);
      }
      if (after !== undefined) query.set('after', String(number(after)));
      const page = record(await request(RECORDING_REVIEW_PATH + '?' + query));
      check(Array.isArray(page.items) && page.items.length <= take && typeof page.canApprove === 'boolean');
      const items = page.items.map(decode), rawCounts = record(page.counts);
      const counts = Object.fromEntries(statuses.map(s => [s, number(rawCounts[s])])) as RecordingReviewCounts;
      let rank = after ?? 0;
      const ids = new Set<string>(), ranks = new Set<number>();
      let priorPlays=Infinity;
      for (const row of items) {
        const plays=row.historyPlays??0;
        check(!ids.has(row.id) && !ranks.has(row.rank) && row.rank!==after && (status === 'all' || status === row.status));
        // The server uses exact listening milliseconds before saved rank for ties.
        // Visible minutes are rounded and cannot reconstruct that ordering.
        check(order?.sort==='plays' ? plays<=priorPlays : row.rank>rank);
        ids.add(row.id);ranks.add(row.rank);rank=row.rank;priorPlays=plays;
      }
      const nextAfter = page.nextAfter == null ? null : number(page.nextAfter);
      check(nextAfter === null || (items.length > 0 && nextAfter === rank));
      return { items, counts, canApprove: page.canApprove, nextAfter };
    },
    get(id) { return item(id, path(id)); },
    async search(id, term) {
      const q = term?.trim(); check(!q || q.length <= 200);
      const raw = record(await request(path(id) + '/candidates' + (q ? '?' + new URLSearchParams({ q }) : '')));
      check(Array.isArray(raw.items) && raw.items.length <= 100);
      const hits = raw.items.map(candidate);
      return hits.filter((hit, i) => hits.findIndex(other => other.videoId === hit.videoId) === i);
    },
    async replace(id, revision, url) {
      const videoId = youtubeVideoId(url); check(videoId); return decide(id, 'replacement', revision, youtubeWatchUrl(videoId));
    },
    async decline(id, revision) { return decide(id, 'decline', revision); },
    async approve(id, revision) { return decide(id, 'approve', revision); },
  };
}
