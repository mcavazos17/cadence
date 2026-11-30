import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpoken, spokenPath, SpokenPager, SpokenError } from './spoken';
const one = '11111111-1111-1111-1111-111111111111';
const two = '22222222-2222-2222-2222-222222222222';
const part = { assetId: two, title: 'Part one', durationMs: 100000, startMs: 0, chapters: [{ title: 'Opening', startMs: 0 }, { title: 'Next chapter', startMs: 50000 }] };
const book = { id: one, kind: 'books', title: 'Book', author: 'Author', parts: [part] };
test('spoken parsing preserves exact asset identity and chapter offsets without inventing a duration', () => {
  const result = parseSpoken(book, { kind: 'book', id: one });
  assert.equal(result.items[0]?.id, two);
  assert.equal(parseSpoken({ ...book, series: 'Collected letters' }, { kind: 'book', id: one }).series, 'Collected letters');
  assert.equal(result.items[0]?.durationSeconds, 100);
  assert.equal(result.items[0]?.chapters?.[1]?.startSeconds, 50);
  assert.equal(parseSpoken({ ...book, parts: [{ ...part, durationMs: null }] }, { kind: 'book', id: one }).items[0]?.durationSeconds, undefined);
  assert.throws(() => parseSpoken({ ...book, parts: [{ ...part, chapters: [{ title: 'Wrong', startMs: 100000 }] }] }, { kind: 'book', id: one }), SpokenError);
  assert.throws(() => parseSpoken({ ...book, parts: [part, part] }, { kind: 'book', id: one }), SpokenError);
});
test('spoken and RSS page tokens remain separate and reject malformed or cross-feed content', () => {
  assert.equal(spokenPath({ kind: 'books' }, two), `/spoken/books?take=100&after=${two}`);
  assert.equal(spokenPath({ kind: 'episodes', id: one }, '100'), `/podcasts/feeds/${one}/episodes?take=100&offset=100`);
  assert.throws(() => spokenPath({ kind: 'episodes', id: one }, '../owner'), SpokenError);
  assert.throws(() => parseSpoken({ items: [{ id: two, feedId: two, title: 'Episode' }] }, { kind: 'episodes', id: one }), SpokenError);
  const result = parseSpoken({ items: [{ id: two, feedId: one, title: 'Episode', durationSeconds: 123 }], nextOffset: 100 }, { kind: 'episodes', id: one });
  assert.equal(result.next, '100'); assert.equal(result.items[0]?.kind, 'episode');
});
test('late spoken response cannot replace another collection or return after disposal', async () => {
  let resolve!: (v: unknown) => void;
  const delayed = new Promise<unknown>(r => { resolve = r; });
  const pager = new SpokenPager(path => path.startsWith('/spoken/books?') ? delayed : Promise.resolve({ items: [{ id: two, title: 'Current show' }] }), { kind: 'books' });
  const pending = pager.refresh(); await pager.select({ kind: 'shows' });
  resolve({ items: [{ id: one, title: 'Old book' }] }); await pending;
  assert.equal(pager.getSnapshot().items[0]?.title, 'Current show');
  pager.clear(); assert.equal(pager.getSnapshot().items.length, 0);
});
test('RSS offset regression stops instead of continuously repeating a page', async () => {
  const pager = new SpokenPager(async () => ({ items: [{ id: two, feedId: one, title: 'Episode' }], nextOffset: 100 }), { kind: 'episodes', id: one });
  await pager.refresh(); await pager.more();
  assert.ok(pager.getSnapshot().error); assert.equal(pager.getSnapshot().items.length, 1);
});
