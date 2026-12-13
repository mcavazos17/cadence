import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogMatches, exactMatch, readVideoPage, videoQuery } from './music-sources';

test('MusicBrainz can page past 200 recordings and count skipped catalog rows', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const page = await catalogMatches(async raw => {
    const url = new URL(raw);
    assert.equal(url.pathname,'/ws/2/recording'); assert.equal(url.searchParams.get('offset'),'220');
    assert.equal(url.searchParams.get('query'),'(recording:"Live" OR artist:"Live") AND (recording:"2024" OR artist:"2024")');
    return { offset:220,count:230,recordings:[{title:'invalid'}, {id,title:'Live Demo','artist-credit':[{name:'Singer'}]}] };
  },'track','Live + 2024',220);
  assert.equal(page.nextOffset,222); assert.equal(page.items[0]?.id,id);
  const candidate = {provider:'quarry',candidateId:id,kind:'track',title:'Live Demo',artist:'Singer'} as const;
  assert.equal(exactMatch(page.items[0]!,[candidate]),undefined);
  assert.equal(exactMatch(page.items[0]!,[{...candidate,musicBrainzRecordingId:id}])?.candidateId,id);
});
test('release group lookup uses the upstream count and exact release-group identity', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const page = await catalogMatches(async raw => {
    assert.equal(new URL(raw).pathname,'/ws/2/release-group'); return {count:1,offset:0,'release-groups':[{id,title:'Record'}]};
  },'album','Record',0);
  assert.equal(page.nextOffset,undefined); assert.equal(page.items[0]?.kind,'album');
});
test('YouTube browsing validates each selected identity, omitted count and next page', () => {
  assert.match(videoQuery('tracks','PL1234567890',24),/mode=tracks&q=PL1234567890&offset=24/);
  assert.throws(() => videoQuery('tracks','https://example.com',0));
  const row = {id:'abc01234567',kind:'video',title:'Song A'};
  assert.equal(readVideoPage({items:[row],skipped:1,nextOffset:36},'tracks',24).skipped,1);
  assert.throws(() => readVideoPage({items:[row],nextOffset:24},'tracks',24));
  assert.throws(() => readVideoPage({items:[{...row,id:'bad'}]},'tracks',0));
});
