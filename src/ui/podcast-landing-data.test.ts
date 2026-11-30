import test from 'node:test';
import assert from 'node:assert/strict';
import { PodcastLandingData } from './podcast-landing-data';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const feedPage = (n: number) => ({ items: Array.from({ length: n }, (_, i) => ({ id: id(i + 1), title: `Show ${i + 1}` })) });
const episodes = (feedId: string, base: number) => ({ items: [1, 2].map(n => ({ id: id(base + n), feedId, title: `Episode ${base + n}`, publishedUtc: `2026-11-${n + 10}T12:00:00Z` })), nextOffset: 2, total: 30 });
test('music-only landing makes zero library requests, and capability configuration is idempotent', async () => {
  const paths: string[] = [], data = new PodcastLandingData(async path => { paths.push(path); return feedPage(0); });
  data.configure(false, false); await tick(); assert.equal(paths.length, 0);
  data.configure(true, false); data.configure(true, false); await tick(); assert.deepEqual(paths, ['/podcasts/feeds']);
  data.clear(); data.configure(true, false); await tick(); assert.equal(paths.length, 2, 'effect cleanup can initialize again');
});
test('subscription and imported lists load independently; one failure cannot hide the other', async () => {
  let rejectFeeds!: () => void;
  const data = new PodcastLandingData(async path => path === '/podcasts/feeds' ? new Promise((_resolve, reject) => { rejectFeeds = () => reject(Error('Offline')); }) : { items: [{ id: id(20), title: 'Owned episode files' }] });
  data.configure(true, true); await tick();
  assert.equal(data.getSnapshot().feeds.loading, true);
  assert.equal(data.getSnapshot().shows.items[0]?.title, 'Owned episode files');
  rejectFeeds(); await tick(); assert.match(data.getSnapshot().feeds.error!, /subscriptions/);
  assert.equal(data.getSnapshot().shows.items.length, 1);
});
test('episode previews request only metadata for four feeds with two in flight, then explicitly page more shows', async () => {
  const paths: string[] = [], pending: (() => void)[] = [];
  let active = 0, peak = 0;
  const data = new PodcastLandingData(async path => {
    paths.push(path); if (path === '/podcasts/feeds') return feedPage(6);
    assert.match(path, /^\/podcasts\/feeds\/[0-9a-f-]+\/episodes\?take=2&offset=0$/);
    const feedId = path.split('/')[3]!, number = Number(feedId.slice(-12)); active++; peak = Math.max(peak, active);
    return new Promise(resolve => pending.push(() => { active--; resolve(episodes(feedId, number * 10)); }));
  });
  data.configure(true, false); await tick(); assert.equal(active, 2); assert.equal(data.getSnapshot().recent.checked, 4);
  pending.splice(0).forEach(resolve => resolve()); await tick(); assert.equal(active, 2);
  assert.equal(data.getSnapshot().recent.items.length, 0, 'new rows appear together in their final order');
  pending.splice(0).forEach(resolve => resolve()); await tick();
  assert.equal(data.getSnapshot().recent.items.length, 8); assert.equal(paths.length, 5); assert.equal(peak, 2);
  assert.equal(data.getSnapshot().recent.loading, false);
  data.moreRecent(); await tick(); assert.equal(active, 2); pending.splice(0).forEach(resolve => resolve()); await tick();
  assert.equal(data.getSnapshot().recent.checked, 6); assert.equal(data.getSnapshot().recent.items.length, 12);
  const before = paths.length; data.moreRecent(); await tick(); assert.equal(paths.length, before);
  assert.ok(paths.every(path => !/identity|stream|download/.test(path)));
});
test('refresh and revisits keep resolved podcasts visible until their replacement batch is ready', async () => {
  const completed: (() => void)[] = [], paths: string[] = [];
  let version = 10;
  const data = new PodcastLandingData(async path => {
    paths.push(path);
    if (path === '/podcasts/feeds') return feedPage(1);
    return new Promise(resolve => completed.push(() => resolve(episodes(id(1), version))));
  });
  data.configure(true, false); await tick(); completed.shift()!(); await tick();
  const first = data.getSnapshot().recent.items;
  data.configure(true, false); await tick();
  assert.equal(paths.length, 2);
  assert.equal(data.getSnapshot().recent.items, first);
  version = 20; await data.refreshFeeds(); await tick();
  assert.equal(data.getSnapshot().feeds.loaded, true);
  assert.deepEqual(data.getSnapshot().recent.items, first);
  completed.shift()!(); await tick();
  assert.deepEqual(data.getSnapshot().recent.items.map(item => item.episode.id), [id(22), id(21)]);
});
test('failed preview retries by feed identity and does not erase successful previews', async () => {
  let failing = true;
  const data = new PodcastLandingData(async path => {
    if (path === '/podcasts/feeds') return feedPage(2);
    const feedId = path.split('/')[3]!; if (feedId === id(1) && failing) throw Error('Unavailable');
    return episodes(feedId, Number(feedId.slice(-12)) * 10);
  });
  data.configure(true, false); await tick(); assert.deepEqual(data.getSnapshot().recent.failed, [id(1)]);
  assert.equal(data.getSnapshot().recent.items.length, 2);
  failing = false; data.retryRecent(); await tick(); assert.equal(data.getSnapshot().recent.items.length, 4);
  assert.deepEqual(data.getSnapshot().recent.failed, []); assert.equal(data.getSnapshot().recent.checked, 2);
});
test('imported paging deduplicates exact IDs and rejects a repeated cursor without losing the first page', async () => {
  const data = new PodcastLandingData(async path => path.includes('after=') ? { items: [{ id: id(20), title: 'Same show' }], nextCursor: id(20) } : { items: [{ id: id(20), title: 'Same show' }], nextCursor: id(20) });
  data.configure(false, true); await tick(); await data.moreShows();
  assert.equal(data.getSnapshot().shows.items.length, 1); assert.match(data.getSnapshot().shows.error!, /imported/);
});
test('stale list and preview responses cannot repopulate a cleared account', async () => {
  let resolveFeeds!: (value: unknown) => void;
  const data = new PodcastLandingData(async () => new Promise(resolve => { resolveFeeds = resolve; }));
  data.configure(true, false); data.clear(); data.configure(false, false); resolveFeeds(feedPage(2)); await tick();
  assert.equal(data.getSnapshot().feeds.items.length, 0); assert.equal(data.getSnapshot().recent.items.length, 0);
  let resolvePreview!: (value: unknown) => void;
  const previews = new PodcastLandingData(async path => path === '/podcasts/feeds' ? feedPage(1) : new Promise(resolve => { resolvePreview = resolve; }));
  previews.configure(true, false); await tick(); previews.clear(); previews.configure(false, false); resolvePreview(episodes(id(1), 10)); await tick();
  assert.equal(previews.getSnapshot().recent.items.length, 0); assert.equal(previews.getSnapshot().recent.loading, false);
});
