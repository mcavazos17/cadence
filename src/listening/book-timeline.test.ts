import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SpokenSelection } from '../session/spoken';
import { bookTimeline } from './book-timeline';

test('book progress requires a complete duration and carries exact offsets across unavailable parts', () => {
  const first = { id: 'a', kind: 'part' as const, title: 'First', durationSeconds: 60, trackId: null };
  const middle = { id: 'b', kind: 'part' as const, title: 'Second', durationSeconds: 30, chapters: [{title: 'Arrival', startSeconds: 10}] };
  const book: SpokenSelection = { entry: middle, allParts: [first, middle], completeBook: true, mediaKind: 'audiobook', collectionTitle: 'Book', startSeconds: 0 };
  const timeline = bookTimeline(book);
  assert.equal(timeline.offsets.get(middle.id), 60);
  assert.deepEqual(timeline.chapters.map(c => [c.start, c.end, c.available]), [[0, 60, false], [0, 10, true], [10, 30, true]]);
  assert.equal(timeline.duration, 90);
  assert.ok(timeline.hasChapterMarks);
  assert.equal(bookTimeline({...book, completeBook: false}).duration, undefined);
  const unknown = bookTimeline({...book, allParts: [{...first, durationSeconds: undefined}, middle]});
  assert.equal(unknown.duration, undefined);
  assert.equal(unknown.offsets.get(middle.id), undefined);
  assert.equal(bookTimeline({...book, allParts: [first]}).hasChapterMarks, false);
});
