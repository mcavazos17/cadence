import assert from 'node:assert/strict';
import test from 'node:test';
import { bookNotes, trackNotes } from './listening-notes';
import { biographyLead } from './provider';

const track = { kind: 'song', wrapperType: 'track', trackName: 'Atlas', artistName: 'Willow', collectionName: 'Field Notes',
  trackTimeMillis: 204000, trackId: 77, trackViewUrl: 'https://music.apple.com/us/album/field-notes/54?i=77',
  primaryGenreName: 'Folk', releaseDate: '2020-01-01', trackNumber: 5, trackExplicitness: 'explicit' };
const book = { wrapperType: 'audiobook', collectionName: 'Field Notes (Unabridged)', artistName: 'A. Reed',
  primaryGenreName: 'Nature', description: '<p>A year in the woods.</p>', collectionViewUrl: 'https://books.apple.com/us/audiobook/field-notes/id12' };
const work = { key: '/works/OL123W', title: 'Field Notes', first_publish_year: 1998, author_name: ['A. Reed'] };

test('track metadata requires the credited artist, recording, album and compatible duration', async () => {
  const get = async () => ({ results: [{ ...track, artistName: 'Different artist' }, { ...track, trackTimeMillis: 330000 }, track] });
  const notes = await trackNotes(get, 'Atlas', 'Willow', 'Field Notes', 205);
  assert.deepEqual(notes?.facts, ['Folk', '2020', 'Track 5', 'Explicit']);
  assert.equal(await trackNotes(get, 'Atlas', 'Willow', 'Field Notes (Live)', 204), undefined);
  assert.equal(await trackNotes(async () => ({ results: [track, { ...track, trackId: 2 }] }), 'Atlas', 'Willow', 'Field Notes'), undefined);
  assert.equal(await trackNotes(async () => ({ results: [{ ...track, trackViewUrl: 'https://unrelated.example/' }] }), 'Atlas', 'Willow', 'Field Notes'), undefined);
});

test('book About merges exact work facts and publisher copy with independent attribution', async () => {
  const get = async (url: string) => url.includes('/search.json') ? { docs: [work], numFound: 1 } :
    url.endsWith('OL123W.json') ? { ...work, subjects: ['Nature', 'Ecology'] } : { results: [book] };
  const result = await bookNotes(get, 'Field Notes', 'A. Reed', true);
  assert.deepEqual(result?.facts, ['First published 1998', 'Nature', 'Ecology']);
  assert.equal(result?.description, 'A year in the woods.');
  assert.equal(result?.source, 'Open Library');
  assert.equal(result?.descriptionSource?.source, 'Apple Books');
  assert.equal((await bookNotes(get, 'Field Notes', 'A. Reed', false))?.description, undefined);
});

test('book provider failures keep local metadata and try an independently verified source', async () => {
  const lookup = async (url: string) => { if (url.includes('openlibrary.org')) throw Error('outage'); return { results: [book] }; };
  assert.equal((await bookNotes(lookup, 'Field Notes', 'A. Reed', true))?.source, 'Apple Books');
  assert.equal(await bookNotes(lookup, 'Field Notes', 'Z. Reed', true), undefined);
  assert.equal(await bookNotes(async () => { throw Error('offline'); }, 'Field Notes', 'A. Reed', true), undefined);
  const duplicate = async (url: string) => url.includes('openlibrary.org') ? { docs: [work, { ...work, key: '/works/OL22W' }], numFound: 2 } : { results: [] };
  assert.equal(await bookNotes(duplicate, 'Field Notes', 'A. Reed', true), undefined);
});

test('a collapsed biography preserves complete lead sentences and initials', () => {
  const lead = 'A. Reed founded the ensemble in Queens in the middle of the previous decade.';
  assert.equal(biographyLead(lead + ' ' + 'Their later recordings drew critical attention '.repeat(7) + '.'), lead);
  assert.equal(biographyLead('A short biography.'), 'A short biography.');
});
