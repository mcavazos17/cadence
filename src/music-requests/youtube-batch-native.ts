import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { session } from '../session/native';
import { libraryImportCompleted } from '../library/native';
import { albumImporter, type AlbumImport } from './youtube-batch';

let storage: Promise<SQLiteDatabase> | undefined;
function database() {
  return storage ??= (async () => {
    const db = await openDatabaseAsync('cadence-youtube-imports.sqlite');
    await db.execAsync('CREATE TABLE IF NOT EXISTS albums(scope TEXT PRIMARY KEY,id TEXT NOT NULL,data TEXT NOT NULL)');
    return db;
  })().catch(e => { storage = undefined; throw e; });
}
export const albumImports = albumImporter({
  async get(scope) {
    const row = await (await database()).getFirstAsync<{data:string}>('SELECT data FROM albums WHERE scope=?',scope);
    return row ? JSON.parse(row.data) as AlbumImport : undefined;
  },
  async insert(job) {
    await (await database()).runAsync('INSERT INTO albums(scope,id,data) VALUES(?,?,?)',job.scope,job.id,JSON.stringify(job));
  },
  async update(job) {
    const result = await (await database()).runAsync('UPDATE albums SET data=? WHERE scope=? AND id=?',JSON.stringify(job),job.scope,job.id);
    if (result.changes !== 1) throw new Error('The saved album changed.');
  },
  async clear(scope,id) { await (await database()).runAsync('DELETE FROM albums WHERE scope=? AND id=?',scope,id); }
}, input => session.importYouTubeAudio(input), () => {
  const i = session.listeningIdentity;
  return i && JSON.stringify([i.origin,i.serverId,i.libraryId,i.principalId,i.deviceSessionId]);
},libraryImportCompleted);
