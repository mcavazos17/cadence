import type { Enrichment } from './shared-profiles';
/** Public, credential-free metadata. Identity is selected before biography/art lookup. */
export type JsonFetch = (url: string) => Promise<unknown>;
export interface ArtistCandidate { id: string; name: string; detail: string; musicBrainzId?: string }
export interface Attribution { label: string; url: string; license?: string; licenseUrl?: string }
export interface MetadataImage { url: string; credit: Attribution; aspectRatio?: number }
export interface ArtistDetail { label: string; value: string }
export interface MusicProfile extends Enrichment { id: string; title: string; facts?: string; artistDetails?: ArtistDetail[]; description?: string; descriptionCredit?: Attribution; image?: MetadataImage; source: Attribution }
export interface ArtistMatch { candidates: ArtistCandidate[]; selected?: ArtistCandidate }
export const mbid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export const metadataId = (value: unknown): value is string => typeof value === 'string' && (mbid.test(value) || /^wd-Q[1-9]\d*$/.test(value));
const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
const array = (value: unknown): any[] => Array.isArray(value) ? value.slice(0, 25) : [];
export const plain = (value: unknown, limit = 1200) => typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit) : '';
const folded = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
/** Keep a complete lead sentence in the collapsed profile, including initials in names. */
export function biographyLead(text: string): string {
  if (text.length <= 250) return text;
  const endings = [...text.matchAll(/[.!?][”"’']?(?=\s|$)/g)].map(match => match.index! + match[0].length)
    .filter(end => !/(?:\b[A-Z]|\b(?:Mr|Mrs|Dr|Jr|St))\.$/.test(text.slice(0, end)));
  const end = endings.filter(n => n <= 250).at(-1) ?? endings.find(n => n <= 400);
  return end ? text.slice(0, end) : text.slice(0, 250).replace(/\s+\S*$/, '') + '…';
}
const quoted = (value: string) => '"' + value.replace(/[\\"+\-!(){}\[\]^~*?:/]/g, ' ').slice(0, 200) + '"';
const mb = (kind: string, query: string) => `https://musicbrainz.org/ws/2/${kind}?fmt=json&limit=10&query=${encodeURIComponent(query)}`;
export interface SongRelease { groupId: string; song: string; artist: string; album: string; year?: string }
export interface SongReleasePage { items: SongRelease[]; nextOffset?: number }
export const songReleaseKey = (row: SongRelease) => JSON.stringify([row.groupId, row.song, row.artist]);
export async function findSongReleases(get: JsonFetch, title: string, offset = 0): Promise<SongReleasePage> {
  if (title.trim().length < 2) return { items: [] };
  return recordingPage(get, 'recording:' + quoted(title.trim()), offset);
}
export async function artistRecordings(get: JsonFetch, artistId: string, offset = 0): Promise<SongReleasePage> {
  if (!mbid.test(artistId)) throw new Error('Invalid artist identifier');
  return recordingPage(get, 'arid:' + artistId, offset);
}
async function recordingPage(get: JsonFetch, query: string, offset: number): Promise<SongReleasePage> {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid song search offset');
  const raw = object(await get(mb('recording', query) + '&offset=' + offset));
  if (!Array.isArray(raw.recordings) || raw.recordings.length > 10 || raw.offset != null && raw.offset !== offset) throw new Error('Song search unavailable');
  const results = new Map<string, SongRelease>();
  for (const row of array(raw.recordings).map(object)) {
    const song = plain(row.title, 250);
    const artist = array(row['artist-credit']).map(credit => plain(credit?.name ?? credit?.artist?.name, 160) + (typeof credit?.joinphrase === 'string' ? credit.joinphrase.slice(0, 12) : '')).join('').trim();
    if (!song || !artist) continue;
    for (const release of array(row.releases).map(object)) {
      const group = object(release['release-group']);
      const album = plain(group.title ?? release.title, 250);
      if (!mbid.test(group.id) || !album || release.status && release.status !== 'Official') continue;
      const key = JSON.stringify([group.id, song, artist]);
      if (!results.has(key)) results.set(key, { groupId: group.id, song, artist, album, year: /^\d{4}/.exec(release.date)?.[0] });
    }
  }
  const consumed = raw.recordings.length;
  const end = offset + consumed;
  const hasMore = consumed > 0 && (Number.isSafeInteger(raw.count) ? end < raw.count : consumed === 10);
  return { items: [...results.values()], nextOffset: hasMore ? end : undefined };
}
export function publicUrl(raw: unknown, hosts: readonly string[]): string | undefined {
  if (typeof raw !== 'string' || raw.length > 4096 || /[\u0000-\u0020\u007f]/.test(raw)) return;
  try { const u = new URL(raw); if (u.protocol === 'https:' && !u.port && !u.username && !u.password && !u.hash && hosts.includes(u.hostname)) return u.href; } catch { /* Unusable provider link. */ }
}
export function archiveUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return;
  try { const url = new URL(raw); if (url.hostname === 'coverartarchive.org' || url.hostname === 'archive.org' || url.hostname.endsWith('.archive.org')) {
    // CAA's documented legacy JSON still advertises HTTP image links. Only
    // these fixed archive hosts may be upgraded; no cleartext request is sent.
    if (url.protocol === 'http:') url.protocol = 'https:';
    return publicUrl(url.href, [url.hostname]);
  } } catch { /* Unknown artwork source. */ }
}
function candidate(value: unknown): ArtistCandidate | undefined {
  const row = object(value); if (!mbid.test(row.id) || !plain(row.name)) return;
  return { id: row.id.toLowerCase(), name: plain(row.name, 200), detail: [row.disambiguation, row.type, row.country, object(row['life-span']).begin].map(x => plain(x, 200)).filter(Boolean).join(' · ') };
}
function credits(row: any, artistId: string) { return array(row['artist-credit']).some(x => object(object(x).artist).id === artistId); }
function catalogOffset(raw: Record<string, any>, offset: number, key: string, totalKey: string, offsetKey: string, limit: number) {
  const entries = raw[key];
  if (!Array.isArray(entries) || entries.length > limit || raw[offsetKey] != null && raw[offsetKey] !== offset) throw new Error('Invalid catalog page');
  const end = offset + entries.length;
  const more = Number.isSafeInteger(raw[totalKey]) ? end < raw[totalKey] : entries.length === limit;
  return entries.length && more ? end : undefined;
}
export async function searchArtistPage(get: JsonFetch, name: string, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid artist offset');
  if (!name.trim()) return { items: [] };
  const raw = object(await get(mb('artist', 'artist:' + quoted(name)) + '&offset=' + offset));
  const nextOffset = catalogOffset(raw, offset, 'artists', 'count', 'offset', 10);
  return { items: array(raw.artists).map(candidate).filter((row): row is ArtistCandidate => !!row), nextOffset };
}
export async function artistReleasePage(get: JsonFetch, artist: ArtistCandidate, offset = 0) {
  if (!mbid.test(artist.id) || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid discography lookup');
  const raw = object(await get('https://musicbrainz.org/ws/2/release-group?fmt=json&limit=20&artist=' + artist.id + '&offset=' + offset));
  const nextOffset = catalogOffset(raw, offset, 'release-groups', 'release-group-count', 'release-group-offset', 20);
  const items: (SongRelease & { type: string })[] = [];
  for (const entry of array(raw['release-groups']).map(object)) {
    const album = plain(entry.title, 250);
    if (mbid.test(entry.id) && album) items.push({ groupId: entry.id, artist: artist.name, album, song: '',
      type: plain(entry['primary-type'], 40) || 'Release', year: /^\d{4}/.exec(plain(entry['first-release-date'], 10))?.[0] });
  }
  return { items, nextOffset };
}
export async function matchArtist(get: JsonFetch, name: string, knownAlbums: readonly string[] = []): Promise<ArtistMatch> {
  if (!name.trim() || /^(unknown|various artists)$/i.test(name.trim())) return { candidates: [] };
  const raw = object(await get(mb('artist', `artist:${quoted(name)}`)));
  const candidates = array(raw.artists).map(candidate).filter((x): x is ArtistCandidate => !!x);
  const exact = candidates.filter(x => folded(x.name) === folded(name));
  // A name alone is not a reliable identity, even if the search returned one row.
  const corroborated = new Set<string>();
  let incomplete = typeof raw.count === 'number' && raw.count > array(raw.artists).length;
  for (const title of [...new Set(knownAlbums.filter(x => x.trim()))].slice(0, 3)) {
    const groups = object(await get(mb('release-group', `releasegroup:${quoted(title)} AND artist:${quoted(name)}`)));
    if (typeof groups.count === 'number' && groups.count > array(groups['release-groups']).length) incomplete = true;
    for (const release of array(groups['release-groups'])) if (folded(plain(release.title)) === folded(title)) {
      for (const artist of exact) if (credits(release, artist.id)) corroborated.add(artist.id);
    }
  }
  return { candidates, selected: !incomplete && corroborated.size === 1 ? exact.find(x => corroborated.has(x.id)) : undefined };
}

export async function matchRelease(get: JsonFetch, title: string, artistId: string): Promise<string | undefined> {
  if (!mbid.test(artistId)) return;
  const payload = object(await get(mb('release-group', `releasegroup:${quoted(title)} AND arid:${artistId}`)));
  if (typeof payload.count === 'number' && payload.count > array(payload['release-groups']).length) return;
  const ids = [...new Set(array(payload['release-groups']).filter(x => mbid.test(x.id) && folded(plain(x.title)) === folded(title) && credits(x, artistId)).map(x => x.id as string))];
  return ids.length === 1 ? ids[0] : undefined;
}

function artistDetails(row: Record<string, any>): ArtistDetail[] {
  const details: ArtistDetail[] = [];
  function add(label: string, values: unknown[], separator = ' · ') {
    const value = [...new Set(values.map(v => plain(v, 240)).filter(Boolean))].join(separator);
    if (value) details.push({ label, value });
  }
  const person = row.type === 'Person', lifespan = object(row['life-span']);
  add('Artist type', [row.type]);
  add('Genres', Array.isArray(row.genres) ? row.genres.map(g => g?.name) : []);
  add(person ? 'Birthplace' : 'Origin', [object(row['begin-area']).name]);
  add('Area', [object(row.area).name ?? row.country]);
  if (object(row.area).name && row.country !== object(row.area)['iso-3166-1-codes']?.[0]) add('Country code', [row.country]);
  add(person ? 'Born' : 'Formed', [lifespan.begin]);
  add(person ? 'Died' : 'Ended', [lifespan.end]);
  add(person ? 'Place of death' : 'End area', [object(row['end-area']).name]);
  if (person) add('Gender', [row.gender]);
  add('Also known as', Array.isArray(row.aliases) ? row.aliases.map(a => a?.name).filter(name => name !== row.name) : []);
  if (row['sort-name'] !== row.name) add('Sort name', [row['sort-name']]);
  const membership = (Array.isArray(row.relations) ? row.relations : []).filter(r => r?.type === 'member of band' && r.artist?.name);
  for (const [direction, label] of [['backward', 'Members'], ['forward', 'Groups']] as const) {
    add(label, membership.filter(r => r.direction === direction).map(r => {
      const begin = plain(r.begin, 12), end = plain(r.end, 12);
      const dates = begin && end ? begin + '–' + end : begin ? 'from ' + begin : end ? 'until ' + end : '';
      const roles = array(r.attributes).filter(a => typeof a === 'string');
      return [r.artist.name, [...roles, dates].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
    }), '\n');
  }
  add('Artist note', [row.disambiguation]);
  return details;
}

/** Only canonical MusicBrainz relations determine the encyclopedia page; never a name search. */
export async function loadProfile(get: JsonFetch, kind: 'artist' | 'release-group', id: string): Promise<MusicProfile> {
  if (!mbid.test(id)) throw new Error('Choose a valid artist.');
  const includes = kind === 'artist' ? 'url-rels+artist-rels+aliases+genres' : 'url-rels';
  const row = object(await get(`https://musicbrainz.org/ws/2/${kind}/${id}?inc=${includes}&fmt=json`));
  if (row.id !== id || !plain(row.name ?? row.title)) throw new Error('The metadata identity changed.');
  const profile: MusicProfile = { id, title: plain(row.name ?? row.title, 300),
    facts: [...new Set([row.type ?? row['primary-type'], ...array(row['secondary-types']), object(row['begin-area']).name, object(row.area).name ?? row.country,
      object(row['life-span']).begin ?? row['first-release-date'], row.disambiguation].map(x => plain(x, 200)).filter(Boolean))].join(' · '),
    source: { label: 'MusicBrainz', url: `https://musicbrainz.org/${kind}/${id}`, license: 'CC0' } };
  if (kind === 'artist') profile.artistDetails = artistDetails(row);
  // Memberships may precede the encyclopedia/portrait links on a heavily credited artist.
  const relations = Array.isArray(row.relations) ? row.relations.filter(r => r?.url) : [];
  const wd = relations.find(x => x.type === 'wikidata' && publicUrl(object(x.url).resource, ['www.wikidata.org', 'wikidata.org']));
  const wdUrl = wd && new URL(wd.url.resource);
  const qid = wdUrl && /^\/wiki\/(Q[1-9]\d*)$/.exec(wdUrl.pathname)?.[1];
  let title: string | undefined, imageName: string | undefined;
  try {
  if (qid) {
    const data = object(await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=sitelinks%7Cclaims&sitefilter=enwiki&format=json`));
    const entity = object(object(data.entities)[qid]);
    title = plain(object(object(entity.sitelinks).enwiki).title, 500) || undefined;
    imageName = array(object(entity.claims).P18).filter(x => x.rank !== 'deprecated').map(x => plain(object(object(x.mainsnak).datavalue).value, 500)).find(Boolean);
  } else {
    const wiki = relations.find(x => x.type === 'wikipedia' && publicUrl(object(x.url).resource, ['en.wikipedia.org']));
    if (wiki) { const u = new URL(wiki.url.resource); if (u.pathname.startsWith('/wiki/')) title = decodeURIComponent(u.pathname.slice(6)); }
  }
  if (title) {
    const summary = object(await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`));
    // Wikidata identity protects against a moved or disambiguation article.
    if (summary.type !== 'disambiguation' && (!qid || summary.wikibase_item === qid)) {
      const page = publicUrl(object(object(summary.content_urls).desktop).page, ['en.wikipedia.org']);
      if (page && plain(summary.extract)) {
        profile.description = plain(summary.extract, 1600);
        profile.descriptionCredit = { label: 'Wikipedia contributors', url: page, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' };
      }
    }
  }
  } catch { /* Optional encyclopedia outages never erase the verified identity. */ }
  if (imageName) profile.image = await commonsImage(get, imageName).catch(() => undefined);
  if (!profile.image && kind === 'release-group') profile.image = await releaseCover(get, id).catch(() => undefined);
  return profile;
}

export async function releaseCover(get: JsonFetch, id: string): Promise<MetadataImage | undefined> {
  if (!mbid.test(id)) return;
  const row = object(await get(`https://coverartarchive.org/release-group/${id}`));
  const cover = array(row.images).find(x => x.front === true && x.approved === true);
  if (!cover) return;
  const thumbnails = object(cover.thumbnails), url = archiveUrl(thumbnails['500'] ?? thumbnails.small);
  return url ? { url, credit: { label: 'Cover Art Archive · artwork © respective owners', url: `https://musicbrainz.org/release-group/${id}/cover-art` } } : undefined;
}

export async function commonsImage(get: JsonFetch, file: string): Promise<MetadataImage | undefined> {
  const data = object(await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime%7Csize&iiurlwidth=640&titles=${encodeURIComponent('File:' + file)}`));
  const pages = object(object(data.query).pages);
  const info = object(array(Object.values(pages).flatMap(x => array(object(x).imageinfo)))[0]);
  const meta = object(info.extmetadata), field = (key: string) => plain(object(meta[key]).value, 500);
  const license = field('LicenseShortName');
  const url = publicUrl(info.thumburl, ['upload.wikimedia.org', 'thumb.wikimedia.org']);
  const source = publicUrl(info.descriptionurl, ['commons.wikimedia.org']);
  const licenseUrl = publicUrl(object(meta.LicenseUrl).value, ['creativecommons.org', 'www.creativecommons.org']);
  const creator = field('Attribution') || field('Artist');
  if (!url || !source || !creator || !/^(CC BY(?:-SA)? [1-4]\.0|CC0|Public domain)$/i.test(license) || field('NonFree').toLowerCase() === 'true') return;
  if (license.startsWith('CC BY') && !licenseUrl) return;
  if (!['image/jpeg', 'image/png'].includes(info.thumbmime ?? info.mime)) return;
  const w = info.thumbwidth ?? info.width, h = info.thumbheight ?? info.height;
  const aspectRatio = Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? w / h : undefined;
  return { url, aspectRatio, credit: { label: creator, url: source, license, licenseUrl } };
}
