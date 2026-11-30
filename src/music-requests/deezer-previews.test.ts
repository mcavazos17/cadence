import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deezerEditions, deezerSamples } from './deezer-previews';
import { previewEmbedUrl } from './preview-player';
const selected = {kind:'track' as const,artist:'Gorillaz',title:'Feel Good Inc',albumTitle:'Demon Days'};
const row = {id:42,title:'Feel Good Inc.',artist:{name:'Gorillaz'},album:{title:'Demon Days'},preview:'https://cdnt-preview.dzcdn.net/example',readable:true};
test('Deezer returns only the matching recording with an available preview', async () => {
  const result = await deezerEditions(async url => {
    assert.equal(new URL(url).origin,'https://api.deezer.com');
    return new Response(JSON.stringify({data:[row,{...row,id:2,artist:{name:'Cover Band'}},{...row,id:7,readable:false},{...row,id:8,title:'Feel Good Inc. (Live)'}]}));
  },selected);
  assert.equal(result.length,1);
  const list = await deezerSamples(async () => assert.fail('Unexpected fetch'),result[0]!);
  assert.equal(previewEmbedUrl(list.tracks[0]!,'dark'),'https://widget.deezer.com/widget/dark/track/42');
  assert.throws(() => previewEmbedUrl({...list.tracks[0]!,id:-1},'dark'));
});
test('a matched Heartless sample opens only a Deezer widget and never downloads the sample audio', async () => {
  const calls: string[] = [];
  const editions = await deezerEditions(async (url, init) => {
    calls.push(url);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
    return new Response(JSON.stringify({data:[
      {id:130412300,title:'Heartless',artist:{name:'Kanye West'},album:{title:'808s & Heartbreak'},preview:'https://example.test/sample',readable:true},
      {id:2,title:'Heartless',artist:{name:'Cover Band'},album:{title:'808s & Heartbreak'},preview:'https://example.test/sample',readable:true}
    ]}));
  },{kind:'track',artist:'Kanye West',title:'Heartless',albumTitle:'808s & Heartbreak'});
  const listing=await deezerSamples(async () => assert.fail('unexpected second request'),editions[0]!);
  assert.deepEqual(listing.tracks,[{id:130412300,title:'Heartless',artist:'Kanye West'}]);
  assert.equal(previewEmbedUrl(listing.tracks[0]!,'light'),'https://widget.deezer.com/widget/light/track/130412300');
  assert.deepEqual(calls.map(u=>new URL(u).origin),['https://api.deezer.com']);
});
test('album matching accepts storefront single suffixes while retaining live and deluxe qualifiers',async()=>{
  const choices=await deezerEditions(async()=>new Response(JSON.stringify({data:[
    {id:7,title:'Waves',artist:{name:'Orchard'},nb_tracks:2},
    {id:8,title:'Waves (Live)',artist:{name:'Orchard'}},
    {id:9,title:'Waves (Deluxe)',artist:{name:'Orchard'}}
  ]})),{kind:'album',title:'Waves - Single',artist:'Orchard'});
  assert.deepEqual(choices.map(r=>r.id),[7]);
});
