import { commonsImage, mbid, plain, publicUrl, releaseCover, type ArtistMatch, type JsonFetch, type MusicProfile } from './provider';
const qid = /^Q[1-9]\d*$/;
const object = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {};
const list = (v: unknown): any[] => Array.isArray(v) ? v.slice(0, 32) : [];
const fold = (v: string) => v.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
const label = (entity: any) => plain(object(object(entity.labels).en).value || object(object(entity.labels).mul).value, 300);
function claims(entity: any, property: string): any[] {
  const values = list(object(entity.claims)[property]).filter(x => x.rank !== 'deprecated' && object(x.mainsnak).snaktype === 'value');
  const preferred = values.filter(x => x.rank === 'preferred');
  return (preferred.length ? preferred : values).map(x => object(object(x.mainsnak).datavalue).value);
}
const ids = (entity: any, property: string) => claims(entity,property).map(x => object(x).id).filter(x => typeof x === 'string' && qid.test(x)) as string[];
async function entities(get: JsonFetch, values: readonly string[]) {
  const selected = [...new Set(values)].filter(x=>qid.test(x)).slice(0,8); if (!selected.length) return [];
  const data = object(await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${selected.join('%7C')}&props=labels%7Cdescriptions%7Caliases%7Cclaims%7Csitelinks&languages=en%7Cmul&sitefilter=enwiki&format=json`));
  return selected.map(id => object(object(data.entities)[id])).filter(x => qid.test(x.id) && label(x));
}
async function albums(get: JsonFetch, title: string) {
  const result = object(await get(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(title.slice(0,200))}&language=en&type=item&limit=8&format=json`));
  const hits = list(result.search).filter(x => qid.test(x.id) && fold(plain(x.label)) === fold(title));
  const values = await entities(get, hits.slice(0,4).map(x => x.id));
  return { incomplete: result['search-continue'] !== undefined || hits.length > 4,
    values: values.filter(x => fold(label(x)) === fold(title) && ids(x,'P31').some(id => ['Q482994','Q208569'].includes(id))) };
}

/** Alternative identity evidence: exact album -> P175 performer -> exact artist label.
 * No name-only artist search or description-keyword inference is used. */
export async function matchWikidataArtist(get: JsonFetch, name: string, knownAlbums: readonly string[]): Promise<ArtistMatch> {
  const performers = new Set<string>(); let incomplete = false;
  for (const title of [...new Set(knownAlbums.filter(x=>x.trim()))].slice(0,2)) {
    const result = await albums(get,title); incomplete ||= result.incomplete;
    for (const album of result.values) for (const id of ids(album,'P175')) performers.add(id);
  }
  if (performers.size > 8) incomplete = true;
  const matches = (await entities(get,[...performers])).filter(x => fold(label(x)) === fold(name) &&
    ids(x,'P31').some(id => id === 'Q215380' || id === 'Q5'));
  const candidates = matches.map(entity => {
    const external = claims(entity,'P434').filter(x => typeof x === 'string' && mbid.test(x));
    return { id:`wd-${entity.id}`, name:label(entity), detail:plain(object(object(entity.descriptions).en).value,400),
      ...(external.length === 1 ? { musicBrainzId: external[0] as string } : {}) };
  });
  return { candidates, selected: !incomplete && candidates.length === 1 ? candidates[0] : undefined };
}
export async function matchWikidataRelease(get: JsonFetch, title: string, artistId: string): Promise<string | undefined> {
  if (!qid.test(artistId)) return;
  const result = await albums(get,title), matched = result.values.filter(x => ids(x,'P175').includes(artistId));
  return !result.incomplete && matched.length === 1 ? `wd-${matched[0]!.id}` : undefined;
}
export async function loadWikidataProfile(get: JsonFetch, kind:'artist'|'release-group', identity: string): Promise<MusicProfile> {
  const id = identity.startsWith('wd-') ? identity.slice(3) : ''; if (!qid.test(id)) throw Error('Invalid metadata identity');
  const entity = (await entities(get,[id]))[0]; if (!entity) throw Error('The linked metadata is unavailable.');
  const source = {label:'Wikidata contributors',url:`https://www.wikidata.org/wiki/${id}`,license:'CC0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/'};
  const profile:MusicProfile={id:identity,title:label(entity),facts:plain(object(object(entity.descriptions).en).value,400),source};
  const genres = ids(entity, 'P136');
  const groups: [string, string[]][] = [['Genres', genres]];
  if (kind === 'artist') {
    groups.push(['Origin', ids(entity, 'P740')], ['Birthplace', ids(entity, 'P19')], ['Country of origin', ids(entity, 'P495')], ['Occupations', ids(entity, 'P106')]);
    const aliases = [...new Set(list(object(entity.aliases).en).map(a => plain(a.value, 240)).filter(name => name && name !== profile.title))];
    profile.artistDetails = aliases.length ? [{ label: 'Also known as', value: aliases.join(' · ') }] : [];
    for (const [property, caption] of [['P569','Born'],['P570','Died'],['P571','Formed'],['P576','Ended']] as const) {
      const date = object(claims(entity, property)[0]);
      const parts = /^\+(\d{4})-(\d{2})-(\d{2})T/.exec(String(date.time));
      if (parts && date.precision >= 9) profile.artistDetails.push({ label: caption, value: parts.slice(1, date.precision >= 11 ? 4 : date.precision === 10 ? 3 : 2).join('-') });
    }
  }
  const factIds = [...new Set(groups.flatMap(([, values]) => values))].slice(0, 50);
  if (factIds.length) try {
    const response = object(await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${factIds.join('%7C')}&props=labels&languages=en%7Cmul&format=json`));
    const names = (values: string[]) => values.flatMap(q => {
      const item = object(response.entities)[q];
      return item?.id === q && label(item) ? [label(item)] : [];
    });
    for (const [caption, values] of groups) {
      const value = [...new Set(names(values))].join(' · ');
      if (value && profile.artistDetails) profile.artistDetails.push({ label: caption, value });
    }
    profile.facts = [...new Set([profile.facts, ...names(genres), ...names(ids(entity, 'P740'))].filter(Boolean))].join(' · ');
  } catch { /* Keep the matched artist's or release's own facts when related labels are unavailable. */ }
  const title = plain(object(object(entity.sitelinks).enwiki).title,500);
  if(title) try {
    const summary=object(await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`));
    const page=publicUrl(object(object(summary.content_urls).desktop).page,['en.wikipedia.org']);
    if(summary.type!=='disambiguation'&&summary.wikibase_item===id&&page&&plain(summary.extract)) {
      profile.description=plain(summary.extract,1600);
      profile.descriptionCredit={label:'Wikipedia contributors',url:page,license:'CC BY-SA 4.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/'};
    }
  } catch { /* Preserve exact entity facts if the encyclopedia is unavailable. */ }
  const image=claims(entity,'P18').find(x=>typeof x==='string');
  if(image) profile.image=await commonsImage(get,image).catch(()=>undefined);
  if(kind==='release-group'&&!profile.image) {
    const release=claims(entity,'P436').filter(x=>typeof x==='string'&&mbid.test(x));
    if(release.length===1) profile.image=await releaseCover(get,release[0]).catch(()=>undefined);
  }
  return profile;
}
