import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as spoken from '../session/spoken';
import * as listeningTypes from './types';
import * as details from './book-details';
import type * as Cache from './book-cache-native';

test('stored chapters survive a reopened SQLite adapter and stay isolated across devices, servers and libraries', async () => {
  const db = new DatabaseSync(':memory:');
  const body = ts.transpileModule(readFileSync(new URL('./book-cache-native.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  function open(): typeof Cache {
    const imports: Record<string, unknown> = { '../session/spoken': spoken, './book-details': details, './types': listeningTypes,
      'expo-sqlite': { openDatabaseAsync: async () => ({
        execAsync: (sql: string) => db.exec(sql),
        runAsync: (sql: string, ...args: string[]) => db.prepare(sql).run(...args),
        getFirstAsync: (sql: string, ...args: string[]) => db.prepare(sql).get(...args),
      }) },
    };
    const exports = {} as typeof Cache;
    runInNewContext(body, { exports, require: (name: string) => imports[name] });
    return exports;
  }
  const scope = { origin: 'https://fixture.invalid', serverId: 'server', libraryId: 'library', principalId: 'user', deviceSessionId: 'phone' };
  const id = '11111111-1111-1111-1111-111111111111';
  const part = '22222222-2222-2222-2222-222222222222';
  const book = { id, kind: 'books', title: 'Book', author: 'Author',
    parts: [{ assetId: part, title: 'File', durationMs: 10000, chapters: [{ startMs: 0, title: 'Opening' }] }] };
  await open().rememberBook(scope, id, book);
  const restored = open();
  assert.equal((await restored.cachedBook(scope, id))?.items[0]?.chapters?.[0]?.title, 'Opening');
  for (const key of Object.keys(scope)) {
    assert.equal(await restored.cachedBook({ ...scope, [key]: 'other' }, id), undefined);
  }
  await restored.rememberBook(scope, id, { ...book, title: 'Corrected edition' });
  assert.equal((await open().cachedBook(scope, id))?.title, 'Corrected edition');
  await restored.rememberBook(scope, id, { ...book, id: part });
  assert.equal((await open().cachedBook(scope, id))?.title, 'Corrected edition');
  const other = { ...scope, deviceSessionId:'other' };
  await restored.rememberBook(other,id,book);
  await restored.forgetCachedBook(scope,id);
  assert.equal(await open().cachedBook(scope,id),undefined);
  assert.equal((await open().cachedBook(other,id))?.title,'Book');
  db.close();
});
