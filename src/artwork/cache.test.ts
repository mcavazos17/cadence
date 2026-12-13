import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

test('protected artwork waits for the completed Expo write before exposing a file or recording its credit', async () => {
  const storage = new Map<string, string | Uint8Array>();
  const directories = new Set<string>();
  const evict = () => { directories.clear(); storage.clear(); };
  let afterWrite: (() => void) | undefined;
  let writes = 0, requests = 0, listings = 0;
  let finishWrite!: () => void;
  let writing!: () => void;
  const started = new Promise<void>(resolve => { writing = resolve; });
  const writeAllowed = new Promise<void>(resolve => { finishWrite = resolve; });
  class Entry {
    uri: string;
    constructor(...path: (string | Entry)[]) { this.uri = path.map(p => typeof p === 'string' ? p : p.uri).join('/'); }
  }
  class Directory extends Entry {
    get exists() { return directories.has(this.uri); }
    create() { directories.add(this.uri); }
    list() { listings++; return []; }
  }
  class File extends Entry {
    get exists() { return storage.has(this.uri); }
    get modificationTime() { return Date.now(); }
    info() { return { size: storage.get(this.uri)?.length ?? 0, modificationTime: this.modificationTime }; }
    textSync() { return storage.get(this.uri); }
    writeSync(value: string | Uint8Array) { storage.set(this.uri, value); }
    async write(value: Uint8Array) {
      ++writes; writing(); await writeAllowed;
      if (!directories.has(this.uri.slice(0,this.uri.lastIndexOf('/')))) throw new Error('No such directory');
      this.writeSync(value);
      const action = afterWrite; afterWrite = undefined; action?.();
    }
    moveSync(to: File) {
      assert.ok(this.exists, 'Cannot move before the async write completes');
      storage.set(to.uri, storage.get(this.uri)!);
      this.delete();
      this.uri = to.uri;
    }
    delete() { storage.delete(this.uri); }
  }
  const credit = { label: 'Original photographer', license: 'CC BY 2.0', url: 'https://commons.wikimedia.org/wiki/File:Photo.jpg' };
  const image = Uint8Array.of(255,216,255,224);
  const noCover = 'fded2c09-0ae9-4d9d-9214-3b4a0cbcb5db';
  const session = { listeningIdentity: { origin: 'https://localhost', serverId: 's', libraryId: 'l', principalId: 'p', deviceSessionId: 'd' }, artwork: async (_kind: string, id: string) => {
    if (id === noCover) return null;
    ++requests; return { bytes: image, credit };
  } };
  const imports: Record<string,unknown> = { 'expo-file-system': { File, Directory, Paths: { cache: 'file:///cache' } }, '../session/native': { session }, './retry': { firstArtworkRetryMs: 20000 }, './credit': {} };
  const module = { exports: {} as typeof import('./cache') };
  const script = ts.transpileModule(readFileSync(new URL('./cache.ts',import.meta.url),'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(script,{module,exports:module.exports,require:(id:string) => { assert.ok(id in imports); return imports[id]; }});
  const api = module.exports, id = '39cbd487-113b-4cd2-a74a-1c235ff421ee';
  let returned = false;
  const scope = api.artworkScope()!;
  const uri = api.fetchArtwork(scope,'albums',id,640).then(value => { returned = true; return value; });
  await started; await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(returned,false);
  assert.equal([...storage.keys()].some(path => path.includes('.cover')),false);
  finishWrite();
  const ready = (await uri)!;
  assert.equal(storage.get(ready),image);
  const cold = { exports: {} as typeof import('./cache') };
  runInNewContext(script, { module: cold, exports: cold.exports, require: (id: string) => imports[id] });
  assert.equal(await cold.exports.fetchArtwork(scope, 'albums', id, 640), ready);
  assert.equal(listings, 0, 'a cold process hits the saved cover without scanning the directory');
  assert.equal(await cold.exports.fetchArtwork(scope, 'tracks', noCover, 128), undefined);
  assert.equal(listings, 0, 'mounting a row without cover art does not index the cache');
  assert.equal(requests, 1);
  assert.deepEqual(JSON.parse(decodeURIComponent(String(storage.get(ready+'.json')))),credit);
  assert.equal(await api.fetchArtwork(scope,'albums',id,640),ready);
  assert.equal(await api.fetchArtwork(scope,'albums',id,320,true),ready,'a car request reuses the phone jacket at its retained size');
  assert.equal(requests,1);
  assert.equal(api.cachedAlbumArtwork(scope,id,128),ready, 'A small player row reuses the visible grid tile');
  const track='2df4b2e3-baed-433f-acd8-4ff57b9bcbff';
  api.rememberTrackAlbum(scope,track,{id,albumId:id,available:true});
  api.rememberTrackAlbum(scope,track,{id:track,albumId:id,available:false});
  api.rememberTrackAlbum('different scope',track,{id:track,albumId:id,available:true});
  assert.equal(api.knownTrackAlbum(scope,track),undefined);
  api.rememberTrackAlbum(scope,track,{id:track,albumId:id,available:true});
  assert.equal(api.knownTrackAlbum(scope,track),id);
  assert.equal(api.knownTrackAlbum('other account',track),undefined);

  evict();
  afterWrite = evict;
  const repaired = (await api.fetchArtwork(scope,'albums',id,640))!;
  assert.notEqual(repaired,ready);
  assert.equal(storage.get(repaired),image);
  assert.deepEqual(JSON.parse(decodeURIComponent(String(storage.get(repaired+'.json')))),credit);
  assert.equal(writes,3,'one initial write and two publication attempts after cache eviction');
  assert.equal(requests,2,'publication retries already authenticated bytes');

  afterWrite = () => { evict(); session.listeningIdentity.principalId = 'another-listener'; };
  assert.equal(await api.fetchArtwork(scope,'albums',track,640),undefined);
  assert.equal(storage.size,0,'an obsolete lease cannot recreate its directory or commit old-scope media');
});
