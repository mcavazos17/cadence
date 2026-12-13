import test from 'node:test';
import assert from 'node:assert/strict';
import { createMusicBrowse, validMusicTerm, type PublicMusicItem } from './public-music';

const artist = { wrapperType:'artist', artistType:'Artist', artistId:1, artistName:'Test Artist', primaryGenreName:'Pop' };
const collection = { ...artist, wrapperType:'collection', collectionType:'Album', collectionName:'First Album', collectionId:22, releaseDate:'2018-01-01', trackCount:10 };
const track = { ...collection, wrapperType:'track', kind:'song', trackId:33, trackName:'Test Song', trackTimeMillis:123000, previewUrl:'https://audio.example/a' };
const payload = (...results: unknown[]) => new Response(JSON.stringify({ results }));
const qry = { term:'Test Artist', filter:'all' as const };
test('a large catalog page uses the music browser’s expanded response allowance', async () => {
  const get = createMusicBrowse(async () => new Response(JSON.stringify({
    results: [track], padding: ' '.repeat(400 * 1024),
  })));
  assert.deepEqual((await get(qry)).items.map(item => item.key), ['song:33']);
});
test('catalog metadata excludes storefront preview URLs and listener credentials', async () => {
  const urls:URL[] = [];
  const get = createMusicBrowse(async (raw, init) => {
    urls.push(new URL(raw)); assert.equal(init.credentials,'omit'); assert.equal(init.redirect,'error');
    assert.deepEqual(init.headers,{ Accept:'application/json' });
    return payload(artist,collection,track,track,{...track,kind:'music-video'});
  });
  const page = await get(qry);
  assert.deepEqual(page.items.map(r=>r.key),['artist:1','album:22','song:33']);
  assert.equal(page.items[2]?.duration,123);
  assert.ok(!JSON.stringify(page.items).includes('audio.example'));
  assert.equal(urls[0]?.searchParams.get('entity'),'musicArtist,album,song');
  assert.equal((await get(qry)).fingerprint,page.fingerprint); assert.equal(urls.length,1);
  assert.equal(page.next,undefined);
});
test('search pagination expands the storefront result window and preserves artist and collection identity in filtered browsing',async()=>{
  let path='';const get=createMusicBrowse(async url=>{
    path=url;
    if(url.includes('/lookup')) return payload(collection,track,{...track,trackId:9,collectionId:93});
    return payload(...Array.from({length:24},(_,i)=>({...collection,artistId:i%2?2:1,collectionId:i+20})));
  });
  const artistRecord:PublicMusicItem={id:1,key:'artist:1',title:'Test Artist',artist:'Test Artist',kind:'artist'};
  const first=await get({...qry,artist:artistRecord,filter:'album'});
  assert.equal(first.items.length,12); assert.equal(first.next,24);
  await get({...qry,artist:artistRecord,filter:'album'},first.next);assert.equal(new URL(path).searchParams.get('limit'),'48'); assert.equal(new URL(path).searchParams.has('offset'),false);
  const album=first.items.find(r=>r.id===22)!;
  const songs=await get({...qry,album});assert.deepEqual(songs.items.map(x=>x.key),['song:33']); assert.equal(songs.items[0]?.albumArtist,'Test Artist');assert.equal(songs.next,undefined);
});
test('private URL input stays local and a failed page or canceled response cannot poison a retry',async()=>{
  let n=0;
  const get=createMusicBrowse(async()=>{
    if(++n===1) throw Error('offline');
    return payload(track);
  });
  assert.equal(validMusicTerm('https://private.invalid/?secret=1'),false);
  await assert.rejects(get({...qry,term:'https://private.invalid/private'}));assert.equal(n,0);
  await assert.rejects(get(qry));assert.equal((await get(qry)).items.length,1);assert.equal(n,2);
});

test('a full mixed result window continues through all three independent storefront windows',async()=>{
  const requested:string[]=[];
  const browse=createMusicBrowse(async raw=>{
    const q=new URL(raw).searchParams;
    requested.push(q.get('entity')!);
    const row=q.get('entity')==='musicArtist'?artist:q.get('entity')==='album'?collection:track;
    return payload(...Array.from({length:Number(q.get('limit'))},(_,i)=>({...row,trackId:i+1,artistId:i+1,collectionId:i+1})));
  });
  let page=await browse(qry);
  while(page.next!=null && requested.length<12) page=await browse(qry,page.next,undefined,page);
  assert.equal(page.next,undefined);
  assert.deepEqual(requested.slice(-3),['musicArtist','album','song']);
  assert.equal(page.items.length,200);
  await assert.rejects(browse(qry,203));
  await assert.rejects(browse({...qry,filter:'artist'},200));
});

test('a successful spelling hint does not discard later literal matches',async()=>{
  const browse=createMusicBrowse(async raw=>{
    const url=new URL(raw);
    if(url.hostname==='api.deezer.com') return Response.json({data:[{title_short:'Heartless'}]});
    if(url.searchParams.get('term')==='Heartless')return payload({...track,trackName:'Heartless',trackId:900});
    return payload(...Array.from({length: Number(url.searchParams.get('limit'))===24?24:28},(_,i)=>({...track,trackId:i+1})));
  });
  const search={term:'Hertless',filter:'song' as const};
  const first=await browse(search);
  assert.equal(first.matchedTerm,'Heartless');
  assert.equal(first.next,24);
  const more=await browse(search,first.next,undefined,first);
  assert.equal(more.items.at(-1)?.id,28);
  assert.equal(more.next,undefined);
});

test('a catalog credit and song title together correct an artist plus title without substituting the evidence record',async()=>{
  const literal='raidohead karna police';
  const terms:string[]=[];
  const browse=createMusicBrowse(async raw=>{
    const url=new URL(raw);
    if(url.hostname==='api.deezer.com') return Response.json({data:[{title:'Karma Police',artist:{name:'Radiohead'},id:999}]});
    const q=url.searchParams.get('term')!;
    terms.push(q);
    return q===literal?payload():payload({...track,trackName:'Karma Police',artistName:'Radiohead',trackId:77});
  });
  const page=await browse({term:literal,filter:'song'});
  assert.deepEqual(terms,[literal,'radiohead karma police']);
  assert.deepEqual(page.items.map(row=>row.key),['song:77']);
});
