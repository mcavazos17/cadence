import test from 'node:test';
import assert from 'node:assert/strict';
import { applePodcastPreview, filterStarterPodcasts, starterPodcasts } from './starter-directory';

test('bundled directory contains unique public TLS feeds with publisher provenance', () => {
  assert.equal(starterPodcasts.length, 9);
  assert.equal(new Set(starterPodcasts.map(entry => entry.id)).size, 9);
  assert.equal(new Set(starterPodcasts.map(entry => entry.feedUrl)).size, 9);
  for (const entry of starterPodcasts) {
    for (const source of [entry.feedUrl, entry.publisherUrl]) {
      const uri = new URL(source);
      assert.equal(uri.protocol, 'https:'); assert.equal(uri.port, ''); assert.equal(uri.username + uri.password + uri.hash, '');
    }
    assert.ok(entry.title && entry.publisher && entry.description);
    if (entry.appleUrl) assert.equal(applePodcastPreview(entry.appleUrl), entry.appleUrl);
  }
});
test('offline filtering matches words across real metadata, respects category, and keeps source immutable', () => {
  assert.equal(filterStarterPodcasts(' NASA spaceflight ')[0]?.id, 'nasa-houston');
  assert.equal(filterStarterPodcasts('économy', 'Business').length, 1);
  assert.equal(filterStarterPodcasts('NASA', 'News').length, 0);
  assert.equal(filterStarterPodcasts('', 'Science').length, 2);
  assert.equal(filterStarterPodcasts('not-a-show').length, 0);
  assert.ok(Object.isFrozen(starterPodcasts) && starterPodcasts.every(Object.isFrozen));
});
test('external previews accept only Apple HTTPS show pages, never arbitrary hosts or schemes', () => {
  assert.ok(applePodcastPreview('https://podcasts.apple.com/us/podcast/a-show/id12345'));
  for (const value of ['http://podcasts.apple.com/us/podcast/a/id1', 'https://podcasts.apple.com.evil.example/us/podcast/a/id1', 'https://user@podcasts.apple.com/us/podcast/a/id1', 'https://podcasts.apple.com:444/us/podcast/a/id1', 'javascript:alert(1)', 'https://podcasts.apple.com/us/podcast/a/id1#x', 'https://podcasts.apple.com/', 'https://podcasts.apple.com/\nus/podcast/a/id1']) assert.equal(applePodcastPreview(value), undefined, value);
});
