import test from 'node:test';
import assert from 'node:assert/strict';
import { splitYouTubeTitle, youtubePreviewDocument, youtubeTitleTag, youtubeVideoId } from './youtube';

test('separate edition fields round-trip stacked version tags without changing the recording title', () => {
  const original = 'Too Much Money In Here (Unreleased) [EXTENDED]';
  const tags = splitYouTubeTitle(original, 'Unreleased');
  assert.equal(tags.title, 'Too Much Money In Here');
  assert.equal(tags.version, 'Unreleased · EXTENDED');
  assert.equal(youtubeTitleTag(tags.title, tags.version, tags), original);
  assert.equal(youtubeTitleTag('Renamed', tags.version, tags), 'Renamed (Unreleased) [EXTENDED]');
  assert.equal(youtubeTitleTag(tags.title, 'Live', tags), 'Too Much Money In Here (Live)');
  assert.equal(youtubeTitleTag(tags.title, '', tags), 'Too Much Money In Here');
  assert.equal(splitYouTubeTitle('Song (Part Two)').title, 'Song (Part Two)');
});

test('preview preserves the exact shared recording ID across supported YouTube share formats', () => {
  const id = 'M7lc1UVf-VE';
  for (const link of [
    'https://youtu.be/' + id + '?si=abc',
    'https://www.youtube.com/watch?v=' + id,
    'https://m.youtube.com/shorts/' + id,
    'https://music.youtube.com/watch?v=' + id,
    'https://youtube.com/live/' + id,
  ])
    assert.equal(youtubeVideoId(link), id);
  for (const link of [
    'https://youtube.com.evil.test/watch?v=' + id,
    'https://youtu.be@evil.test/' + id,
    'http://youtube.com/watch?v=' + id,
    'https://youtube.com:8443/watch?v=' + id,
    'https://youtu.be/a%22script123',
    'https://x@youtube.com/watch?v=' + id,
    'https://example.com/' + id,
    'https://youtu.be/' + id + '/more',
  ])
    assert.equal(youtubeVideoId(link), undefined);
});

test('official embedded player receives the package referrer and a validated video ID', () => {
  assert.equal(youtubePreviewDocument('M7lc1UVf-VE', undefined), undefined);
  assert.equal(youtubePreviewDocument('M7lc1UVf-VE', 'bad/name'), undefined);
  assert.equal(youtubePreviewDocument('"><script>', 'com.cadence.mobile'), undefined);
  const doc = youtubePreviewDocument('M7lc1UVf-VE', 'com.cadence.mobile')!;
  assert.equal(doc.source.baseUrl, 'https://com.cadence.mobile/');
  assert.ok(doc.source.html.includes('https://www.youtube.com/embed/M7lc1UVf-VE?'));
  assert.ok(doc.source.html.includes('controls=1'));
  assert.ok(doc.source.html.includes(encodeURIComponent(doc.origin)));
});
