import test from 'node:test';
import assert from 'node:assert/strict';
import { ListeningJournal } from './journal';
import { recoverNativeListening, recoveredSelection } from './recovery';
import { parseNativeCheckpoint, type NativeProgressCheckpoint } from './native-checkpoint';
import type { ListeningScope } from './types';
import type { PlaybackSnapshot } from '../contracts/playback';

const book = '11111111-1111-1111-1111-111111111111', part = '22222222-2222-2222-2222-222222222222';
const finalPart = '33333333-3333-3333-3333-333333333333';
const scope: ListeningScope = { origin: 'https://fixture.invalid', serverId: 'server', principalId: 'owner', libraryId: 'library', deviceSessionId: 'device' };
async function fixture() {
  const disk = new Map<string, string>(); let index = 0;
  const journal = new ListeningJournal(scope, { currentScope: async () => scope,
    get: async () => { throw Error('Recovery must not fetch/rebase remote progress'); },
    post: async () => { throw Error('Recovery must commit locally before any HTTP'); },
  }, { read: async key => disk.get(key) ?? null, write: async (key, value) => { disk.set(key, value); } },
  () => `00000000-0000-4000-8000-${String(++index).padStart(12, '0')}`);
  const entity = { kind: 'books' as const, id: book };
  await journal.record(entity, { action: 'seek', partId: part, positionMs: 1000 });
  const context = await journal.bindNative(entity, [part], finalPart);
  const checkpoint: NativeProgressCheckpoint = { ...context, sequence: 7, partId: part, positionMs: 46000, action: 'seek' };
  return { journal, entity, checkpoint, disk };
}
const snapshot = (): PlaybackSnapshot => ({ queue: [{ id: part, title: 'Chapter two', albumTitle: 'A real saved book', durationSeconds: 300, mediaKind: 'audiobook' }],
  index: 0, status: 'paused', positionSeconds: 46, durationSeconds: 300 });

test('startup recovery commits native progress before queue reconstruction without requiring a server', async () => {
  const { journal, checkpoint, entity, disk } = await fixture();
  const recovered = await recoverNativeListening(async () => journal, async () => ({ spoken: checkpoint }), () => true);
  assert.ok(recovered);
  assert.equal(recovered?.checkpoint.positionMs, 46000);
  assert.equal(journal.getSnapshot(entity)!.local.positionMs, 46000);
  assert.ok([...disk.values()][0]!.includes('"importedSequence":7'));
  const selection = recoveredSelection(checkpoint, snapshot())!;
  assert.equal(selection.entity!.id, book);
  assert.equal(selection.entry.title, 'Chapter two');
  assert.equal(selection.startSeconds, 46);
  assert.notEqual(checkpoint.lastPartId, selection.allParts!.at(-1)!.id, 'bounded queue does not invent a final book part');
  const richPart = { ...selection.entry, chapters: [{ title: 'An embedded chapter', startSeconds: 20 }] };
  const richSelection = { ...selection, entry: richPart, allParts: [richPart] };
  assert.deepEqual(recoveredSelection(checkpoint, snapshot(), richSelection)!.entry.chapters, richPart.chapters,
    'foreground recovery preserves already loaded chapter metadata');
});
test('a late recovery read cannot attach to a replaced command or another queue', async () => {
  const { journal, checkpoint, entity } = await fixture(); let current = true;
  const recovered = await recoverNativeListening(async () => journal, async () => { current = false; return { spoken: checkpoint }; }, () => current);
  assert.equal(recovered, undefined);
  assert.equal(journal.getSnapshot(entity)!.local.positionMs, 1000);
  const changed = snapshot(); changed.queue = [{ ...changed.queue[0]!, id: finalPart }];
  assert.equal(recoveredSelection(checkpoint, changed), undefined);
  const music = snapshot(); music.queue = [{ ...music.queue[0]!, mediaKind: 'music' }];
  assert.equal(recoveredSelection(checkpoint, music), undefined);
});
test('music queue recovery does not open spoken progress storage', async () => {
  const result = await recoverNativeListening(async () => { throw new Error('spoken storage unavailable'); }, async () => ({}), () => true);
  assert.equal(result, undefined);
});
test('native context is an ID-only bounded allowlist and cannot infer completion', async () => {
  const { checkpoint } = await fixture();
  const parsed = parseNativeCheckpoint({ ...checkpoint, token: 'secret', uri: 'https://private.invalid', title: 'private metadata' });
  assert.deepEqual(parsed, checkpoint);
  assert.throws(() => parseNativeCheckpoint({ ...checkpoint, action: 'complete' }));
  assert.throws(() => parseNativeCheckpoint({ ...checkpoint, sequence: Infinity }));
  assert.throws(() => parseNativeCheckpoint({ ...checkpoint, positionMs: -1 }));
  assert.throws(() => parseNativeCheckpoint({ ...checkpoint, partId: finalPart }));
  assert.throws(() => parseNativeCheckpoint({ ...checkpoint, partIds: Array(101).fill(part) }));
});
