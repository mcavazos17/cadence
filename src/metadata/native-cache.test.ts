import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as provider from './provider';
import * as raster from './raster';
import * as verified from './verified-release';
import * as notes from './listening-notes';
const id='11111111-1111-4111-8111-111111111111';
function png(){const data=new Uint8Array(24),v=new DataView(data.buffer);v.setUint32(0,0x89504e47);v.setUint32(4,0x0d0a1a0a);v.setUint32(12,0x49484452);v.setUint32(16,1);v.setUint32(20,1);return data;}
function fixture(read:()=>Promise<Uint8Array>) {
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
  const imports:Record<string,unknown>={'../session/native':{session:{requestCatalog:async()=>undefined}},'expo/fetch':{fetch:()=>{}},'expo-file-system':{File,Directory,Paths:{cache:'/cache'}},'../artwork/cache':{artworkScope:()=>scope},'./transport':{createMetadataTransport:()=>async()=>({}),publicBytes:read},'./provider':provider,'./wikidata':{},'./cover-events':{changedVerifiedCovers:()=>{}},'./verified-release':verified,'./raster':raster,'./listening-notes':notes};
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
