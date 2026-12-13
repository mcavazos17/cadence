import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleQuery, scheduleHelp, spellingOnly } from './search-help';
import type { IntelligenceApi, QuerySuggestions } from '../session/intelligence';
import { UnifiedSearch, type Providers } from './unified-music';

const wait = () => new Promise(resolve => setTimeout(resolve, 8));
const answer: QuerySuggestions = { model: 'gpt-6-luna', queries: ['Artist', 'artist', 'Artst'] };
const api = (search: IntelligenceApi['search']) => ({ search } as IntelligenceApi);

test('exclude partial, private and pasted link queries before automatic assistance', () => {
  for (const text of [' ', 'aa', 'a b c', '12345', 'me@example.net', 'sk-secret', 'https://music.test',
    'youtu.be/example', 'spotify:track:a', 'www.example.com', 'C:\\Songs', '123456789 Beatles']) {
    assert.equal(eligibleQuery(text), false, text);
  }
  assert.ok(eligibleQuery('Björk'));
});

test('only tight spelling fixes qualify for automatic expansion, never new credits or editions', () => {
  assert.ok(spellingOnly('Arttst', 'Artist'));
  assert.ok(spellingOnly('Radiohaed Creep', 'Radiohead Creep'));
  assert.ok(spellingOnly('Pink Flod', 'Pink Floyd'));
  assert.ok(!spellingOnly('Beyoncé', 'Beyonce'));
  assert.ok(!spellingOnly('Muse', 'Muse Uprising'));
  assert.ok(!spellingOnly('Song 1994', 'Song 1995'));
  assert.ok(!spellingOnly('Album live', 'Album'));
  assert.ok(!spellingOnly('Artist', 'Unrelated'));
});

test('typing cancels scheduled work, late results are ignored, cache is scoped to the session', async () => {
  const calls: string[] = [], results: QuerySuggestions[] = [];
  let signal: AbortSignal | undefined, finish!: (a:QuerySuggestions) => void;
  const session = api(async (term, abort) => {
    calls.push(term);
    if (term === 'Delayed') {
      signal = abort;
      return new Promise(resolve => { finish = resolve; });
    }
    return answer;
  });
  const show = (value: QuerySuggestions) => results.push(value);
  scheduleHelp(session, 'Draft', 40, show)();
  const stop = scheduleHelp(session, 'Delayed', 0, show);
  await wait();
  stop();
  assert.equal(signal?.aborted, true);
  finish(answer);
  scheduleHelp(session, 'Artst', 0, show);
  await wait();
  assert.deepEqual(results, [{ model: 'gpt-6-luna', queries: ['Artist'] }]);
  scheduleHelp(session, 'artst', 0, show);
  await wait();
  assert.equal(results.length, 2);
  const other = api(async term => { calls.push('other ' + term); throw Error('offline'); });
  scheduleHelp(other, 'artst', 0, show);
  await wait();
  assert.deepEqual(results.at(-1), {model:'local', queries:[]});
  assert.deepEqual(calls, ['Delayed', 'Artst', 'other artst']);
});

const none: Providers = {
  apple: async () => ({items:[],fingerprint:''}), artists: async () => ({items:[]}),
  catalog: async () => ({items:[]}), youtube: async () => ({items:[]}),
};
test('weak Find music results expand once, keep the filter and original items, page and undo independently', async () => {
  const calls:string[] = [];
  const model = new UnifiedSearch('Radihod', 'song', {
    ...none,
    apple: async (term, filter, offset) => {
      calls.push([term,filter,offset].join('/'));
      const song = (title:string, id:number) => ({id, key:'song:'+id, kind:'song' as const, title, artist:'Group'});
      return {items: term==='Radihod' ? [song('Original',9)] : offset ?
        [song('Radiohead II',2)] : [song('Radiohead',1),song('Other',3)], fingerprint:String(offset),
        next:term==='Radiohead' && !offset ? 1 : undefined};
    },
    catalog: async (kind,term) => { calls.push(kind+'/'+term); return {items:[]}; },
  }, false, () => {});
  await model.load();
  assert.ok(model.needsHelp());
  await model.includeSpelling('Radiohead');
  await model.includeSpelling('Radiohead');
  assert.deepEqual(model.results().map(r=>r.title), ['Radiohead','Original']);
  await model.load();
  assert.deepEqual(model.results().map(r=>r.title), ['Radiohead','Radiohead II','Original']);
  assert.deepEqual(calls, ['Radihod/song/0','track/Radihod','Radiohead/song/0','track/Radiohead','Radiohead/song/1']);
  model.clearSpelling();
  assert.deepEqual(model.results().map(r=>r.title),['Original']);
  model.cancel();
});

test('an exact hit bypasses the model and cancelling spelling keeps the original feed alive', async () => {
  const strong = new UnifiedSearch('Real Artist', 'artist', {
    ...none, apple: async () => ({items:[{kind:'artist',key:'a',id:1,title:'Real Artist',artist:'Real Artist'}],fingerprint:''}),
  },false,()=>{});
  await strong.load();
  assert.equal(strong.needsHelp(), false);
  let extra:AbortSignal|undefined, original:AbortSignal|undefined;
  const weak = new UnifiedSearch('Arttst','artist',{
    ...none, artists:async (term,_offset,signal)=>{
      if(term==='Arttst') original=signal;
      else {extra=signal;await wait();}
      return {items:[]};
    },
  },false,()=>{});
  await weak.load();
  const loading=weak.includeSpelling('Artist');
  weak.clearSpelling();
  await loading;
  assert.equal(extra?.aborted,true);
  assert.equal(original?.aborted,false);
  assert.ok(!weak.feeds.some(feed=>feed.assisted));
  weak.cancel();
});
