import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intelligence } from './intelligence';

const track = { id: '11111111-1111-4111-8111-111111111111', title: 'Light', artist: 'Band', album: null, durationMs: 203000 };
const other = { ...track, id: '22222222-2222-4222-8222-222222222222', album: 'Moon' };
const group = { tracks: [track, other], reason: 'Same duration and artist' };

test('comparison preserves provenance, cautions and separate library copies', async () => {
  const response = { model: 'gpt-6.2-sol', summary: 'Compare editions', signals: ['Same artist', 'Similar title'],
    cautions: ['Different album'], fields: [{ name: 'Album', current: null, suggested: 'Moon', source: 'Credits' }],
    duplicates: [other] };
  const signal = new AbortController().signal;
  const api = intelligence(async (path, init) => {
    assert.equal(path, '/intelligence/tracks/' + track.id);
    assert.equal(init.signal, signal);
    assert.equal(init.body, '{}');
    return response;
  });
  assert.deepEqual(await api.track(track.id, signal), response);
  await assert.rejects(api.track('../bad'));
  response.model = 'unexpected';
  await assert.rejects(api.track(track.id, signal));
});

test('duplicate pages cannot repeat the cursor, repeat one recording or include malformed IDs', async () => {
  const page = { groups: [group], nextAfter: 80 };
  const api = intelligence(async (path, init) => {
    assert.equal(path, '/intelligence/duplicates?take=40&after=40');
    assert.equal(init.body, undefined);
    return page;
  });
  assert.deepEqual(await api.duplicates(40), page);
  page.groups = [{ ...group, tracks: [track, track] }];
  await assert.rejects(api.duplicates(40));
  page.groups = [{ ...group, tracks: [track, { ...other, id: 'bad' }] }];
  await assert.rejects(api.duplicates(40));
  page.groups = [group];
  page.nextAfter = 40;
  await assert.rejects(api.duplicates(40));
});

test('unsafe inputs never reach the server and suggestions cannot become links', async () => {
  let count = 0;
  const response = { model: 'local', queries: ['Band', 'Band Moon', 'Band Moon'] };
  const api = intelligence(async () => { count++; return response; });
  for (const term of [' x ', 'a'.repeat(161), 'https://example.org', 'name@example.org', 'spotify:track:abcd', 'Bearer sample']) {
    await assert.rejects(api.search(term));
  }
  await assert.rejects(api.review('bad', 1));
  await assert.rejects(api.review('abcdefghijklmnopqrstuv', -1));
  assert.equal(count, 0);
  assert.deepEqual((await api.search('Band')).queries, ['Band Moon']);
  response.queries = ['https://example.org'];
  await assert.rejects(api.search('Band'));
});
