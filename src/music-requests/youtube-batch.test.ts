import assert from 'node:assert/strict';
import test from 'node:test';
import { albumImporter, selectedAlbum, type AlbumImport, type AlbumStore } from './youtube-batch';

function fixture() {
  let saved:AlbumImport|undefined;
  const store:AlbumStore={get:async()=>structuredClone(saved),insert:async j=>{ if(saved) throw Error('occupied');saved=structuredClone(j); },
    update:async j=>{saved=structuredClone(j);},clear:async()=>{saved=undefined;}};
  let n=0;
  const job=selectedAlbum('scope','Demo','Group', ['abc01234567','def01234567','ghi01234567'].map(id=>({id,kind:'video',title:id})),
    new Set(['ghi01234567','abc01234567']),()=>String(++n));
  return {store,job};
}
test('playlist approval stores ordered exact identities before the first import and reuses operations after lost acknowledgement', async()=>{
  const {store,job}=fixture(), calls:{url:string;op:string;track:number}[]=[]; let drop=true;
  const runner=albumImporter(store,async input=>{
    assert.ok(await store.get('scope'));
    calls.push({url:input.url,op:input.operationId,track:input.trackNumber});
    if(input.trackNumber===2 && drop) {drop=false;throw Error('connection closed');}
    return {trackId:'track'+input.trackNumber,assetId:'asset'};
  },()=> 'scope',()=>{});
  assert.equal(calls.length,0);
  await assert.rejects(runner.run('scope',job));
  assert.equal((await store.get('scope'))!.tracks.filter(t=>t.receipt).length,1);
  await runner.run('scope');
  assert.deepEqual(calls.map(c=>c.track),[1,2,2]);assert.equal(calls[1]?.op,calls[2]?.op);
  assert.equal(new URL(calls[2]!.url).searchParams.get('v'),'ghi01234567');
  assert.equal((await store.get('scope'))!.tracks.filter(t=>t.receipt).length,2);
});
test('pausing or changing account finishes just the current import and resume needs an explicit call', async()=>{
  const {store,job}=fixture();let scope='scope',calls=0;
  const runner=albumImporter(store,async()=>{calls++;runner.pause(scope);return {trackId:'t',assetId:'a'};},()=>scope,()=>{});
  await runner.run(scope,job);
  assert.equal(calls,1);scope='other';await assert.rejects(runner.run('scope'));assert.equal(calls,1);
  await assert.rejects(runner.clear('scope',job.id));scope='scope';await runner.clear(scope,job.id);
  assert.equal(await store.get(scope),undefined);assert.equal(calls,1);
});
