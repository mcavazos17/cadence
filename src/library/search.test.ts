import assert from 'node:assert/strict';
import test from 'node:test';
import { groupsFromTracks, rankedLibraryMatches, readSearchPages, savedGroupTracks, searchRecord } from './search';
import type { CatalogEntry } from '../session/catalog';
const id = (n: number) => '10000000-0000-4000-a000-' + String(n).padStart(12,'0');
const songs: CatalogEntry[] = Array.from({length:113},(_,i)=>({kind:'track',id:id(i),title:i===112?'Café Tide':'Night '+i,
  artist:'AC/DC', album:'Blue Shore', available:true}));
test('exact titles outrank artist credits, punctuation and unordered tokens match all songs past row 100', () => {
  const records = [...songs, {kind:'artist',id:id(901),name:'AC/DC',trackCount:113,albumCount:1,available:true} as const,
    {kind:'album',id:id(902),title:'Café Tide',artist:'AC/DC',trackCount:1,available:true} as const].map(searchRecord);
  assert.equal(rankedLibraryMatches(records,'acdc').length, 115);
  assert.equal(rankedLibraryMatches(records,'ac/dc')[0]?.kind, 'artist');
  assert.deepEqual(rankedLibraryMatches(records,'TiDe cafe').map(row => row.id), [id(902),id(112)]);
  assert.deepEqual(rankedLibraryMatches(records,'shore café AC/DC').map(row=>row.id), [id(112)]);
  assert.deepEqual(rankedLibraryMatches(records,' !!! '), []);
});
test('legacy song rows produce locally navigable album and artist groups for offline search', () => {
  const rows=songs.map(searchRecord);
  const groups=groupsFromTracks(rows);
  assert.equal(groups.length,2);
  assert.equal(savedGroupTracks({kind:'album',id:id(333),title:'Blue Shore',artist:'AC/DC',trackCount:113,available:true},rows).length,113);
  assert.equal(savedGroupTracks({kind:'album',id:id(334),title:'Blue Shore',artist:'Different credit',trackCount:1,available:true},rows).length,0);
  for (const group of groups) {
    assert.notEqual(group.kind,'track');
    if(group.kind !== 'track') {
      assert.equal(group.trackCount,113);
      assert.equal(savedGroupTracks(group,rows).length,113);
    }
  }
});
test('artist and album directory follow cursor pages and stop after cancellation or a repeating continuation', async () => {
  for(const kind of ['artists','albums'] as const) {
    const rows = Array.from({length:138},(_,i)=>kind==='artists'?{id:id(i),name:'Artist '+i,trackCount:1,albumCount:1,available:true}:
      {id:id(i),title:'Album '+i,trackCount:1,available:true});
    const calls:string[]=[], seen:CatalogEntry[]=[];
    await readSearchPages({kind},async path=>{
      calls.push(path); const u=new URL(path,'https://qa.invalid'), offset=Number(u.searchParams.get('cursor')||0);
      return {items:rows.slice(offset,offset+100),total:rows.length,nextCursor:offset===0?'100':null};
    },()=>true,page=>seen.push(...page));
    assert.equal(calls.length,2);assert.equal(seen.at(-1)?.id,id(137));
    let current=true;
    await readSearchPages({kind},async()=>{current=false;return {};},()=>current,()=>assert.fail('obsolete page published'));
    await assert.rejects(readSearchPages({kind},async()=>({items:[],total:0,nextCursor:'same'}),()=>true,()=>{}),/repeated/);
  }
});
