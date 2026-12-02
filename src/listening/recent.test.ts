import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';
import { bookTimings } from './book-timeline';
import { RecentPlaybackObserver, mergeRecentListens, recentFrom, resumeRecentSpoken, withMatchingDownload, type RecentListen } from './recent';
import { resumeSpokenSelection } from './selection';
import { rankResumeBooks } from '../ui/spoken-presentation';
import type { SpokenSelection } from '../session/spoken';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const bookId = id(20);
const parts = [
  { id: id(1), kind: 'part' as const, title: 'Part one', durationSeconds: 100 },
  { id: id(2), kind: 'part' as const, title: 'Part two', durationSeconds: 200,
    chapters: [{ title: 'Second chapter', startSeconds: 0 }, { title: 'Third chapter', startSeconds: 25 }] },
];
const selection: SpokenSelection = { entry: parts[0]!, allParts: parts, mediaKind: 'audiobook', collectionTitle: 'Morning Star',
  completeBook: true, resume: true, startSeconds: 0 };
const timings = bookTimings(selection);
const queue = parts.map(part => ({ id: part.id, mediaKind: 'audiobook' as const, artworkRef: { kind: 'books' as const, id: bookId },
  albumTitle: 'Morning Star', title: part.title, bookTiming: timings.get(part.id) }));
const song: QueueItem = { id: id(3), mediaKind: 'music', title: 'Tongue' };

test('only advancing playback promotes a listen, and offline chapters form one book across a later song', () => {
  let time = 100;
  const observed: RecentListen[] = [];
  const recorder = new RecentPlaybackObserver(() => ++time, row => observed.push(row));
  const tick = (queue: QueueItem[], index: number, positionSeconds: number, status: PlaybackSnapshot['status']) =>
    recorder.observe({ queue, index, positionSeconds, status, durationSeconds: 200 });
  tick(queue, 0, 0, 'loading'); tick(queue, 0, 65, 'paused'); tick(queue, 0, 65, 'playing');
  assert.equal(observed.length, 0);
  tick(queue, 0, 65.25, 'playing');
  const offline = [{ ...queue[1]!, downloadId: 'f'.repeat(64) }];
  tick(offline, 0, 32, 'loading'); tick(offline, 0, 32, 'playing'); tick(offline, 0, 32.25, 'playing');
  const music = [song];
  tick(music, 0, 0, 'paused'); tick(music, 0, 0, 'playing'); tick(music, 0, 0.3, 'playing');
  assert.deepEqual(observed.map(row => row.id), [bookId, bookId, song.id]);
  const recent = mergeRecentListens(observed, []);
  assert.deepEqual(recent.map(row => row.title), ['Tongue', 'Morning Star']);
  assert.equal(recent[1]?.downloadId, offline[0]!.downloadId);
  assert.equal(recent[1]?.chapterLabel, 'Chapter 3 of 3');
  assert.equal(recent[1]?.fraction, 132.25 / 300);
  const catalog = Array.from({ length: 10 }, (_, i) => ({ id: id(50+i), kind: 'book' as const, title: 'Catalog book ' + i }));
  assert.equal(rankResumeBooks(catalog, recent, true)[0]?.id, bookId, 'played book can be beyond the first catalog page');
  assert.equal(rankResumeBooks([...catalog, {id:bookId, kind:'book', title:'Updated catalog title'}], recent, false)[0]?.title, 'Updated catalog title');
  assert.equal(rankResumeBooks(catalog, recent, false).some(book => book.id === bookId), false, 'fully loaded catalog excludes a removed book');
});

test('imported and RSS episodes with the same presentation retain exact resume routing; server history sorts by event time', async () => {
  const samples = ['estimate', 'exact'].map((durationKind, index) => recentFrom({ id:id(8 + index), mediaKind:'podcast',
    durationKind:durationKind as QueueItem['durationKind'], title:'An episode', albumTitle:'My show' }, 44, 900 + index)!);
  const rows = mergeRecentListens(samples, [{ ...song, playedAt: 850 }]);
  assert.deepEqual(rows.map(row => row.progressKind), ['episodes','rss',undefined]);
  for (const item of samples) {
    const resumed = await resumeRecentSpoken(item, async () => { throw Error('unexpected catalog lookup'); });
    assert.equal(resumed.entity?.id, item.id); assert.equal(resumed.entry.kind, item.progressKind === 'rss' ? 'episode' : 'part');
    assert.equal(resumed.startSeconds, 44);
  }
  assert.equal(recentFrom({ id:id(10), title:'Unlinked old file', mediaKind:'audiobook' }, 20, 901), undefined);
});

test('Home uses fresh book metadata and honors the journal when it contains a rewind or completion', async () => {
  const recent = recentFrom(queue[1]!, 80, 1000)!;
  const resumed = await resumeRecentSpoken(recent, async path => {
    assert.equal(path, '/spoken/books/' + bookId);
    return {kind:'books',id:bookId,title:'Morning Star', parts:parts.map(part => ({assetId:part.id,title:part.title,durationMs:part.durationSeconds*1000,chapters:[]}))};
  });
  assert.equal(resumed.entry.id, parts[1]!.id); assert.equal(resumed.startSeconds, 80);
  const point = { revision:8,epoch:2,partId:parts[0]!.id,positionMs:10000,completed:false };
  const rewind = resumeSpokenSelection(resumed, point);
  assert.equal(rewind.entry.id, parts[0]!.id); assert.equal(rewind.startSeconds, 10);
  const replay = resumeSpokenSelection(resumed, { ...point, completed:true });
  assert.equal(replay.entry.id, parts[0]!.id); assert.equal(replay.startSeconds, 0);
});

test('the first advancing sample can be a sub-second pause; a seek on a dormant queue is not a play', () => {
  const observed: RecentListen[] = [], recorder = new RecentPlaybackObserver(() => 100, row => observed.push(row));
  const local = [{ ...queue[1]!, artworkRef:undefined, downloadId:'a'.repeat(64) }];
  const tick = (status: PlaybackSnapshot['status'], positionSeconds: number) => recorder.observe({
    queue:local, index:0, positionSeconds, durationSeconds:200, status,
  });
  tick('paused', 0); tick('playing', 100); tick('paused', 100);
  assert.equal(observed.length, 0);
  tick('playing', 100); tick('paused', 100.12);
  assert.equal(observed.length, 1); assert.equal(observed[0]!.id, local[0]!.id);
  assert.equal(observed[0]!.progressKind, undefined); assert.equal(observed[0]!.downloadId, 'a'.repeat(64));
});
test('online replays retain the private download key only for the same exact audio', () => {
  const downloadId = 'c'.repeat(64);
  const firstPart = recentFrom(queue[0]!, 44, 110)!;
  assert.equal(withMatchingDownload(firstPart, { ...firstPart, downloadId }).downloadId, downloadId);
  assert.equal(withMatchingDownload(recentFrom(queue[1]!, 0, 120)!, { ...firstPart, downloadId }).downloadId, undefined);
  const recording = recentFrom({ ...song, catalogSource:{trackId:song.id,assetId:id(5)} }, 50, 900)!;
  const saved = { ...recording, downloadId };
  assert.equal(withMatchingDownload(recording, saved).downloadId, downloadId);
  assert.equal(withMatchingDownload({ ...recording, catalogSource:{trackId:song.id,assetId:id(6)} }, saved).downloadId, undefined);
});
