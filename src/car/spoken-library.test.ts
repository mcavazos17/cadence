import test from 'node:test';
import assert from 'node:assert/strict';
import { carSpokenSelection, spokenRows } from './spoken-library';
import { resumeSpokenSelection } from '../listening/selection';

const book = '00000001-0000-4000-b000-000000000001';
const partA = '00000002-0000-4000-b000-000000000002';
const partB = '00000003-0000-4000-b000-000000000003';

test('a car book selection resumes the saved exact part in the complete ordered book', async () => {
  const read = async (path: string) => {
    assert.equal(path, '/spoken/books/'+book);
    return { id:book,kind:'books',title:'Two chapters',author:'Author',parts:[partA,partB].map((id,i)=>({
      assetId:id,trackId:id,title:'Part '+(i+1),durationMs:60000,chapters:[] })) };
  };
  const selection = await carSpokenSelection(read,'book/'+book);
  const resume = resumeSpokenSelection(selection,{partId:partB,positionMs:23000,completed:false,revision:4,epoch:1});
  assert.deepEqual(resume.entity,{kind:'books',id:book});
  assert.equal(resume.entry.id,partB);
  assert.equal(resume.startSeconds,23);
  assert.deepEqual(resume.parts?.map(p=>p.id),[partB]);
  assert.deepEqual(resume.allParts?.map(p=>p.id),[partA,partB]);
});

test('car RSS episodes retain feed identity and reject an episode from a different feed',async()=>{
  const rows=await spokenRows(async()=>({items:[{id:partA,feedId:book,title:'Episode'}],nextOffset:1}),'feed/'+book,'');
  assert.deepEqual(rows?.map(x=>x.id),['rss/'+book+'/'+partA,'feed/'+book+'?1']);
  const read=async()=>({id:partA,feedId:book,title:'Episode',durationSeconds:12});
  const s=await carSpokenSelection(read,'rss/'+book+'/'+partA);
  assert.deepEqual(s.entity,{kind:'rss',id:partA});
  assert.equal(s.resume,true);
  await assert.rejects(carSpokenSelection(read,'rss/'+partB+'/'+partA));
});

test('an imported episode cannot select a missing part or cross into another show',async()=>{
  const read=async()=>({id:book,kind:'shows',title:'Show',parts:[{assetId:partA,trackId:partB,title:'Part',chapters:[]}]});
  const s=await carSpokenSelection(read,'episode/'+book+'/'+partA);
  assert.deepEqual(s.entity,{kind:'episodes',id:partA});
  assert.equal(s.entry.trackId,partB);
  await assert.rejects(carSpokenSelection(read,'episode/'+book+'/'+partB));
  await assert.rejects(carSpokenSelection(read,'episode/'+partB+'/'+partA));
});
