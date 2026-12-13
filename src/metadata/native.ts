import { catalogMatches } from '../discovery/music-sources';
import { readProfile, readRecording } from './shared-profiles';
import { fetch } from 'expo/fetch';
import { Directory, File, Paths } from 'expo-file-system';
import { artworkScope } from '../artwork/cache';
import { session } from '../session/native';
import { createMetadataTransport, publicBytes, type PublicFetch } from './transport';
import { releaseCover, findSongReleases, loadProfile, matchArtist, matchRelease, mbid, metadataId, type ArtistMatch, type MusicProfile, type MetadataImage } from './provider';
import { loadWikidataProfile, matchWikidataArtist, matchWikidataRelease } from './wikidata';
import { changedVerifiedCovers } from './cover-events';
import { releaseKey, verifiedReleaseId } from './verified-release';
import { artistRecordings, artistReleasePage, searchArtistPage, type ArtistCandidate } from './provider';
import { bookNotes, trackNotes } from './listening-notes';

let get = createMetadataTransport(fetch as PublicFetch);
export const lookupBookNotes = (title: string, author: string, wantDescription: boolean) => bookNotes(get, title, author, wantDescription);
export const lookupTrackNotes = (title: string, artist: string, album: string, duration?: number) => trackNotes(get, title, artist, album, duration);
export const songReleases = (title: string, offset = 0) => findSongReleases(get, title, offset);
export const searchMusicCatalog = (kind: 'track' | 'album', term: string, offset: number, signal?:AbortSignal) => catalogMatches(url => get(url,signal), kind, term, offset);
export const searchArtists = (name: string, offset: number, signal?:AbortSignal) => searchArtistPage(url => get(url,signal), name, offset);
export const artistReleases = (artist: ArtistCandidate, offset: number) => artistReleasePage(get, artist, offset);
export const artistSongs = (artist: ArtistCandidate, offset: number) => artistRecordings(get, artist.id, offset);
export async function discoveryCover(id: string) {
  const image = await releaseCover(get, id);
  return image ? profileImage(id, image) : undefined;
}
export const exactReleaseProfile = (id: string) => mbid.test(id) ? profile('release-group', id) : Promise.resolve(undefined);
let generation = 0;
export const musicMetadataGeneration = () => generation;
const root = () => new Directory(Paths.cache, 'cadence-public-metadata');
interface Cache { version: 1; matches: Record<string, string>; profiles: Record<string, { expires: number; value: MusicProfile }>; releases?: Record<string, { id: string; expires: number; filename: string }>; images?: Record<string, { url: string; filename: string; expires: number }> }
let cache: Cache | undefined;
const pendingImages = new Map<string, Promise<string | undefined>>();
export function clearMusicMetadata() {
  ++generation;
  pendingImages.clear();
  shared.clear();
  cache = { version: 1, matches: {}, profiles: {} };
  get = createMetadataTransport(fetch as PublicFetch);
  const directory = root(); if (directory.exists) directory.delete();
  changedVerifiedCovers();
}
function storage(): Cache {
  if (cache) return cache;
  cache = { version: 1, matches: {}, profiles: {} };
  try {
    const file = new File(root(), 'metadata.json');
    if (file.exists && file.size < 1024 * 1024) {
      const saved = JSON.parse(file.textSync());
      if (saved.version === 1 && saved.matches && saved.profiles) cache = saved;
    }
  } catch { /* Disposable public cache. */ }
  return cache!;
}
function save() {
  const data = storage();
  for (const records of [data.matches, data.profiles, data.releases ?? {}, data.images ?? {}]) while (Object.keys(records).length > 128) delete records[Object.keys(records)[0]!];
  try { const directory = root(); directory.create({ intermediates: true, idempotent: true }); new File(directory, 'metadata.json').writeSync(JSON.stringify(data)); } catch { /* Cache failure does not change identity. */ }
}
function key(artistId: string, name: string) { const scope = artworkScope(); return scope && JSON.stringify([scope, artistId, name]); }
export async function artistMatch(artistId: string, name: string, albums: readonly string[], verifiedId?: string, ignoreSaved = false): Promise<ArtistMatch> {
  const binding = key(artistId, name), saved = binding && storage().matches[binding];
  const id = verifiedId && mbid.test(verifiedId) ? verifiedId.toLowerCase() : saved && metadataId(saved) ? saved : undefined;
  if (id && !ignoreSaved) return { candidates: [], selected: { id, name, detail: '' } };
  try {
    const match = await matchArtist(get, name, albums);
    if (match.candidates.length || match.selected || !albums.length) return match;
  } catch { /* Try an independently corroborated release-to-artist link. */ }
  return matchWikidataArtist(get,name,albums);
}

