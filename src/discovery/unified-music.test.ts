import test from 'node:test';
import assert from 'node:assert/strict';
import { UnifiedSearch, keepVisibleOrder, type Providers } from './unified-music';
import type { PublicMusicItem } from './public-music';
import { MusicQuery } from './music-query';

const apple = (kind: PublicMusicItem['kind'], title: string, id: number): PublicMusicItem => ({
  id,
  key: kind + ':' + id,
  kind,
  title,
  artist: 'Test Band',
  album: 'One',
  year: '2020',
  duration: 181,
});
const base: Providers = {
  apple: async () => ({ items: [], fingerprint: '' }),
  artists: async () => ({ items: [] }),
  catalog: async () => ({ items: [] }),
  youtube: async () => ({ items: [] }),
};
test('one ranked list independently interleaves all three providers and preserves exact upload IDs', async () => {
  const model = new UnifiedSearch(
    'Northern Lights',
    'all',
    {
      ...base,
      apple: async () => ({
        items: [apple('song', 'Other', 3), apple('song', 'Northern Lights', 7)],
        fingerprint: 'a',
      }),
      catalog: async (kind) => ({
        items: kind === 'album' ? [{ id: 'mb1', kind, title: 'Northern Lights', artist: 'Band' }] : [],
      }),
      youtube: async (mode) => ({
        items:
          mode === 'videos'
            ? ['abc01234567', 'def01234567'].map((id) => ({
                id,
                kind: 'video',
                title: 'Northern Lights',
                channel: 'Band',
              }))
            : [],
      }),
    },
    true,
    () => {},
  );
  await model.load();
  const rows = model.results();
  assert.equal(rows.at(-1)?.title, 'Other');
  assert.deepEqual(
    new Set(rows.slice(0, -1).map((r) => r.alternatives[0]!.source)),
    new Set(['Apple Music', 'MusicBrainz', 'YouTube']),
  );
  assert.equal(rows.filter((r) => r.lane === 'videos').length, 2);
  assert.deepEqual(
    rows.filter((r) => r.lane === 'videos').map((r) => r.id),
    ['video/abc01234567', 'video/def01234567'],
  );
});
test('cross-catalog album and song matches retain source identities while other editions stay separate', async () => {
  const model = new UnifiedSearch(
    'One',
    'all',
    {
      ...base,
      apple: async () => ({ items: [apple('album', 'One', 2), apple('song', 'Intro', 8)], fingerprint: 'a' }),
      catalog: async (kind) => ({
        items:
          kind === 'track'
            ? [
                {
                  id: 'mb-track',
                  kind,
                  title: 'Intro',
                  artist: 'Test Band',
                  album: 'One',
                  durationSeconds: 181,
                },
              ]
            : [
                { id: 'mb-1', kind, title: 'One', artist: 'Test Band', year: '2020' },
                { id: 'mb-2', kind, title: 'One', artist: 'Test Band', year: '1999' },
              ],
      }),
    },
    true,
    () => {},
  );
  await model.load();
  const rows = model.results();
  assert.equal(rows.length, 3);
  assert.equal(rows.filter((r) => r.alternatives.length === 2).length, 2);
  assert.equal(model.results().filter((r) => r.alternatives.length === 2).length, 2);
  assert.equal(rows.find((r) => r.year === '1999')?.alternatives.length, 1);
});
test('one unavailable source preserves results, retries only failed lanes, and continues independent cursors', async () => {
  const calls: string[] = [];
  let fail = true;
  const model = new UnifiedSearch(
    'band',
    'song',
    {
      ...base,
      apple: async (_t, _f, o) => {
        calls.push('a' + o);
        return { items: [apple('song', 'Band', 1)], fingerprint: 'a' + o, next: o === 0 ? 24 : undefined };
      },
      catalog: async (_k, _t, o) => {
        calls.push('m' + o);
        if (fail) throw Error('busy');
        return { items: [], nextOffset: o === 0 ? 20 : undefined };
      },
      youtube: async (_m, _q, o) => {
        calls.push('y' + o);
        return { items: [], nextOffset: o === 0 ? 12 : undefined };
      },
    },
    true,
    () => {},
  );
  await model.load();
  assert.equal(model.results().length, 1);
  assert.equal(model.feeds.find((f) => f.key === 'songs')!.error, true);
  fail = false;
  await model.load(true);
  assert.deepEqual(calls, ['a0', 'm0', 'y0', 'm0']);
  await model.load();
  assert.deepEqual(calls.slice(-3), ['a24', 'm20', 'y12']);
  assert.equal(model.results().length, 1);
});
test('artists and albums filters select real matching entity lanes without treating uploader text as an artist', async () => {
  for (const [filter, expected] of [
    ['artist', ['apple', 'artists']],
    ['album', ['apple', 'albums', 'playlists']],
    ['song', ['apple', 'songs', 'videos']],
  ] as const) {
    const model = new UnifiedSearch('one', filter, base, true, () => {});
    assert.deepEqual(
      model.feeds.map((f) => f.key),
      expected,
    );
  }
  assert.deepEqual(
    new UnifiedSearch('one', 'album', base, false, () => {}).feeds.map((f) => f.key),
    ['apple', 'albums'],
  );
});
test('slow cancelled providers cannot publish stale rows or start another page', async () => {
  let finish!: (v: { items: PublicMusicItem[]; fingerprint: string }) => void,
    signal: AbortSignal | undefined;
  const model = new UnifiedSearch(
    'old',
    'artist',
    {
      ...base,
      apple: async (_q, _f, _o, s) => {
        signal = s;
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    },
    false,
    () => {},
  );
  const running = model.load();
  model.cancel();
  assert.equal(signal!.aborted, true);
  finish({ items: [apple('artist', 'Old', 1)], fingerprint: 'old' });
  await running;
  assert.deepEqual(model.results(), []);
  await model.load();
  assert.deepEqual(model.results(), []);
});
test('fast providers publish while another provider is still waiting', async () => {
  let finish!: () => void,
    published = 0;
  const model = new UnifiedSearch(
    'band',
    'song',
    {
      ...base,
      apple: async () => ({ items: [apple('song', 'Band', 1)], fingerprint: 'a' }),
      youtube: async () => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return { items: [] };
      },
    },
    true,
    () => {
      published++;
    },
  );
  const load = model.load();
  await Promise.resolve();
  assert.equal(model.results()[0]?.title, 'Band');
  assert.ok(published > 0);
  finish();
  await load;
});

