import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWikidataProfile, matchWikidataArtist, matchWikidataRelease } from './wikidata';
const claim=(value:unknown)=>({rank:'normal',mainsnak:{snaktype:'value',datavalue:{value}}});
const entity=(id:string,name:string,claims:Record<string,unknown>)=>({id,labels:{en:{value:name}},claims});
function fixture(ambiguous=false) {
  const records:Record<string,unknown>={ Q100:entity('Q100','Blue',{P31:[claim({id:'Q482994'})],P175:[claim({id:'Q200'}),...(ambiguous?[claim({id:'Q300'})]:[])]}),
    Q200:entity('Q200','Atlas',{P31:[claim({id:'Q215380'})]}),Q300:entity('Q300','Atlas',{P31:[claim({id:'Q5'})]}) };
  const calls:string[]=[];
  return {records,calls,get:async(url:string)=>{calls.push(url);const u=new URL(url); if(u.searchParams.get('action')==='wbsearchentities')return{search:[{id:'Q100',label:'Blue'}]};
    return{entities:Object.fromEntries((u.searchParams.get('ids')||'').split('|').map(id=>[id,records[id]]))};}};
}
test('Wikidata fallback requires exact known album, musical release type, performer relation and exact artist label',async()=>{
  const f=fixture();assert.equal((await matchWikidataArtist(f.get,'Atlas',['Blue'])).selected?.id,'wd-Q200');
  assert.equal((await matchWikidataArtist(f.get,'Different artist',['Blue'])).selected,undefined);
  assert.equal((await matchWikidataArtist(f.get,'Atlas',['Other album'])).selected,undefined);
  assert.equal((await matchWikidataArtist(f.get,'Atlas',[])).selected,undefined);
  f.records.Q100=entity('Q100','Blue',{P31:[claim({id:'Q11424'})],P175:[claim({id:'Q200'})]});
  assert.equal((await matchWikidataArtist(f.get,'Atlas',['Blue'])).selected,undefined,'a same-titled film is not album evidence');
});
test('same-name performers remain explicit choices and release lookup is tied to selected performer',async()=>{
  const f=fixture(true),result=await matchWikidataArtist(f.get,'Atlas',['Blue']);assert.equal(result.candidates.length,2);assert.equal(result.selected,undefined);
  assert.equal(await matchWikidataRelease(f.get,'Blue','Q200'),'wd-Q100');assert.equal(await matchWikidataRelease(f.get,'Blue','Q999'),undefined);
});
test('fallback retains only the canonical preferred MusicBrainz identity for a previously selected artist',async()=>{
  const f=fixture(),canonical='11111111-1111-4111-8111-111111111111';
  f.records.Q200=entity('Q200','Atlas',{P31:[claim({id:'Q215380'})],P434:[{...claim(canonical),rank:'preferred'},claim('22222222-2222-4222-8222-222222222222')]});
  const result=await matchWikidataArtist(f.get,'Atlas',['Blue']);assert.equal(result.selected?.musicBrainzId,canonical);
});
test('Wikidata profile uses only canonical sitelink with matching encyclopedia entity',async()=>{
  const f=fixture();f.records.Q200={...f.records.Q200 as object,sitelinks:{enwiki:{title:'Atlas (band)'}}};
  const get=async(url:string)=>url.includes('wikipedia.org')?{type:'standard',wikibase_item:'Q999',extract:'Wrong profile',content_urls:{desktop:{page:'https://en.wikipedia.org/wiki/Atlas'}}}:f.get(url);
  const profile=await loadWikidataProfile(get,'artist','wd-Q200');assert.equal(profile.source.url,'https://www.wikidata.org/wiki/Q200');assert.equal(profile.description,undefined);
});
test('confirmed artist details preserve date precision and resolve geographic and genre labels together',async()=>{
  const f=fixture();
  f.records.Q200={...entity('Q200','Atlas',{P740:[claim({id:'Q700'})],P136:[claim({id:'Q800'})],
    P571:[claim({time:'+2001-00-00T00:00:00Z',precision:9})]}),aliases:{en:[{value:'The Atlas Quartet'}]}};
  f.records.Q700=entity('Q700','Port Alder',{}); f.records.Q800=entity('Q800','Ambient',{});
  const profile=await loadWikidataProfile(f.get,'artist','wd-Q200');
  assert.equal(f.calls.length,2);
  assert.deepEqual(Object.fromEntries(profile.artistDetails!.map(({label,value})=>[label,value])),
    {'Also known as':'The Atlas Quartet',Formed:'2001',Genres:'Ambient',Origin:'Port Alder'});
});