// Keep protected catalog results in memory only. The durable copy belongs to Cadence Server.
const shared = new Map<string, { expires: number; value: Promise<unknown> }>();
async function sharedDetails(path: string, refresh = false) {
  const scope = artworkScope();
  if (!scope) return;
  const epoch = generation, cacheKey = JSON.stringify([scope, path]);
  let hit = shared.get(cacheKey);
  if (!hit || refresh || hit.expires <= Date.now()) {
    const value = session.requestCatalog(path).catch(() => undefined);
    hit = { expires: Date.now() + 5 * 60_000, value };
    shared.set(cacheKey, hit);
    while (shared.size > 128) shared.delete(shared.keys().next().value!);
  }
  const raw = await hit.value;
  if (!raw && shared.get(cacheKey) === hit) shared.delete(cacheKey);
  if (epoch === generation && scope === artworkScope()) return raw;
}

export async function sharedArtistProfile(artistId: string, name: string, verifiedId?: string, refresh = false): Promise<MusicProfile | undefined> {
  const profile = readProfile(await sharedDetails('/artists/' + artistId + '/profile', refresh), 'artist');
  const binding = key(artistId, name);
  const selected = verifiedId || (binding && storage().matches[binding]);
  return profile && (!selected || selected === profile.id) ? profile : undefined;
}

export async function sharedAlbumProfile(albumId: string) {
  return readProfile(await sharedDetails('/albums/' + albumId + '/profile'), 'album');
}

export async function sharedTrackNotes(trackId: string) {
  return readRecording(await sharedDetails('/tracks/' + trackId + '/profile'));
}

export function rememberArtist(artistId: string, name: string, id: string, expectedScope: string | undefined, expectedGeneration = generation) {
  if (!expectedScope || expectedScope !== artworkScope() || expectedGeneration !== generation || !metadataId(id)) return;
  const binding = key(artistId, name); if (binding) { storage().matches[binding] = id; save(); }
}
async function linkedAlternative(id: string, name: string, albums: readonly string[]) {
  const match = await matchWikidataArtist(get,name,albums);
  const exact = match.candidates.filter(candidate => candidate.musicBrainzId === id);
  return exact.length === 1 ? exact[0]!.id : undefined;
}
export async function artistProfile(id: string, name?: string, albums: readonly string[] = []) {
  try { return await profile('artist', id); }
  catch (error) {
    if (!mbid.test(id) || !name) throw error;
    const alternative = await linkedAlternative(id,name,albums);
    if (!alternative) throw error;
    return profile('artist',alternative);
  }
}
export async function releaseProfile(title: string, artistId: string, artistName?: string) {
  let lookupError: unknown;
  try {
    const id = artistId.startsWith('wd-') ? await matchWikidataRelease(get,title,artistId.slice(3)) : await matchRelease(get, title, artistId);
    if (id) return await profile('release-group', id);
  } catch (error) {
    lookupError = error;
  }
  if (mbid.test(artistId) && artistName) {
    const artist = await linkedAlternative(artistId, artistName, [title]);
    const id = artist && await matchWikidataRelease(get, title, artist.slice(3));
    return id ? profile('release-group', id) : undefined;
  }
  if (lookupError) throw lookupError;
}
/** Cache-only fallback. Never resolves a public identity or makes a network request. */
export function verifiedReleaseFacts(scope: string, artist: string, title: string): string | undefined {
  const data = storage(), now = Date.now();
  const id = verifiedReleaseId(data.releases, scope, artworkScope(), artist, title, now);
  const profile = id && data.profiles['release-group:' + id];
  return profile && profile.expires > now && profile.value.id === id ? profile.value.facts : undefined;
}

