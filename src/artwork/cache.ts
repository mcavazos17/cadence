import { Directory, File, Paths } from 'expo-file-system';
import { session } from '../session/native';
import { firstArtworkRetryMs } from './retry';
import { readArtworkCredit } from './credit';

type Kind = 'tracks' | 'albums' | 'artists' | 'books' | 'podcast-feeds' | 'podcast-episodes';
type Size = 128 | 320 | 640;
interface Entry { file: File; size: number; used: number }
interface CacheScope { scope: string; directory: Directory; indexed: boolean; indexing?: Promise<void> }
const maxBytes = 16 * 1024 * 1024;
const maxFiles = 256;
const maxAge = 24 * 60 * 60 * 1000;
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const root = () => new Directory(Paths.cache, 'cadence-covers');
let active: CacheScope | undefined;
let bytes = 0;
const entries = new Map<string, Entry>();
const absent = new Map<string, number>();
const pending = new Map<string, Promise<string | undefined>>();
const trackAlbums = new Map<string, string>();
const albumListeners = new Set<() => void>();
export function subscribeTrackAlbums(listener: () => void) {
  albumListeners.add(listener);
  return () => { albumListeners.delete(listener); };
}
export function knownTrackAlbum(scope: string | undefined, trackId: string | undefined) {
  return scope && trackId ? trackAlbums.get(scope + '/' + trackId.toLowerCase()) : undefined;
}
/** Only a matching, current-session catalog response can supply an album for a restored queue item. */
export function rememberTrackAlbum(scope: string, trackId: string, response: unknown) {
  const track = response as { id?: string; albumId?: string; available?: boolean } | null;
  if (scope !== artworkScope() || !track?.available || typeof track.id !== 'string' || !uuid.test(trackId) ||
      track.id.toLowerCase() !== trackId.toLowerCase() || typeof track.albumId !== 'string' || !uuid.test(track.albumId)) return;
  const key = scope + '/' + trackId.toLowerCase();
  if (trackAlbums.get(key) === track.albumId) return;
  if (trackAlbums.size >= 256) trackAlbums.delete(trackAlbums.keys().next().value!);
  trackAlbums.set(key, track.albumId);
  for (const listener of albumListeners) listener();
}
let activeFetches = 0;
const waiters: Array<() => void> = [];

export function artworkScope(): string | undefined {
  const scope = session.listeningIdentity;
  return scope && JSON.stringify([scope.origin, scope.serverId, scope.libraryId, scope.principalId, scope.deviceSessionId]);
}

function erase(key: string, entry: Entry) {
  const credit = new File(entry.file.uri + '.json');
  if (credit.exists) credit.delete();
  if (entry.file.exists) entry.file.delete();
  entries.delete(key);
  bytes -= entry.size;
}

function trim() {
  if (bytes <= maxBytes && entries.size <= maxFiles) return;
  for (const [key, entry] of [...entries].sort((a, b) => a[1].used - b[1].used)) {
    erase(key, entry);
    if (bytes <= maxBytes && entries.size <= maxFiles) break;
  }
}

export function clearArtwork() {
  active = undefined;
  bytes = 0;
  entries.clear();
  absent.clear();
  pending.clear();
  trackAlbums.clear();
  const storage = root();
  if (storage.exists) storage.delete();
}

function newDirectory(scope: string) {
  const storage = root();
  const folder = 'covers-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  const directory = new Directory(storage, folder);
  directory.create({ intermediates: true, idempotent: true });
  new File(storage, 'scope.json').writeSync(JSON.stringify({ scope, folder }));
  return directory;
}

// Android may remove cache files, or the whole directory, while the JS process stays alive.
function writableDirectory(lease: CacheScope) {
  if (!lease.directory.exists) {
    lease.directory = newDirectory(lease.scope);
    lease.indexed = true;
    entries.clear();
    absent.clear();
    bytes = 0;
  }
  return lease.directory;
}

function open(scope: string) {
  if (active?.scope === scope) { writableDirectory(active); return active; }
  const storage = root();
  const manifest = new File(storage, 'scope.json');
  let folder = '';
  if (manifest.exists) {
    try {
      const saved = JSON.parse(manifest.textSync());
      if (saved.scope === scope && /^covers-[a-z0-9-]{5,48}$/.test(saved.folder)) folder = saved.folder;
    } catch { /* The cache can be rebuilt after an interrupted write. */ }
  }
  if (!folder) {
    clearArtwork();
    return active = { scope, directory: newDirectory(scope), indexed: true };
  }
  const directory = new Directory(storage, folder);
  directory.create({ intermediates: true, idempotent: true });
  entries.clear();
  absent.clear();
  bytes = 0;
  return active = { scope, directory, indexed: false };
}

async function indexDirectory(lease: CacheScope) {
  const directory = lease.directory;
  const cutoff = Date.now() - maxAge;
  let sliceStart = Date.now();
  for (const file of directory.list()) {
    if (Date.now() - sliceStart >= 2) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (active !== lease || lease.directory !== directory || artworkScope() !== lease.scope) return;
      sliceStart = Date.now();
    }
    if (!(file instanceof File)) continue;
    if (file.name.endsWith('.cover.json') && new File(directory, file.name.slice(0, -5)).exists) continue;
    if (entries.has(file.name)) continue;
    const { size, modificationTime } = file.info();
    if (!file.name.endsWith('.cover') || !modificationTime || modificationTime < cutoff || !size || size > 512 * 1024) {
      file.delete();
      continue;
    }
    entries.set(file.name, { file, size, used: modificationTime });
    bytes += size;
  }
  trim();
  lease.indexed = true;
}

