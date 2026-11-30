import assert from 'node:assert/strict';
import test from 'node:test';
import { CarLibrary } from './library';
import type { SessionClient } from '../session/client';
import { emptyDownloads } from '../offline/model';

const one = '10000000-0000-4000-8000-000000000001';
const two = '10000000-0000-4000-8000-000000000002';
const asset = '20000000-0000-4000-8000-000000000001';
function fixture() {
  const calls: string[] = [];
  const tracks = [one,two].map((id,index) => ({id,title:'Song '+index,artist:'Performer',available:true}));
  const api = { listeningIdentity: {origin:'https://test.invalid',serverId:one,libraryId:one,principalId:'owner',deviceSessionId:one},
    capabilities:['music-collections','spotify-discovery'], requestCatalog:async (path: string) => {
      calls.push(path);
      if (path === '/tracks/'+two) return tracks[1];
      return {items:tracks,total:3,nextCursor:'opaque+after/value'};
    }, discoveryPlaylistTracks:async () => ({items:[{key:'1',title:'Exact',artist:'Performer',trackId:one,assetId:asset,status:'matched'},
      {key:'2',title:'Missing',artist:'Performer',status:'missing'}]}) };
  const browser = new CarLibrary(api as unknown as SessionClient,async()=>emptyDownloads);
  return {browser,calls,api};
}

test('car root and downloaded music remain browsable without a network call', async () => {
  const {browser,calls} = fixture();
  assert.deepEqual((await browser.browse('root')).map(x=>x.id), ['library','playlists','downloads','queue']);
  assert.deepEqual(await browser.browse('downloads'), []);
  assert.equal(calls.length,0);
});

test('car folders keep opaque cursors intact and selected songs retain the browsed queue order', async () => {
  const {browser,calls} = fixture();
  const items = await browser.browse('album/'+one);
  assert.deepEqual(items.slice(0,2).map(x=>x.id), ['song/'+one,'song/'+two]);
  await browser.browse(items.at(-1)!.id);
  assert.equal(new URL(calls[1]!, 'https://test.invalid').searchParams.get('cursor'),'opaque+after/value');
  const selection = await browser.selection(items[1]!.id);
  assert.equal(selection.index,1);
  assert.deepEqual(selection.queue.map(x=>x.id), [one,two]);
});
test('switching accounts invalidates cached display data and selection rejects unrecognized media IDs', async () => {
  const {browser,api,calls} = fixture();
  await browser.search('Song');
  api.listeningIdentity.libraryId = two;
  const selection = await browser.selection('song/'+two);
  assert.deepEqual(selection.queue.map(x=>x.id),[two]);
  assert.equal(calls.at(-1),'/tracks/'+two);
  await assert.rejects(browser.selection('https://test.invalid/track'));
});
test('car imported playlists retain exact playable assets and hide missing recordings', async () => {
  const {browser} = fixture();
  const rows = await browser.browse('spotify/'+'a'.repeat(64));
  assert.equal(rows.length,1);
  assert.deepEqual((await browser.selection(rows[0]!.id)).queue[0]!.catalogSource,{trackId:one,assetId:asset});
});
