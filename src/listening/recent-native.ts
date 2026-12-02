import { useEffect, useState } from 'react';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { session } from '../session/native';
import { readQueueScope } from '../offline/queue-journal';
import type { ListeningScope } from './types';
import type { PlaybackController } from '../contracts/playback';
import { RecentPlaybackObserver, withMatchingDownload, type RecentListen } from './recent';

const empty: readonly RecentListen[] = [];
const listeners = new Set<() => void>();
let storage: Promise<SQLiteDatabase> | undefined;
let writes: Promise<void> = Promise.resolve();
let generation = 0;

function database() {
  return storage ??= (async () => {
    const db = await openDatabaseAsync('cadence-recent-listens.sqlite');
    await db.execAsync(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS Recents (scope TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
        played INTEGER NOT NULL, item TEXT NOT NULL, PRIMARY KEY(scope,kind,id));
      CREATE INDEX IF NOT EXISTS RecentOrder ON Recents(scope,played DESC);`);
    return db;
  })().catch(error => { storage = undefined; throw error; });
}

const identity = (s?: ListeningScope) => s && JSON.stringify([s.origin, s.serverId, s.libraryId, s.principalId, s.deviceSessionId]);
async function currentScope() { return identity(session.listeningIdentity ?? await readQueueScope()); }
const notify = () => listeners.forEach(listener => listener());

/** Installed once on the app's player, also used by headless car and downloaded playback. */
export function observeRecentPlayback(player: PlaybackController) {
  let scope: Promise<string | undefined> | undefined;
  let queue = player.getSnapshot().queue;
  const observer = new RecentPlaybackObserver(Date.now, item => {
    const lease = scope, version = generation;
    writes = writes.catch(() => undefined).then(async () => {
      const account = await lease;
      if (!account || version !== generation || account !== await currentScope()) return;
      const db = await database();
      await db.withExclusiveTransactionAsync(async tx => {
        const previous = !item.downloadId && await tx.getFirstAsync<{ item: string }>('SELECT item FROM Recents WHERE scope=? AND kind=? AND id=?',
          account, item.mediaKind, item.id.toLowerCase());
        const entry = withMatchingDownload(item, previous ? JSON.parse(previous.item) as RecentListen : undefined);
        await tx.runAsync(`INSERT INTO Recents(scope,kind,id,played,item) VALUES(?,?,?,?,?)
          ON CONFLICT(scope,kind,id) DO UPDATE SET played=excluded.played,item=excluded.item WHERE excluded.played>=Recents.played`,
          account, item.mediaKind, item.id.toLowerCase(), item.playedAt, JSON.stringify(entry));
        await tx.runAsync('DELETE FROM Recents WHERE scope=? AND rowid IN (SELECT rowid FROM Recents WHERE scope=? ORDER BY played DESC,rowid DESC LIMIT -1 OFFSET 200)', account, account);
      });
      if (version === generation) notify();
    }).catch(() => { /* History cannot interrupt audio; the next observation retries. */ });
  });
  const observe = () => {
    const snapshot = player.getSnapshot();
    if (snapshot.queue !== queue || !scope) {
      queue = snapshot.queue;
      scope = queue.length ? currentScope().catch(() => undefined) : undefined;
    }
    observer.observe(snapshot);
  };
  observe();
  return player.subscribe(observe);
}

export function useRecentListens(scopeKey: string, phase: string): readonly RecentListen[] {
  const [result, setResult] = useState<{ key: string; entries: RecentListen[] }>();
  const offline = !scopeKey && (phase === 'error' || phase === 'disconnected');
  const key = scopeKey || (offline ? 'offline:' + phase : '');
  useEffect(() => {
    let live = true, sequence = 0;
    if (!key) { setResult(undefined); return; }
    const read = async () => {
      const ticket = ++sequence;
      const readScope = offline ? async () => identity(await readQueueScope()) : currentScope;
      const account = await readScope();
      if (!account || (!offline && key !== account)) {
        if (live && ticket === sequence) setResult(undefined);
        return;
      }
      const db = await database();
      const rows = await db.getAllAsync<{ item: string }>('SELECT item FROM Recents WHERE scope=? ORDER BY played DESC,rowid DESC LIMIT 200', account);
      if (!live || ticket !== sequence) return;
      const current = await readScope();
      if (live && ticket === sequence && account === current) setResult({ key, entries: rows.map(row => JSON.parse(row.item) as RecentListen) });
    };
    const update = () => { void read().catch(() => {}); };
    listeners.add(update); update();
    return () => { live = false; listeners.delete(update); };
  }, [key, offline]);
  return key && result?.key === key ? result.entries : empty;
}

export async function clearRecentListens() {
  ++generation;
  writes = writes.catch(() => undefined).then(async () => {
    const db = await database();
    await db.execAsync('DELETE FROM Recents');
    notify();
  });
  await writes;
}

export function forgetRecentListen(scope: string, id: string, kind: 'music' | 'audiobook'): Promise<void> {
  writes = writes.catch(() => undefined).then(async () => {
    const db = await database();
    await db.runAsync('DELETE FROM Recents WHERE scope=? AND kind=? AND id=?', scope, kind, id.toLowerCase());
    notify();
  });
  return writes;
}