test('slow cross-provider matches update existing scrolled rows without replacing the identity under the listener', async () => {
  let resolveApple!: (value: Awaited<ReturnType<Providers['apple']>>) => void;
  const model = new UnifiedSearch(
    'One',
    'album',
    {
      ...base,
      apple: () =>
        new Promise((resolve) => {
          resolveApple = resolve;
        }),
      catalog: async () => ({
        items: [{ id: 'mb-one', kind: 'album', title: 'One', artist: 'Test Band', year: '2020' }],
      }),
    },
    true,
    () => {},
  );
  const request = model.load();
  await Promise.resolve();
  const visible = model.results();
  assert.equal(visible.length, 1);
  resolveApple({ items: [apple('album', 'One', 2), apple('album', 'Another', 3)], fingerprint: 'a' });
  await request;
  const ranked = model.results();
  const pinned = keepVisibleOrder(ranked, visible);
  assert.equal(pinned[0]?.key, visible[0]?.key);
  assert.equal(pinned[0]?.alternatives.length, 2);
  assert.equal(pinned[1]?.title, 'Another');
  assert.equal(keepVisibleOrder(ranked, pinned)[0]?.key, visible[0]?.key);
});
test('Apple literal and spelling continuations may advance independently', async () => {
  const model = new UnifiedSearch(
    'Tide',
    'album',
    {
      ...base,
      apple: async (_t, _f, offset) => {
        switch (offset) {
          case 0:
            return { items: [], fingerprint: 'a', next: 24, directNext: 24, suggestedNext: 12 };
          case 24:
            return { items: [], fingerprint: 'b', next: 12, suggestedNext: 12 };
          default:
            return { items: [apple('album', 'Tide', 9)], fingerprint: 'c' };
        }
      },
    },
    false,
    () => {},
  );
  await model.load();
  await model.load();
  await model.load();
  assert.equal(model.results()[0]?.title, 'Tide');
  assert.equal(model.feeds[0]?.error, false);
});

test('two misspellings and a partial artist rank by title and credit, with short names and years kept precise', () => {
  const q = new MusicQuery('karmnja resurection');
  const result = q.match('Resurrection (Live)', 'Karmanjakah');
  assert.equal(result.correction, 'karmanjakah resurrection');
  assert.ok(result.score > q.match('Resurrection', 'Unrelated').score);
  assert.ok(new MusicQuery('karmanjakah resurrection').match('Resurrection', 'Karmanjakah').score > result.score);
  assert.equal(new MusicQuery('U2 2024').match('U3 2025').score, 0);
  assert.deepEqual(new MusicQuery('Karmnja – Resurection').fragments(), ['resurection','karmnja']);
});

test('a YouTube-only upload is recovered from a weak query, preserves both cursors and uses the returned upload ID', async () => {
  const literal = 'karmnja resurection', corrected = 'karmanjakah resurrection';
  const upload = {kind:'video' as const, title:'Resurrection (rehearsal)', channel:'Karmanjakah', id:'abc01234567'};
  const other = {...upload, id:'def01234567', title:'Cooking', channel:'Kitchen'};
  const later = {...upload, id:'ghi01234567'};
  const literalOnly = {...other, id:'jkl01234567'};
  const calls: string[] = [];
  const model = new UnifiedSearch(literal, 'song', {
    ...base, youtube: async (_mode, term, offset) => {
      calls.push(term + '/' + offset);
      if (term === literal) return offset ? {items:[literalOnly]} : {items:[],nextOffset:12};
      if (term === 'resurection') return offset ? {items:[other]} : {items:[other,upload], nextOffset:12};
      if (term === corrected) return offset ? {items:[later]} : {items:[upload],nextOffset:12};
      throw Error('Unexpected probe');
    }
  }, true, () => {});
  await model.load();
  assert.deepEqual(calls, [literal+'/0', 'resurection/0', corrected+'/0']);
  assert.deepEqual(model.results().map(r=>r.alternatives[0]), [{source:'YouTube',item:upload}]);
  await model.load();
  assert.deepEqual(calls.slice(3), [literal+'/12','resurection/12',corrected+'/12']);
  assert.deepEqual(new Set(model.results().map(r=>r.id)), new Set([upload,later,literalOnly].map(row=>'video/'+row.id)));
});