export function verifiedReleaseCover(scope: string, artist: string, title: string): string | undefined {
  const id = verifiedReleaseId(storage().releases, scope, artworkScope(), artist, title, Date.now());
  if (!id) return;
  const filename = storage().releases![releaseKey(scope, artist, title)]!.filename;
  if (!imageFilename(filename, id)) return;
  const file = new File(root(), filename); return file.exists ? file.uri : undefined;
}
export async function rememberReleaseCover(profile: MusicProfile, scope: string, artist: string, title: string) {
  const started = generation;
  if (!profile.image || scope !== artworkScope()) return;
  const uri = await profileImage(profile.id, profile.image);
  if (!uri || scope !== artworkScope() || started !== generation) return;
  const data = storage(); data.releases ??= {};
  data.releases[releaseKey(scope, artist, title)] = { id: profile.id, filename: new File(uri).name, expires: Date.now() + 7 * 86400000 };
  save(); changedVerifiedCovers(); return uri;
}
async function profile(kind: 'artist' | 'release-group', id: string) {
  const started = generation;
  const key = `${kind}:${id}`, cached = storage().profiles[key];
  const current = cached && cached.expires > Date.now() && cached.value.id === id ? cached.value : undefined;
  if (current && (kind !== 'artist' || current.artistDetails)) return current;
  let value: MusicProfile;
  try { value = id.startsWith('wd-') ? await loadWikidataProfile(get,kind,id) : await loadProfile(get, kind, id); }
  catch (error) { if (current) return current; throw error; }
  if (started !== generation) return value;
  storage().profiles[key] = { value, expires: Date.now() + 7 * 86400000 }; save(); return value;
}
// Public image bytes never contain listener credentials. Protected/embedded
// artwork continues to use the separate account-scoped artwork cache.
export function cachedPublicThumbnail(id: string, expectedUrl?: string): string | undefined {
  if (!metadataId(id)) return;
  const stored=storage().images?.[id];
  if (!stored || stored.expires <= Date.now() || (expectedUrl && stored.url !== expectedUrl) || !imageFilename(stored.filename,id)) return;
  const file=new File(root(),stored.filename);
  return file.exists ? file.uri : undefined;
}
export async function profileImage(id: string, image: MetadataImage): Promise<string | undefined> {
  if (!metadataId(id)) return;
  const key = JSON.stringify([generation, id, image.url]);
  const existing = pendingImages.get(key);
  if (existing) return existing;
  const pending = loadProfileImage(id, image);
  pendingImages.set(key, pending);
  try { return await pending; }
  finally { pendingImages.delete(key); }
}
async function loadProfileImage(id: string, image: MetadataImage): Promise<string | undefined> {
  const started = generation;
  const directory = root(); directory.create({ intermediates: true, idempotent: true });
  const existing=cachedPublicThumbnail(id,image.url);
  if (existing) return existing;
  const bytes = await publicBytes(fetch as PublicFetch, image.url, true);
  if (started !== generation) return;
  // Reject markup and oversized canvases before the native image decoder sees it.
  if (!safeRaster(bytes)) return;
  // A changed source gets a fresh URI so cached pixels cannot be presented under
  // another image's attribution, including overlapping old/new profile loads.
  const file = new File(directory, `${id}-${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}.jpg`);
  await file.write(bytes);
  if (started !== generation) { if (file.exists) file.delete(); return; }
  const data = storage(); data.images ??= {}; data.images[id] = { url: image.url, filename: file.name, expires: Date.now() + 7 * 86400000 }; save();
  const images = directory.list().filter((x): x is File => x instanceof File && /^(?:[a-f\d-]{36}|wd-Q[1-9]\d*)(?:-[a-f\d]{1,32})?\.jpg$/i.test(x.name)).sort((a,b) => (a.modificationTime ?? 0) - (b.modificationTime ?? 0));
  let total = images.reduce((sum, x) => sum + x.size, 0);
  while (images.length > 40 || total > 24 * 1024 * 1024) { const old = images.shift()!; total -= old.size; old.delete(); }
  return file.exists ? file.uri : undefined;
}
function imageFilename(value: unknown, id: string): value is string {
  return typeof value === 'string' && value.startsWith(id + '-') && /^(?:[a-f\d-]{36}|wd-Q[1-9]\d*)-[a-f\d]{1,32}\.jpg$/i.test(value);
}

export { safeRaster } from './raster';
import { safeRaster } from './raster';
