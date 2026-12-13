import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSongReleases, commonsImage, loadProfile, matchArtist, matchRelease, publicUrl, releaseCover } from './provider';
import { releaseKey, verifiedReleaseId } from './verified-release';
import { createMetadataTransport, publicBytes } from './transport';
import { safeRaster } from './raster';
const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';

test('exact artist lookup presents aliases, founding place, members and dates with their relationship direction', async () => {
  const calls: string[] = [];
  const result = await loadProfile(async url => {
    calls.push(url);
    return { id: a, name: 'Atlas', type: 'Group', 'begin-area': { name: 'Port Alder' }, 'life-span': { begin: '2001' },
      aliases: [{ name: 'Atlas' }, { name: 'Atlas Quartet' }, { name: 'Atlas Quartet' }], genres: [{ name: 'Ambient' }],
      relations: [
        { type: 'member of band', direction: 'backward', artist: { name: 'Reed' }, attributes: ['guitar'], begin: '2001' },
        { type: 'member of band', direction: 'backward', artist: { name: 'Vale' }, begin: '2003', end: '2018' },
        { type: 'member of band', direction: 'forward', artist: { name: 'The Assembly' } },
      ] };
  }, 'artist', a);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0]!).searchParams.get('inc'), 'url-rels artist-rels aliases genres');
  assert.deepEqual(Object.fromEntries(result.artistDetails!.map(({ label, value }) => [label, value])), {
    'Artist type': 'Group', Genres: 'Ambient', Origin: 'Port Alder', Formed: '2001', 'Also known as': 'Atlas Quartet',
    Members: 'Reed — guitar, from 2001\nVale — 2003–2018', Groups: 'The Assembly',
  });
});

