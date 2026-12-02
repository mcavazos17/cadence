import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ListeningJournal } from '../listening/journal';
import * as recovery from '../listening/recovery';
import { EMPTY_PROGRESS, type ProgressPoint } from '../listening/types';
import type { NativeProgressContext } from '../listening/native-checkpoint';

test('headless pause and seek advance the native write revision and still detect an external edit', async () => {
  const part = randomUUID();
  const entity = { kind: 'books' as const, id: randomUUID() };
  const scope = { origin:'https://test.invalid', serverId:'test', libraryId:'books', principalId:'owner', deviceSessionId:'car' };
  let remote: ProgressPoint = { ...EMPTY_PROGRESS };
  const data = new Map<string, string>();
  const journal = new ListeningJournal(scope, {
    currentScope: () => scope,
    async get() { return remote; },
    async post(_, write) {
      if (write.baseRevision !== remote.revision) return { kind:'conflict', current:remote };
      remote = { ...remote, revision:remote.revision + 1, partId:part, positionMs:write.positionMs };
      return { kind:'accepted', point:remote };
    },
  }, {
    async read(key) { return data.get(key) ?? null; },
    async write(key, value) { data.set(key, value); },
  }, randomUUID);
  let anchor: NativeProgressContext | null = await journal.bindNative(entity, [part], part, { action:'advance', partId:part, positionMs:0 });
  await journal.flush(entity);
  let paused = false, sequence = 0, positionMs = 1000;
  const imports: Record<string, unknown> = {
    '../playback': { playback:{ getSnapshot:() => ({ queue:[{ id:part, mediaKind:'audiobook' }] }), pause:async () => { paused = true; } } },
    '../listening/recovery': recovery,
    '../listening/native': { getListeningJournal:async () => journal },
    './phone-controls': { phoneProgress:() => undefined },
    '../offline/queue-journal': {
      readQueueJournal:async () => ({ spoken:{ ...anchor, sequence:++sequence, partId:part, positionMs, action:'seek' } }),
      setQueueSpokenContext:(next: NativeProgressContext | null) => { anchor = next; return true; },
    },
  };
  const source = readFileSync(new URL('./spoken-playback.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions:{ target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS } });
  const car = {} as typeof import('./spoken-playback');
  runInNewContext(compiled.outputText, { exports:car, require:(name: string) => imports[name] ?? {} });

  await car.checkpointCarSpoken();
  positionMs = 7500;
  await car.checkpointCarSpoken();
  assert.equal(remote.positionMs, 7500);
  assert.equal(anchor?.baseRevision, remote.revision);
  assert.equal(paused, false);

  remote = { ...remote, revision:remote.revision + 1, positionMs:15000 };
  positionMs = 8000;
  await car.checkpointCarSpoken();
  assert.equal(paused, false);
  assert.equal(anchor?.baseRevision, remote.revision);
  assert.equal(remote.positionMs, 8000);
  assert.equal(journal.getSnapshot(entity)?.savedPlaces[0]?.point.positionMs, 15000);
});
