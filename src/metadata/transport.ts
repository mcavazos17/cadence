import { directoryCoverUrl } from '../discovery/public-podcasts';
import { archiveUrl, publicUrl } from './provider';
export type PublicFetch = (url: string, init: RequestInit) => Promise<Response>;
const jsonHosts = ['musicbrainz.org', 'www.wikidata.org', 'en.wikipedia.org', 'commons.wikimedia.org', 'openlibrary.org', 'itunes.apple.com'];
class MetadataHttpError extends Error {
  constructor(readonly status: number, readonly retryAfterMs: number) { super('The metadata service is unavailable. Try again later.'); }
}
const userAgent = 'Cadence/0.1.0 (+https://github.com/mcavazos17/cadence)';
/** One bounded request; redirects are errors, never an opportunity to send credentials elsewhere. */
export async function publicBytes(fetcher: PublicFetch, raw: string, image = false, signal?:AbortSignal): Promise<Uint8Array> {
  const thumbnail = image ? directoryCoverUrl(raw) : undefined;
  const url = thumbnail ?? publicUrl(raw, image ? ['upload.wikimedia.org', 'thumb.wikimedia.org'] : jsonHosts) ?? (raw.startsWith('https://') ? archiveUrl(raw) : undefined);
  if (!url) throw new Error('The metadata source address is unavailable.');
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 12000);
  const abort=()=>controller.abort(); signal?.addEventListener('abort',abort);
  if(signal?.aborted) abort();
  try {
    let current = url, response: Response | undefined;
    for (let hop = 0; hop <= 3; hop++) {
      const archive = !!archiveUrl(current);
      response = await fetcher(current, { method: 'GET', credentials: 'omit', redirect: archive ? 'manual' : 'error', signal: controller.signal,
        headers: { Accept: image ? 'image/jpeg, image/png' : 'application/json', 'User-Agent': userAgent } });
      if (archive && [301,302,303,307,308].includes(response.status)) {
        const next = response.headers.get('Location'); await response.body?.cancel();
        const destination = next && archiveUrl(new URL(next, current).href);
        if (!destination || hop === 3) throw new Error('The cover source redirected to an unsupported address.');
        current = destination; continue;
      }
      break;
    }
    if (!response) throw new Error('Metadata was empty.');
    if (!response.ok) {
      const header = response.headers.get('Retry-After');
      const retryMs = header && /^\d+$/.test(header) ? Number(header) * 1000 : header ? Date.parse(header) - Date.now() : 0;
      throw new MetadataHttpError(response.status, Number.isFinite(retryMs) ? Math.max(0, retryMs) : 0);
    }
    if (response.redirected || response.url && new URL(response.url).origin !== new URL(current).origin) throw new Error('Metadata is unavailable. Try again later.');
    const limit = thumbnail ? 160 * 1024 : image ? 2 * 1024 * 1024 : 384 * 1024;
    const reader = response.body?.getReader(); if (!reader) throw new Error('Metadata was empty.');
    let size = 0; const chunks: Uint8Array[] = [];
    try { for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > limit) { await reader.cancel(); throw new Error('Metadata exceeded its size limit.'); } chunks.push(part.value); } }
    finally { reader.releaseLock(); }
    const result = new Uint8Array(size); let offset = 0; for (const part of chunks) { result.set(part, offset); offset += part.length; } return result;
  } finally { signal?.removeEventListener('abort',abort); clearTimeout(timer); controller.abort(); }
}

export function createMetadataTransport(fetcher: PublicFetch, now = Date.now, delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))) {
  let musicBrainzTail: Promise<unknown> = Promise.resolve(), next = 0, busyUntil = 0;
  const cache = new Map<string, { value: unknown; until: number }>();
  const pending = new Map<string, Promise<unknown>>();
  // Independent cancellation must never abort a shared profile lookup for the same URL.
  const cancellable = new Set<Promise<unknown>>();
  return (url: string, signal?:AbortSignal): Promise<unknown> => {
    if (signal?.aborted) return Promise.reject(new Error('Search cancelled.'));
    const hit = cache.get(url); if (hit && hit.until > now()) return Promise.resolve(hit.value);
    const prior = pending.get(url); if (prior && !signal) return prior;
    if (pending.size + cancellable.size >= 16) return Promise.reject(new Error('Metadata is busy. Try again shortly.'));
    const isMusicBrainz = url.startsWith('https://musicbrainz.org/');
    const run = async (retry = true): Promise<unknown> => {
      if (signal?.aborted) throw new Error('Search cancelled.');
      if (isMusicBrainz) {
        if (busyUntil > now()) throw new Error('MusicBrainz is busy. Try again shortly.');
        await delay(Math.max(0, next - now()));
        if (signal?.aborted) throw new Error('Search cancelled.');
        next = now() + 1100;
      }
      try {
        const bytes = await publicBytes(fetcher, url,false,signal); const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
        cache.set(url, { value, until: now() + 7 * 86400000 });
        while (cache.size > 128) cache.delete(cache.keys().next().value!);
        return value;
      } catch (error) {
        // One short service-directed retry, still serialized with all other MusicBrainz requests.
        if (retry && isMusicBrainz && error instanceof MetadataHttpError && error.status === 503 &&
            error.retryAfterMs > 0 && error.retryAfterMs <= 2500) {
          next = Math.max(next, now() + error.retryAfterMs);
          return run(false);
        }
        if (isMusicBrainz && error instanceof MetadataHttpError && [429, 503].includes(error.status))
          busyUntil = now() + Math.max(30000, error.retryAfterMs);
        throw error;
      }
    };
    const promise = isMusicBrainz ? musicBrainzTail.then(() => run()) : run();
    if (isMusicBrainz) musicBrainzTail = promise.catch(() => undefined);
    if (signal) {
      cancellable.add(promise);
      void promise.finally(() => cancellable.delete(promise)).catch(() => undefined);
      return promise;
    }
    pending.set(url, promise);
    void promise.finally(() => { if (pending.get(url) === promise) pending.delete(url); }).catch(() => undefined);
    return promise;
  };
}