test('name-only uniqueness is not sufficient; exact artist-credit release corroboration selects identity', async () => {
  const artists = { artists: [{ id:a, name:'Atlas' }, {id:b,name:'Atlas',disambiguation:'different band'}] };
  const get = async (url:string) => url.includes('/artist?') ? artists : { 'release-groups': [{id:b,title:'Blue', 'artist-credit':[{artist:{id:a}}]}] };
  assert.equal((await matchArtist(get, 'Atlas')).selected, undefined);
  assert.equal((await matchArtist(get, 'Atlas', ['Blue'])).selected?.id, a);
  assert.equal((await matchArtist(get, 'Atlas', ['Unrelated'])).selected, undefined);
  assert.equal((await matchArtist(async () => ({ artists:[{id:a,name:'Atlas'}] }), 'Atlas')).selected, undefined);
});
test('multiple corroborated identities and duplicate release titles remain ambiguous', async () => {
  const get = async (url:string) => url.includes('/artist?') ? { artists:[{id:a,name:'Atlas'},{id:b,name:'Atlas'}] } :
    {'release-groups':[{id:a,title:'Blue','artist-credit':[{artist:{id:a}},{artist:{id:b}}]},{id:b,title:'Blue','artist-credit':[{artist:{id:a}}]}]};
  assert.equal((await matchArtist(get,'Atlas',['Blue'])).selected, undefined);
  assert.equal(await matchRelease(get,'Blue',a), undefined);
});
test('canonical linked Wikidata identity is required for encyclopedia prose', async () => {
  const urls:string[]=[];
  const get=async (url:string) => { urls.push(url); if(url.includes('musicbrainz'))return{id:a,name:'Atlas',relations:[{type:'wikidata',url:{resource:'https://www.wikidata.org/wiki/Q42'}}]};
    if(url.includes('wikidata'))return{entities:{Q42:{sitelinks:{enwiki:{title:'Atlas (band)'}}}}};
    return{type:'standard',wikibase_item:'Q99',extract:'Wrong biography',content_urls:{desktop:{page:'https://en.wikipedia.org/wiki/Atlas'}}};};
  const value=await loadProfile(get,'artist',a); assert.equal(value.description,undefined); assert.equal(urls.length,3);
  assert.ok(urls[2]!.includes('Atlas%20(band)'));
});
test('Commons image requires source, creator and known license; strips formatting without executing HTML', async () => {
  const info={thumburl:'https://upload.wikimedia.org/wikipedia/commons/thumb/a/photo.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Photo.jpg',mime:'image/jpeg',extmetadata:{Artist:{value:'<a href="https://evil.example">Photographer</a>'},LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'}}};
  const get=async()=>({query:{pages:{'1':{imageinfo:[info]}}}});
  assert.equal((await commonsImage(get,'Photo.jpg'))?.credit.label,'Photographer');
  info.extmetadata.LicenseShortName.value='All rights reserved'; assert.equal(await commonsImage(get,'Photo.jpg'),undefined);
});
test('public metadata transport omits credentials, bounds streaming bytes, rejects redirects and private source URLs',async()=>{
  assert.equal(publicUrl('https://musicbrainz.org@127.0.0.1/private',['musicbrainz.org']),undefined);
  let calls=0;
  const fetcher=async(url:string,init:RequestInit)=>{calls++;assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal((init.headers as Record<string,string>).Authorization,undefined);return new Response(new Uint8Array(385*1024));};
  await assert.rejects(publicBytes(fetcher,'https://musicbrainz.org/ws/2/artist'));
  await assert.rejects(publicBytes(fetcher,'http://musicbrainz.org/ws/2/artist'));assert.equal(calls,1);
  await assert.rejects(publicBytes(async()=>Object.assign(new Response('{}'),{redirected:true}),'https://musicbrainz.org/ws/2/artist'));
});
test('transport deduplicates simultaneous requests and respects MusicBrainz spacing',async()=>{
  let calls=0,time=0;const waits:number[]=[];
  const get=createMetadataTransport(async()=>{calls++;return new Response('{}');},()=>time,async ms=>{waits.push(ms);time+=ms;});
  await Promise.all([get('https://musicbrainz.org/ws/2/artist?a'),get('https://musicbrainz.org/ws/2/artist?a')]);
  await get('https://musicbrainz.org/ws/2/artist?b');assert.equal(calls,2);assert.deepEqual(waits,[0,1100]);
});
test('image decoder admission rejects HTML, malformed JPEG and excessive canvas size',()=>{
  assert.equal(safeRaster(new TextEncoder().encode('<svg onload="bad"/>')),false);
  const png=new Uint8Array(24),view=new DataView(png.buffer);view.setUint32(0,0x89504e47);view.setUint32(4,0x0d0a1a0a);view.setUint32(12,0x49484452);view.setUint32(16,640);view.setUint32(20,480);
  assert.equal(safeRaster(png),true);view.setUint32(16,65535);assert.equal(safeRaster(png),false);
});
test('truncated search cannot silently assert a unique identity',async()=>{
  const get=async(url:string)=>url.includes('/artist?')?{count:50,artists:[{id:a,name:'Atlas'}]}:{'release-groups':[{id:b,title:'Blue','artist-credit':[{artist:{id:a}}]}]};
  assert.equal((await matchArtist(get,'Atlas',['Blue'])).selected,undefined);
});
test('already verified release cover lookup is account, artist and album bound and expires',()=>{
  const records={ [releaseKey('account-A','Atlas','Blue')]:{id:a,expires:100} };
  assert.equal(verifiedReleaseId(records,'account-A','account-A','ATLAS','Blue',1),a);
  assert.equal(verifiedReleaseId(records,'account-A','account-B','Atlas','Blue',1),undefined);
  assert.equal(verifiedReleaseId(records,'account-A','account-A','Other artist','Blue',1),undefined);
  assert.equal(verifiedReleaseId(records,'account-A','account-A','Atlas','Other album',1),undefined);
  assert.equal(verifiedReleaseId(records,'account-A','account-A','Atlas','Blue',101),undefined);
});
test('CAA uses only approved front images and does not assert a free image license',async()=>{
  const image=await releaseCover(async()=>({images:[{front:true,approved:true,thumbnails:{'500':'http://coverartarchive.org/release/front-500.jpg'}}]}),a);
  assert.equal(image?.url,'https://coverartarchive.org/release/front-500.jpg');assert.equal(image?.credit.license,undefined);
  assert.equal(await releaseCover(async()=>({images:[{front:true,approved:true,thumbnails:{'500':'https://evil.example/cover.jpg'}}]}),a),undefined);
});
test('CAA redirects are manually bounded to HTTPS archive hosts with no credential propagation',async()=>{
  const requests:string[]=[];
  await assert.rejects(publicBytes(async(url,init)=>{requests.push(url);assert.equal(init.credentials,'omit');return new Response(null,{status:307,headers:{Location:'https://127.0.0.1/private'}});},'https://coverartarchive.org/release/front.jpg',true));
  assert.equal(requests.length,1);
});

test('song discovery keeps the artist and edition attached to each requestable album', async () => {
  const release = { status: 'Official', title: 'First CD pressing', date: '1999-01', 'release-group': { id: b, title: 'Studio Album' } };
  const song = { title: 'The Song', 'artist-credit': [{ artist: { name: 'A' }, joinphrase: ' & ' }, { name: 'B' }],
    releases: [release, release, { ...release, 'release-group': { id: 'wrong' } }, { ...release, status: 'Bootleg' }] };
  const result = await findSongReleases(async raw => {
    const url = new URL(raw);
    assert.equal(url.origin, 'https://musicbrainz.org'); assert.equal(url.pathname, '/ws/2/recording');
    assert.equal(url.searchParams.get('query'), 'recording:"The Song"');
    return { recordings: [song] };
  }, 'The Song');
  assert.deepEqual(result.items, [{ groupId: b, song: 'The Song', artist: 'A & B', album: 'Studio Album', year: '1999' }]);
  assert.equal(result.nextOffset, undefined);
});

test('song pagination advances by raw recordings, including duplicates and unusable hits', async () => {
  const hits = Array.from({ length: 10 }, () => ({}));
  const get = async (raw: string) => {
    const offset = Number(new URL(raw).searchParams.get('offset'));
    return { count: 11, offset, recordings: offset ? hits.slice(0, 1) : hits };
  };
  const first = await findSongReleases(get, 'Title');
  assert.deepEqual(first.items, []); assert.equal(first.nextOffset, 10);
  const last = await findSongReleases(get, 'Title', first.nextOffset);
  assert.equal(last.nextOffset, undefined);
  await assert.rejects(findSongReleases(async () => ({ recordings: hits, offset: 0 }), 'Title', 10));
});
test('MusicBrainz throttling returns promptly and independent biography or artwork lookups still run', async () => {
  let now=1000, calls=0;const delays:number[]=[];
  const get=createMetadataTransport(async address=>{
    calls++;
    if(address.includes('musicbrainz')) return new Response('', { status:503, headers:{ 'Retry-After':'60' } });
    return new Response('{"ready":true}');
  },()=>now,async ms=>{delays.push(ms);now+=ms;});
  await assert.rejects(get('https://musicbrainz.org/ws/2/artist?x'));
  await assert.rejects(get('https://musicbrainz.org/ws/2/release-group?y'));
  assert.deepEqual(await get('https://www.wikidata.org/w/api.php?x'),{ready:true});
  assert.equal(calls,2); assert.deepEqual(delays,[0]); now+=61000;
  await assert.rejects(get('https://musicbrainz.org/ws/2/release-group?y')); assert.equal(calls,3);
});

test('a short MusicBrainz busy response gets one shared, paced retry',async()=>{
  let now=0,calls=0;
  const waits:number[]=[];
  const get=createMetadataTransport(async()=>{
    if (++calls===2) return Response.json({count:1});
    return new Response('',{status:503,headers:{'Retry-After':'1'}});
  },()=>now,async ms=>{waits.push(ms);now+=ms;});
  const addr='https://musicbrainz.org/ws/2/recording?q';
  assert.deepEqual(await Promise.all([get(addr),get(addr)]),[{count:1},{count:1}]);
  assert.deepEqual(waits,[0,1100]);
  await assert.rejects(get(addr+'2'));
  assert.equal(calls,4);
  await assert.rejects(get(addr+'3'));
  assert.equal(calls,4);
});
