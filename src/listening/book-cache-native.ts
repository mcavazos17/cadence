import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { parseSpoken } from '../session/spoken';
import { listeningScopeKey, type ListeningScope } from './types';
import { bookDocument } from './book-details';

let opening: Promise<SQLiteDatabase> | undefined;
function database() {
  return opening ??= (async () => {
    const db = await openDatabaseAsync('cadence-book-details.sqlite');
    await db.execAsync('CREATE TABLE IF NOT EXISTS BookDetails (scope TEXT NOT NULL, id TEXT NOT NULL, document TEXT NOT NULL, PRIMARY KEY(scope,id))');
    return db;
  })().catch(error => { opening = undefined; throw error; });
}

export async function rememberBook(scope: ListeningScope, id: string, raw: unknown) {
  try {
    const document = bookDocument(id, raw);
    const db = await database();
    await db.runAsync(`INSERT INTO BookDetails(scope,id,document) VALUES(?,?,?)
      ON CONFLICT(scope,id) DO UPDATE SET document=excluded.document WHERE document<>excluded.document`, listeningScopeKey(scope), id, document);
  } catch { /* Optional display metadata must never block playback or downloads. */ }
}
export async function forgetCachedBook(scope: ListeningScope, id: string) {
  const db = await database();
  await db.runAsync('DELETE FROM BookDetails WHERE scope=? AND id=?', listeningScopeKey(scope), id);
}
export async function cachedBook(scope: ListeningScope | undefined, id: string) {
  if (!scope) return;
  try {
    const db = await database();
    const row = await db.getFirstAsync<{ document: string }>('SELECT document FROM BookDetails WHERE scope=? AND id=?', listeningScopeKey(scope), id);
    return row ? parseSpoken(JSON.parse(row.document), { kind: 'book', id }) : undefined;
  } catch { return undefined; }
}
