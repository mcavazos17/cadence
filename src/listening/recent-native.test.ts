import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { PlaybackController, PlaybackSnapshot } from '../contracts/playback';
import type { ListeningScope } from './types';
import * as recent from './recent';
import type * as Native from './recent-native';

const compiled = ts.transpileModule(readFileSync(new URL('./recent-native.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 },
}).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));
function app(db: DatabaseSync, nativeScope: () => ListeningScope | undefined) {
  let state: unknown, key: string | undefined, cleanup: (() => void) | undefined;
  const imports: Record<string, unknown> = {
    './recent':recent, '../session/native':{ session:{} }, '../offline/queue-journal':{readQueueScope:nativeScope},
    react:{
      useState:() => [state, (next: unknown) => { state = next; }],
      useEffect:(run: () => (() => void) | undefined, deps: unknown[]) => {
        if (key !== JSON.stringify(deps)) { cleanup?.(); key = JSON.stringify(deps); cleanup = run(); }
      },
    },
    'expo-sqlite':{ openDatabaseAsync: async () => ({
      execAsync: async (sql: string) => db.exec(sql),
      getAllAsync: async (sql: string, ...args: string[]) => db.prepare(sql).all(...args),
      withExclusiveTransactionAsync: async (run: (tx: unknown) => Promise<void>) => {
        db.exec('BEGIN');
        try { await run({runAsync:(sql: string,...args: (string|number)[]) => db.prepare(sql).run(...args),
          getFirstAsync:(sql: string,...args: string[]) => db.prepare(sql).get(...args)}); db.exec('COMMIT'); }
        catch(error) { db.exec('ROLLBACK'); throw error; }
      },
    }) },
  };
  const module = { exports:{} as typeof Native };
  runInNewContext(compiled, { module, exports:module.exports, require:(name: string) => {
    assert.ok(name in imports, name); return imports[name];
  } });
  return module.exports;
}

test('offline plays persist in SQLite, survive reopening across error/disconnected phases, and stay inside their enrolled account', async () => {
  const db = new DatabaseSync(':memory:');
  const first: ListeningScope = { origin:'https://example.invalid', serverId:'one', libraryId:'music', principalId:'listener', deviceSessionId:'device' };
  let scope: ListeningScope | undefined = first;
  const data = app(db, () => scope);
  const queue = [{ mediaKind:'music' as const, id:'00000000-0000-4000-8000-000000000010',title:'Offline song',downloadId:'a'.repeat(64) }];
  let snapshot: PlaybackSnapshot = { queue, index:0, status:'paused',positionSeconds:0,durationSeconds:200 };
  let notify: () => void = () => {};
  data.observeRecentPlayback({getSnapshot:() => snapshot, subscribe:listener => { notify=listener; return () => {}; }} as PlaybackController);
  snapshot = { ...snapshot, status:'playing' }; notify();
  snapshot = { ...snapshot, positionSeconds:0.3 }; notify();
  await tick();
  const reopened = app(db, () => scope);
  for (const phase of ['error','disconnected']) {
    reopened.useRecentListens('', phase); await tick();
    assert.equal(reopened.useRecentListens('',phase)[0]?.title,'Offline song');
  }
  scope = { ...first, principalId:'other',deviceSessionId:'another' };
  const other = app(db, () => scope); other.useRecentListens('', 'error'); await tick();
  assert.equal(other.useRecentListens('', 'error').length, 0);
  scope = first;
  await data.clearRecentListens(); await tick();
  const cleared = app(db, () => scope); cleared.useRecentListens('', 'disconnected'); await tick();
  assert.equal(cleared.useRecentListens('', 'disconnected').length, 0);
  db.close();
});
