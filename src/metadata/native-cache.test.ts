import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as sharedProfiles from './shared-profiles';
import * as provider from './provider';
import * as musicSources from '../discovery/music-sources';
import * as raster from './raster';
import * as verified from './verified-release';
import * as notes from './listening-notes';
const id='11111111-1111-4111-8111-111111111111';
function png(){const data=new Uint8Array(24),v=new DataView(data.buffer);v.setUint32(0,0x89504e47);v.setUint32(4,0x0d0a1a0a);v.setUint32(12,0x49484452);v.setUint32(16,1);v.setUint32(20,1);return data;}
function fixture(read:()=>Promise<Uint8Array>, requestCatalog: (path:string) => Promise<unknown> = async () => undefined) {
  const files=new Map<string,string|Uint8Array>();let scope='A';
  class File {
    uri:string;constructor(...parts:any[]){this.uri=parts.map(x=>typeof x==='string'?x:x.uri).join('/');}
    get name(){return this.uri.split('/').at(-1)!;}get exists(){return files.has(this.uri);}get size(){return files.get(this.uri)?.length||0;}get modificationTime(){return Date.now();}
    writeSync(value:string|Uint8Array){files.set(this.uri,value);}async write(value:Uint8Array){await new Promise<void>(resolve=>setImmediate(resolve));this.writeSync(value);}textSync(){return String(files.get(this.uri));}delete(){files.delete(this.uri);}
  }
  class Directory {
    uri:string;constructor(...parts:any[]){this.uri=parts.map(x=>typeof x==='string'?x:x.uri).join('/');}create(){}get exists(){return[...files.keys()].some(x=>x.startsWith(this.uri+'/'));}
    delete(){for(const key of files.keys())if(key.startsWith(this.uri+'/'))files.delete(key);}list(){return[...files.keys()].filter(x=>x.startsWith(this.uri+'/')).map(x=>new File(x));}
  }
  const imports:Record<string,unknown>={'../discovery/music-sources':musicSources,'./shared-profiles':sharedProfiles,'../session/native':{session:{requestCatalog}},'expo/fetch':{fetch:()=>{}},'expo-file-system':{File,Directory,Paths:{cache:'/cache'}},'../artwork/cache':{artworkScope:()=>scope},'./transport':{createMetadataTransport:()=>async()=>({}),publicBytes:read},'./provider':provider,'./wikidata':{},'./cover-events':{changedVerifiedCovers:()=>{}},'./verified-release':verified,'./raster':raster,'./listening-notes':notes};
  const module={exports:{} as Record<string,any>};
  const source=ts.transpileModule(readFileSync(new URL('./native.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  runInNewContext(source,{module,exports:module.exports,require:(name:string)=>{assert.ok(name in imports,name);return imports[name];},Date,Math,JSON});
  return{api:module.exports,files,switchScope:()=>{scope='B';}};
}
const image=(suffix:string)=>({url:`https://thumb.wikimedia.org/${suffix}`,credit:{label:'Photographer',url:'https://commons.wikimedia.org/wiki/File:Photo.jpg',license:'CC BY4.0'}});
test('overlapping requests for the same public cover share one download and one local image',async()=>{
  let requests=0;
  const f=fixture(async()=>{ requests++; return png(); });
  const source=image('one');
  const [direct,bound]=await Promise.all([
    f.api.profileImage(id,source),
    f.api.rememberReleaseCover({id,image:source},'A','Atlas','Blue'),
  ]);
  assert.equal(requests,1);
  assert.equal(direct,bound);
  assert.equal(f.api.cachedPublicThumbnail(id),bound);
  assert.equal(f.api.cachedPublicThumbnail(id,"https://example.invalid/other.jpg"),undefined);
  assert.equal(f.api.verifiedReleaseCover('A','Atlas','Blue'),bound);
  assert.equal([...f.files.keys()].filter(name=>name.endsWith('.jpg')).length,1);
});
test('a failed public image retries and a new cache generation cannot join the retired fetch',async()=>{
  let requests=0, finish!:(value:Uint8Array)=>void;
  const f=fixture(async()=>{
    ++requests;
    if(requests===1) throw Error('unavailable');
    if(requests===2) return new Promise<Uint8Array>(resolve=>{finish=resolve;});
    return png();
  });
  const photo=image('one');
  await assert.rejects(f.api.profileImage(id,photo));
  const old=f.api.profileImage(id,photo);
  f.api.clearMusicMetadata();
  const current=await f.api.profileImage(id,photo);
  finish(png());
  assert.equal(await old,undefined);
  assert.ok(current && f.files.has(current));
  assert.equal(requests,3);
});
test('changed public image sources get distinct local URIs, retaining correct pixel attribution',async()=>{
  const f=fixture(async()=>png());const first=await f.api.profileImage(id,image('one')),second=await f.api.profileImage(id,image('two'));
  assert.notEqual(first,second);assert.equal(await f.api.profileImage(id,image('two')),second);
});
test('completed account cleanup removes cached photos and prevents a late image/binding write',async()=>{
  let resolve!:(v:Uint8Array)=>void;const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const pending=f.api.rememberReleaseCover({id,image:image('one')},'A','Atlas','Blue');
  f.api.clearMusicMetadata();resolve(png());assert.equal(await pending,undefined);assert.equal(f.files.size,0);
  assert.equal(f.api.verifiedReleaseCover('A','Atlas','Blue'),undefined);
});
test('saved verified cover is unavailable to another account and explicit cleanup erases all owned files',async()=>{
  const f=fixture(async()=>png());await f.api.rememberReleaseCover({id,image:image('one')},'A','Atlas','Blue');
  assert.ok(f.api.verifiedReleaseCover('A','Atlas','Blue'));f.switchScope();assert.equal(f.api.verifiedReleaseCover('A','Atlas','Blue'),undefined);
  f.files.set('/cache/unrelated','preserve');f.api.clearMusicMetadata();assert.deepEqual([...f.files.keys()],['/cache/unrelated']);
});
test('shared recording cache coalesces reads and retires results on account changes or sign-out', async () => {
  let calls = 0;
  const f = fixture(async () => png(), async path => {
    assert.equal(path, '/tracks/' + id + '/profile');
    calls++;
    return { source: 'MusicBrainz', url: 'https://musicbrainz.org/recording/' + id, facts: ['2016'] };
  });
  const results = await Promise.all(Array.from({length: 100}, () => f.api.sharedTrackNotes(id)));
  assert.equal(calls, 1);
  assert.ok(results.every(item => item?.facts[0] === '2016'));
  f.switchScope();
  await f.api.sharedTrackNotes(id);
  f.api.clearMusicMetadata();
  await f.api.sharedTrackNotes(id);
  assert.equal(calls, 3);
});

test('a late shared profile cannot cross scopes, a later read can discover newly enriched art', async () => {
  let settle!: (value: unknown) => void;
  const pending = new Promise<unknown>(resolve => { settle = resolve; });
  let calls = 0;
  const row = { id, title: 'Atlas', source: { label: 'MusicBrainz', url: 'https://musicbrainz.org/artist/' + id }, facts: 'Duo' };
  const f = fixture(async () => png(), async () => ++calls === 1 ? pending : { ...row, image: image('live') });
  const read = f.api.sharedArtistProfile(id, 'Atlas');
  f.switchScope();
  settle(row);
  assert.equal(await read, undefined);
  assert.equal((await f.api.sharedArtistProfile(id, 'Atlas'))?.image?.url, image('live').url);
  await f.api.sharedArtistProfile(id, 'Atlas', undefined, true);
  assert.equal(calls, 3);
});

test('structured credits show new facts once and reject untrusted source links', () => {
  const source = { label: 'MusicBrainz', url: 'https://musicbrainz.org/recording/' + id };
  const row = sharedProfiles.readRecording({ source: source.label, url: source.url, facts: ['Rock', '2020'],
    fields: [{ key: 'year', label: 'Year', value: '2020', source },
      { key: 'bad', label: 'Untrusted', value: 'fake', source: { label: 'Unknown', url: 'https://musicbrainz.org.evil.invalid/' } },
      { key: 'label', label: 'Record label', value: 'Atlas', source: { label: 'Apple Music', url: 'https://music.apple.com/us/album/test/123' } }] });
  assert.ok(row);
  assert.deepEqual(sharedProfiles.additionalFields(row, row.facts).map(f => f.value), ['Atlas']);
  assert.deepEqual(sharedProfiles.extraCredits(row, [row.url]).map(f => f.credit.label), ['Apple Music']);
  assert.equal(sharedProfiles.readRecording({source: 'Apple Music', url: 'javascript:alert(1)', facts: ['Fake']}), undefined);
});

test('shared alternate identities are scoped to the exact provider, entity type and ID', () => {
  const album = {title:'Ocean', id:'apple-album-73', facts:'Ambient',source:{label:'Apple Music',url:'https://music.apple.com/us/album/73'}};
  const artist = {title:'Sky', id:'deezer-artist-5', facts:'Pop',source:{label:'Deezer',url:'https://www.deezer.com/artist/5'}};
  assert.equal(sharedProfiles.readProfile(album,'album')?.id,album.id);
  assert.deepEqual(sharedProfiles.readProfile(artist,'artist')?.artistDetails,[]);
  assert.equal(sharedProfiles.readProfile(artist,'album'),undefined);
  for (const id of ['apple-album-74','apple-album-073','deezer-album-73','apple-artist-73'])
    assert.equal(sharedProfiles.readProfile({...album,id},'album'),undefined);
  assert.equal(sharedProfiles.readProfile({...artist,source:{label:'Deezer',url:'https://www.deezer.com.invalid/artist/5'}},'artist'),undefined);
});

test('a fact appears once and credits the other source that confirms it', () => {
  const apple = {label:'Apple Music',url:'https://music.apple.com/us/song/73'};
  const deezer = {label:'Deezer',url:'https://www.deezer.com/track/44'};
  const profile = sharedProfiles.readRecording({source:apple.label,url:apple.url,facts:['2024'],fields:[
    {key:'edition-date',label:'Release date',value:'2024-12-01',source:apple,
      corroboratedBy:[apple,deezer,deezer,{...deezer,url:'https://unknown.invalid/track/44'}]},
  ]})!;
  assert.equal(profile.fields?.length,1);
  assert.deepEqual(profile.fields?.[0]?.corroboratedBy?.map(c => c.url),[deezer.url]);
  assert.deepEqual(sharedProfiles.extraCredits(profile,[apple.url]).map(c => c.role),['Also confirms Release date']);
});