function findEntry(filename: string) {
  const known = entries.get(filename);
  if (known || !active || active.indexed) return known;
  const file = new File(active.directory, filename);
  const { size, modificationTime } = file.info();
  if (!size || size > 512 * 1024 || !modificationTime || Date.now() - modificationTime >= maxAge) return;
  const entry = { file, size, used: modificationTime };
  entries.set(filename, entry);
  bytes += size;
  return entry;
}

async function fetchCover(scope: string, kind: Kind, id: string, size: Size, filename: string) {
  const lease = active;
  if (activeFetches >= 3) await new Promise<void>(resolve => waiters.push(resolve));
  else activeFetches++;
  try {
    if (!lease || artworkScope() !== scope || active !== lease) return;
    const image = await session.artwork(kind, id, size);
    if (artworkScope() !== scope || active !== lease) return;
    if (!image) {
      absent.set(filename, Date.now());
      if (absent.size > 512) absent.delete(absent.keys().next().value!);
      return;
    }
    // Cache hits and missing artwork never need a directory scan. Share the
    // first real write's scan and yield between groups of file metadata reads.
    writableDirectory(lease);
    if (!lease.indexed) {
      lease.indexing ??= indexDirectory(lease).finally(() => { lease.indexing = undefined; });
      await lease.indexing;
    }
    // If the OS evicts a partial during the write, reuse the already authenticated
    // bytes once. A scope change invalidates the lease and can never recreate its directory.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (artworkScope() !== scope || active !== lease) return;
      const directory = writableDirectory(lease);
      const final = new File(directory, filename);
      const temp = new File(directory, filename + '.partial');
      let written = false;
      try {
        await temp.write(image.bytes);
        written = true;
        if (artworkScope() !== scope || active !== lease) return;
        if (lease.directory !== directory || !temp.exists) continue;
        temp.moveSync(final);
        const credit = new File(final.uri + '.json');
        if (credit.exists) credit.delete();
        if (image.credit && kind === 'albums') {
          try { credit.writeSync(encodeURIComponent(JSON.stringify(image.credit))); }
          catch { /* Artwork remains usable if optional credit storage is full. */ }
        }
        if (!final.exists) continue;
        entries.set(filename, { file: final, size: image.bytes.length, used: Date.now() });
        bytes += image.bytes.length;
        trim();
        return final.uri;
      } catch (error) {
        const evicted = !directory.exists || (written && !temp.exists && !final.exists);
        if (!evicted || attempt > 0) throw error;
      } finally {
        // Expo move updates the File object's URI to its new location.
        const leftover = new File(directory, filename + '.partial');
        if (leftover.exists) leftover.delete();
      }
    }
  } finally {
    const next = waiters.shift();
    if (next) next();
    else activeFetches--;
  }
}

export async function fetchArtwork(scope: string, kind: Kind, id: string, size: Size, reuseCachedSize = false) {
  if (artworkScope() !== scope || !uuid.test(id)) return;
  open(scope);
  if (reuseCachedSize) {
    const cached = cachedArtwork(scope, kind, id, size);
    if (cached) return cached;
  }
  // Earlier cache writers could publish a URI before its asynchronous write finished.
  // A new filename also invalidates Android's cached decoding result on upgrade.
  const filename = `${kind}-${id.toLowerCase()}-${size}-v3.cover`;
  const cached = findEntry(filename);
  if (cached && cached.file.exists && Date.now() - (cached.file.modificationTime ?? 0) < maxAge) {
    cached.used = Date.now();
    return cached.file.uri;
  }
  if (cached) erase(filename, cached);
  const missingTtl = kind === 'albums' || kind === 'artists' ? firstArtworkRetryMs : 15 * 60 * 1000;
  if (Date.now() - (absent.get(filename) ?? 0) < missingTtl) return;
  const key = scope + '/' + filename;
  const existing = pending.get(key);
  if (existing) return existing;
  // Scrolling through hundreds of rows must not queue hundreds of stale network requests.
  if (waiters.length >= 32) return;
  const job = fetchCover(scope, kind, id, size, filename);
  pending.set(key, job);
  try { return await job; }
  finally { if (pending.get(key) === job) pending.delete(key); }
}

/** Player, queue and mini player can share an album tile that already decoded at another size. */
export function cachedAlbumArtwork(scope: string, albumId: string, size: Size) {
  return cachedArtwork(scope, 'albums', albumId, size);
}

/** Reuse an exact cover the phone decoded at any supported size. */
export function cachedArtwork(scope: string, kind: Kind, id: string, size: Size) {
  if (scope !== artworkScope() || active?.scope !== scope || !uuid.test(id)) return;
  for (const edge of new Set([size, 640, 320, 128])) {
    const entry = findEntry(`${kind}-${id.toLowerCase()}-${edge}-v3.cover`);
    if (entry?.file.exists && Date.now() - (entry.file.modificationTime ?? 0) < maxAge) {
      entry.used = Date.now();
      return entry.file.uri;
    }
  }
}

export function cachedAlbumCredit(uri: string) {
  try {
    const file = new File(uri + '.json');
    return file.exists && file.size <= 4096 ? readArtworkCredit(file.textSync()) : undefined;
  } catch { return; }
}
