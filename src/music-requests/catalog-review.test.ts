import test from 'node:test';
import assert from 'node:assert/strict';
import { providerDiscography, recordingChoiceLabel, reviewedCandidates, reviewSearchTerms } from './catalog-review';
import type { MusicCandidate, MusicRequestActions } from './types';
const group='12345678-0000-4000-8000-000000000001', artist='12345678-0000-4000-8000-000000000002';
const candidate:MusicCandidate={provider:'lidarr',kind:'album',candidateId:'x',artist:'Solar Radio',title:'Golden Light',
  musicBrainzArtistId:artist,musicBrainzReleaseGroupId:group};
test('recording choices show a repeated edition once and preserve distinct release details', () => {
  const song = { ...candidate, kind: 'track' as const, title: 'Better Days', artist: 'LAKEY INSPIRED', durationSeconds: 242 };
  assert.equal(recordingChoiceLabel({ ...song, releaseType: 'Live at the Forum', albumTitle: ' Live at the Forum ' }),
    'Better Days · LAKEY INSPIRED · Live at the Forum · 4:02');
  assert.equal(recordingChoiceLabel({ ...song, releaseType: 'Studio version', albumTitle: 'STUDIO   VERSION' }),
    'Better Days · LAKEY INSPIRED · Studio version · 4:02');
  assert.equal(recordingChoiceLabel({ ...song, releaseType: 'Live at the Forum', albumTitle: 'West Coast Sessions', year: 2023 }),
    'Better Days · LAKEY INSPIRED · Live at the Forum · West Coast Sessions · 2023 · 4:02');
  assert.equal(recordingChoiceLabel({ ...song, albumTitle: 'West Coast Sessions' }),
    'Better Days · LAKEY INSPIRED · West Coast Sessions · 4:02');
});
test('release review never expands or requests a namesake artist, different album, or alternate edition',()=>{
  const rows=[candidate,{...candidate,title:'Golden Light (Deluxe)'},{...candidate,artist:'Other Artist'},{...candidate,title:'Somewhere'}];
  assert.deepEqual(reviewedCandidates(rows,{term:'Golden Light',album:'Golden Light - Single',artist:'Solar Radio'}),[candidate]);
  assert.deepEqual(reviewedCandidates(rows,{term:'x',album:'Unrelated',artist:'Solar Radio'}),[]);
});
test('album review normalizes common typography while preserving different recordings and editions', () => {
  const album = {...candidate, artist:'Kanye West',title:'808s and Heartbreak'};
  const review = {term:'808s & Heartbreak',artist:'Kanye West',album:'808s & Heartbreak'};
  assert.deepEqual(reviewedCandidates([album,{...album,title:'808s & Heartbreak (Deluxe)'},{...album,artist:'Kanye West Tribute'}],review),[album]);
  const track = {...album,kind:'track' as const,title:'Heartless',albumTitle:album.title};
  assert.deepEqual(reviewedCandidates([track,{...track,albumTitle:'Live at the Bowl'}],{...review,preferredSong:'Heartless'}),[track]);
  assert.deepEqual(reviewSearchTerms({...review,releaseGroupId:group},'lidarr','album'),['lidarr:'+group]);
  assert.deepEqual(reviewedCandidates([{...album,musicBrainzReleaseGroupId:undefined},{...album,musicBrainzReleaseGroupId:artist},album],{...review,releaseGroupId:group}),[album]);
});
test('provider discography fallback pages by the provider cursor and only exposes its verified artist and release IDs',async()=>{
  let pageOffset:number|undefined;
  const actions={search:async(_provider:string,_kind:string,_term:string,offset:number)=>{pageOffset=offset;return {items:[candidate,
    {...candidate,musicBrainzArtistId:'invalid'},{...candidate,musicBrainzReleaseGroupId:undefined}],nextOffset:40}}} as MusicRequestActions;
  const artists=await providerDiscography(actions,'Solar Radio',undefined,20);
  assert.equal(pageOffset,20); assert.equal(artists.next,40); assert.deepEqual(artists.items.map(x=>x.id),[artist]);
  const releases=await providerDiscography(actions,'Solar Radio',artists.items[0]!.artist,0);
  assert.deepEqual(releases.items.map(x=>x.release?.groupId),[group]);
});