test('catalog evidence expands playlists; a failed corrected query retries independently and preserves the literal result',async()=>{
  const term='raidohead karna police', calls:string[]=[];
  const slow = Promise.withResolvers<{items:PublicMusicItem[]; fingerprint:string}>();
  const unrelated={kind:'playlist' as const,id:'PL123456789012',title:'Other'};
  const wanted={...unrelated,id:'PL098765432109',title:'Karma Police',channel:'Radiohead'};
  let fail=true;
  const model=new UnifiedSearch(term,'album',{...base, apple:()=>slow.promise, youtube:async (mode,q)=>{
    assert.equal(mode,'playlists');
    calls.push(q);
    if(q===term)return {items:[unrelated]};
    if(q==='radiohead karma police') { if(fail) throw Error('busy'); return {items:[wanted]}; }
    return {items:[]};
  }},true,()=>{});
  const running=model.load();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(model.results().some(r=>r.title==='Other'));
  slow.resolve({items:[{...apple('album','Karma Police',7),artist:'Radiohead'}],fingerprint:'a'});
  await running;
  assert.equal(calls.filter(q=>q==='radiohead karma police').length,1);
  assert.equal(model.feeds.filter(f=>f.error).length,1);
  const before=calls.length;
  fail=false;
  await model.load(true);
  assert.deepEqual(calls.slice(before),['radiohead karma police']);
  assert.deepEqual(new Set(model.results().filter(r=>r.lane==='playlists').map(r=>r.id)),
    new Set(['playlist/'+unrelated.id,'playlist/'+wanted.id]));
});

test('cancelling an alternate lookup stops subsequent probes and publication',async()=>{
  const waiting=Promise.withResolvers<{items: []}>();
  const started=Promise.withResolvers<void>();
  const calls:string[]=[];
  const model=new UnifiedSearch('stragners metllica','song',{...base,youtube:async (_m,q,_o,signal)=>{
    calls.push(q);
    if(calls.length===1)return {items:[]};
    started.resolve();
    await waiting.promise;
    assert.equal(signal.aborted,true);
    return {items:[{kind:'video',id:'abc01234567',title:'Strangers',channel:'Metallica'}]};
  }},true,()=>{});
  const loading=model.load();
  await started.promise;
  model.cancel();
  waiting.resolve({items:[]});
  await loading;
  assert.equal(calls.length,2);
  assert.deepEqual(model.results(),[]);
});

test('empty fragment pages stop after two probes and an exact literal match skips probes entirely', async()=>{
  const calls:string[]=[];
  const model=new UnifiedSearch('radiohead karma police','song',{...base,youtube:async (_m,q)=>{
    calls.push(q);return {items:[{kind:'video',id:'abc01234567',title:'Unrelated'}]};
  }},true,()=>{});
  await model.load();
  await model.load();
  assert.equal(calls.length,3);
  assert.equal(model.results().length,1);
  calls.length=0;
  const exact=new UnifiedSearch('radiohead karma police','song',{...base,youtube:async (_m,q)=>{
    calls.push(q);return {items:[{kind:'video',id:'abc01234567',title:'Karma Police',channel:'Radiohead'}]};
  }},true,()=>{});
  await exact.load();
  assert.deepEqual(calls,['radiohead karma police']);
});

test('matching channel breaks a title tie without merging or hiding the other upload',async()=>{
  const artist={kind:'video' as const,id:'abc01234567',title:'Blue Harbor - Winter',channel:'Blue Harbor - Topic'};
  const repost={...artist,id:'def01234567',channel:'Lyrics'};
  const search=new UnifiedSearch('blue harbr wnter','song',{
    ...base,youtube:async()=>({items:[repost,artist]})
  },true,()=>{});
  await search.load();
  assert.deepEqual(search.results().map(row=>row.alternatives),[
    [{source:'YouTube',item:artist}],[{source:'YouTube',item:repost}]
  ]);
});

test('misspelled artist and track rank above results matching only the artist or the track', async()=>{
  const wanted={kind:'video' as const,id:'abc01234567',title:'Heartless (Live)',channel:'Kanye West'};
  const artistOnly={...wanted,id:'def01234567',title:'Stronger'};
  const titleOnly={...wanted,id:'ghi01234567',channel:'Unrelated'};
  const model=new UnifiedSearch('kany wset hertless','song',{
    ...base,youtube:async()=>({items:[artistOnly,titleOnly,wanted]})
  },true,()=>{});
  await model.load();
  assert.deepEqual(model.results()[0]?.alternatives,[{source:'YouTube',item:wanted}]);
  assert.equal(model.results().length,3);
});
