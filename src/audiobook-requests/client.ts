import { uuid } from '../session/collection-wire';
import { requestStatuses, type RequestStatus } from '../music-requests/types';

export interface BookRelease {
  candidateId: string;
  title: string;
  author?: string;
  sizeBytes?: number;
  seeders?: number;
  publishedUtc?: string;
}
export interface BookRequest {
  id: string;
  title: string;
  author?: string;
  status: RequestStatus;
  bookId?: string;
  updatedUtc: string;
  detail?: string;
}
export interface BookSearch {
  items: BookRelease[];
  nextOffset?: number;
  expiresUtc: string;
}
export interface BookRequests {
  items: BookRequest[];
  nextCursor?: string;
}
type Transport = (path: string, init?: RequestInit) => Promise<unknown>;

function requireValue(check: unknown): asserts check {
  if (!check) throw new Error('invalid_audiobook_response');
}
function record(raw: unknown) {
  requireValue(raw && typeof raw === 'object' && !Array.isArray(raw));
  return raw as Record<string, unknown>;
}
function date(raw: unknown): string {
  requireValue(typeof raw === 'string' && raw.length <= 64 && Number.isFinite(Date.parse(raw)));
  return raw;
}
function positiveCount(raw: unknown): number {
  requireValue(typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0);
  return raw;
}
function identity(row: Record<string, unknown>) {
  requireValue(
    row.kind === 'audiobook' &&
      row.provider === 'audiobooks' &&
      typeof row.title === 'string' &&
      row.title.trim() &&
      row.title.length <= 1000,
  );
  requireValue(typeof row.artist === 'string' && row.artist.length <= 512);
  return { title: row.title.trim(), ...(row.artist.trim() ? { author: row.artist.trim() } : {}) };
}
function bookRequest(raw: unknown): BookRequest {
  const row = record(raw),
    details = identity(row);
  requireValue(uuid(row.id) && requestStatuses.includes(row.status as RequestStatus));
  let bookId: string | undefined;
  if (row.status === 'available') {
    const playable = record(row.playable);
    requireValue(
      uuid(playable.bookId) &&
        Array.isArray(playable.tracks) &&
        playable.tracks.length > 0 &&
        playable.tracks.length <= 1000,
    );
    for (const item of playable.tracks) {
      const track = record(item);
      requireValue(uuid(track.trackId) && uuid(track.assetId));
    }
    bookId = playable.bookId;
  }
  const detail =
    row.errorCode === 'book_import_requires_review'
      ? 'The downloaded files need review on your server.'
      : row.errorCode === 'request_library_changed'
        ? 'The audiobook destination changed. Check the library folder on your server.'
        : undefined;
  return { ...details, id: row.id, status: row.status as RequestStatus, updatedUtc: date(row.updatedUtc), bookId, detail };
}
const base = '/music-requests';
export class AudiobookRequestsClient {
  constructor(private readonly request: Transport) {}

  async options() {
    const data = record(await this.request(base + '/options?kind=audiobook'));
    requireValue(typeof data.allowed === 'boolean' && Array.isArray(data.providers));
    const configured = data.providers.some((value) => {
      const p = record(value);
      return p.id === 'audiobooks' && Array.isArray(p.kinds) && p.kinds.includes('audiobook');
    });
    const interval = positiveCount(data.pollAfterSeconds);
    requireValue(interval >= 15 && interval <= 3600);
    return { allowed: data.allowed, configured, pollAfterSeconds: interval };
  }
  async search(query: string, offset = 0): Promise<BookSearch> {
    const q = query.trim();
    requireValue(
      q.length >= 2 &&
        q.length <= 160 &&
        !/[\u0000-\u001f\u007f]/.test(q) &&
        Number.isSafeInteger(offset) &&
        offset >= 0 &&
        offset <= 180 &&
        offset % 20 === 0,
    );
    const params = new URLSearchParams({ provider: 'audiobooks', kind: 'audiobook', q, offset: String(offset) });
    const data = record(await this.request(base + '/search?' + params));
    requireValue(Array.isArray(data.items) && data.items.length <= 100);
    const items = data.items.map((value) => {
      const row = record(value),
        details = identity(row);
      requireValue(uuid(row.candidateId));
      return {
        ...details,
        candidateId: row.candidateId,
        ...(row.sizeBytes == null ? {} : { sizeBytes: positiveCount(row.sizeBytes) }),
        ...(row.seeders == null ? {} : { seeders: positiveCount(row.seeders) }),
        ...(row.publishedUtc == null ? {} : { publishedUtc: date(row.publishedUtc) }),
      };
    });
    const nextOffset = data.nextOffset == null ? undefined : positiveCount(data.nextOffset);
    requireValue(nextOffset === undefined || (nextOffset > offset && nextOffset <= 180 && nextOffset % 20 === 0));
    return { items, nextOffset, expiresUtc: date(data.expiresUtc) };
  }
  async list(after?: string): Promise<BookRequests> {
    requireValue(after === undefined || uuid(after));
    const data = record(await this.request(base + '?kind=audiobook&take=50' + (after ? '&after=' + after : '')));
    requireValue(
      Array.isArray(data.items) &&
        data.items.length <= 50 &&
        (data.nextCursor == null || (uuid(data.nextCursor) && data.nextCursor !== after)),
    );
    return { items: data.items.map(bookRequest), nextCursor: data.nextCursor ?? undefined };
  }
  async create(operationId: string, candidateId: string) {
    requireValue(uuid(operationId) && uuid(candidateId));
    return bookRequest(await this.request(base, { method: 'POST', body: JSON.stringify({ operationId, candidateId }) }));
  }
}
