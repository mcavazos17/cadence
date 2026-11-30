import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpellingLookup, relevance } from './spelling';
import { createMusicBrowse } from './public-music';
import { searchBookEditions } from '../audiobook-requests/search';

test('spelling evidence is bounded to similar words and handles transpositions, accents, and unexpected articles', async () => {
  let calls = 0;
  const suggest = createSpellingLookup(async (raw, init) => {
    calls++;
    const url = new URL(raw);
    assert.equal(url.origin, 'https://en.wikipedia.org');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    const query = url.searchParams.get('srsearch');
    return Response.json({query:{searchinfo:{rewrittenquery:query==='Kany Wset' ? 'Kanye West' : 'Completely Different'},
      search:[{title:'Unrelated Book'}]}});
  });
  assert.equal(await suggest('https://private.invalid/a?token=abc'), undefined);
  assert.equal(calls, 0);
  assert.equal(await suggest('Kany Wset'), 'Kanye West');
  assert.equal(await suggest('Kany Wset'), 'Kanye West');
  assert.equal(calls, 1);
  assert.equal(await suggest('Unknown Title'), undefined);
  assert.equal(relevance('Beyonce', 'Beyoncé'), 4);
  assert.ok(relevance('Wset Kany', 'Kanye West') > 0);
  assert.ok(relevance('Gorilaz', 'Gorillaz') > 0);
  assert.equal(relevance('AC', 'AB'), 0);
});

test('zero music hits can use a corrected title and keep storefront IDs and allowlisted covers', async () => {
  const calls: string[] = [];
  const art = 'https://is1-ssl.mzstatic.com/image/thumb/Music/one/100x100bb.jpg';
  const browse = createMusicBrowse(async raw => {
    const url = new URL(raw);
    if (url.hostname === 'api.deezer.com') {
      return Response.json({ data:[{ title_short:'Heartless' }] });
    }
    const term = url.searchParams.get('term')!;
    calls.push(term);
    const row = {wrapperType:'track',kind:'song',artistName:'Kanye West',trackId:123,trackName:'Heartless',
      collectionId:45,collectionName:'808s & Heartbreak',artworkUrl100:art};
    return Response.json({results:term==='Heartless' ? [row,{...row,trackId:321,artworkUrl100:'https://private.invalid/key'}] : []});
  });
  const page = await browse({term:'Hertless',filter:'song'});
  assert.deepEqual(calls,['Hertless','Heartless']);
  assert.equal(page.matchedTerm,'Heartless');
  assert.deepEqual(page.items.map(i => i.key), ['song:123','song:321']);
  assert.deepEqual(page.items[0]?.artwork, {id:45,url:art});
  assert.equal(page.items[1]?.artwork, undefined);
});

test('an already-relevant music hit ranks ahead of unrelated results without a spelling network call', async () => {
  const browse = createMusicBrowse(async raw => {
    assert.equal(new URL(raw).hostname, 'itunes.apple.com');
    const row = {wrapperType:'artist',artistId:1,artistName:'Unrelated'};
    return Response.json({results:[row,{...row,artistId:2,artistName:'Gorillaz'}]});
  });
  assert.deepEqual((await browse({term:'Gorilaz',filter:'artist'})).items.map(i=>i.id),[2,1]);
});

test('a misspelled audiobook title retries only its search and returns the server edition and its real cursor', async () => {
  const terms: string[] = [];
  const expiresUtc = '2026-11-22T22:00:00Z', expected = {title:'The Complete Sherlock Holmes',candidateId:'server-edition'};
  const page = await searchBookEditions({ search:async term => {
    terms.push(term);
    return {items:term==='Sherlock Holmes' ? [expected] : [], expiresUtc, nextOffset:term==='Sherlock Holmes' ? 20 : undefined};
  }},'Sherlok Holms',new AbortController().signal,async ()=>'Sherlock Holmes',async () => {});
  assert.deepEqual(terms,['Sherlok Holms','Sherlock Holmes']);
  assert.equal(page.matchedTerm,'Sherlock Holmes');
  assert.deepEqual(page.items,[expected]);
  assert.equal(page.nextOffset,20);
  assert.equal(page.expiresUtc,expiresUtc);
});

test('when the search changes during book query pacing no second provider lookup is issued', async () => {
  const controller = new AbortController();
  let calls = 0;
  const response = {items:[], expiresUtc:'2026-11-22T22:00:00Z'};
  const page = await searchBookEditions({search:async () => {calls++;return response;}},'Duen',controller.signal,
    async ()=>'Dune',async ()=>controller.abort());
  assert.equal(calls,1);
  assert.equal(page.matchedTerm,undefined);
});
