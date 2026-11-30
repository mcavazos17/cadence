import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumeSpokenSelection } from './selection';
import type { SpokenSelection } from '../session/spoken';
const parts = [{ id: 'a', kind: 'part' as const, title: 'A', durationSeconds: 100 }, { id: 'b', kind: 'part' as const, title: 'B', durationSeconds: 200 }];
const selection: SpokenSelection = { entry: parts[0]!, allParts: parts, mediaKind: 'audiobook', collectionTitle: 'Book', startSeconds: 0, resume: true };
test('resume chooses the exact saved part and relative position, not a book-wide offset', () => {
  const result = resumeSpokenSelection(selection, { revision: 3, epoch: 0, partId: 'b', positionMs: 12500, completed: false });
  assert.equal(result.entry.id, 'b'); assert.equal(result.startSeconds, 12.5); assert.equal(result.parts?.length, 1);
});
test('missing or shortened editions fail closed and explicit chapter selection keeps its offset', () => {
  const point = { revision: 3, epoch: 0, partId: 'missing', positionMs: 12500, completed: false };
  assert.throws(() => resumeSpokenSelection(selection, point));
  assert.throws(() => resumeSpokenSelection(selection, { ...point, partId: 'a', positionMs: 200000 }));
  assert.equal(resumeSpokenSelection({ ...selection, resume: false, startSeconds: 25 }, point).startSeconds, 25);
});
test('saved decoder EOF overshoot resumes at catalog duration only within the bounded compatibility allowance', () => {
  const point = { revision: 3, epoch: 0, partId: 'a', positionMs: 100012, completed: false };
  assert.equal(resumeSpokenSelection(selection, point).startSeconds, 100);
  assert.equal(point.positionMs, 100012);
  assert.throws(() => resumeSpokenSelection(selection, { ...point, positionMs: 100251 }));
});
test('RSS resume can exceed its publisher estimate while imported part duration remains authoritative', () => {
  const episode: SpokenSelection = { ...selection, entity: { kind: 'rss', id: 'episode' },
    entry: { id: 'episode', kind: 'episode', title: 'Podcast', durationSeconds: 2069 }, allParts: undefined, mediaKind: 'podcast' };
  const point = { revision: 1, epoch: 0, partId: 'episode', positionMs: 2080000, completed: false };
  assert.equal(resumeSpokenSelection(episode, point).startSeconds, 2080);
  assert.throws(() => resumeSpokenSelection(episode, { ...point, positionMs: 31536000001 }));
});
