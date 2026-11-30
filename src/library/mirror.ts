import { parseCatalogPage, type CatalogTrack } from '../session/catalog';

type Value = string | number | null;
export interface Connection {
  runAsync(sql: string, ...args: Value[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, ...args: Value[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...args: Value[]): Promise<T[]>;
}
export interface MirrorDatabase extends Connection {
  withExclusiveTransactionAsync(run: (db: Connection) => Promise<void>): Promise<void>;
}
type State = { active: number | null; generation: number; page: string | null; feed: string };
const localPrefix = 'local-v1/';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const normalize = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid catalog response');
  return value as Record<string, unknown>;
}
function cursor(s: unknown): string {
  if (typeof s !== 'string' || !s || s.length > 4096) throw new Error('Invalid catalog cursor');
  return s;
}

/** One writer per device catalog. A baseline becomes visible only after its pre-scan
 * checkpoint has been replayed. Rows and their next cursor commit in the same transaction. */
export class CatalogMirror {
  private jobs = new Map<string, Promise<void>>();
  private erased = new Set<string>();
  constructor(private readonly db: MirrorDatabase, private readonly scope: () => string | undefined,
    private readonly request: (path: string) => Promise<unknown>) {}

  async initialize() {
    await this.db.runAsync('CREATE TABLE IF NOT EXISTS MirrorState (Scope TEXT PRIMARY KEY, State TEXT NOT NULL)');
    await this.db.runAsync(`CREATE TABLE IF NOT EXISTS Songs (
      Scope TEXT NOT NULL, Generation INTEGER NOT NULL, Id TEXT NOT NULL, Sort TEXT NOT NULL,
      Search TEXT NOT NULL, Available INTEGER NOT NULL, Data TEXT NOT NULL, PRIMARY KEY(Scope,Generation,Id)) WITHOUT ROWID`);
    await this.db.runAsync('CREATE INDEX IF NOT EXISTS SongOrder ON Songs(Scope,Generation,Available,Sort,Id)');
  }

  async clear() {
    // Explicit logout also runs after a cold offline start, before JS knows the account.
    const current = this.scope();
    if (current) this.erased.add(current);
    for (const scope of this.jobs.keys()) this.erased.add(scope);
    await this.db.withExclusiveTransactionAsync(async tx => {
      await tx.runAsync('DELETE FROM Songs');
      await tx.runAsync('DELETE FROM MirrorState');
    });
  }

  private async state(scope: string, db: Connection = this.db): Promise<State | null> {
    const row = await db.getFirstAsync<{State: string}>('SELECT State FROM MirrorState WHERE Scope=?', scope);
    return row ? JSON.parse(row.State) as State : null;
  }
  private check(scope: string) { if (this.scope() !== scope || this.erased.has(scope)) throw new Error('Catalog scope changed'); }

  async syncAfterImport(scope: string): Promise<void> {
    // An already running sync may have read its change cursor before the import.
    const running = this.jobs.get(scope);
    if (running) await running.catch(() => {});
    await this.sync(scope);
  }
  sync(scope: string): Promise<void> {
    const existing = this.jobs.get(scope);
    if (existing) return existing;
    const job = this.synchronize(scope).finally(() => { if (this.jobs.get(scope) === job) this.jobs.delete(scope); });
    this.jobs.set(scope, job);
    return job;
  }

  private async apply(scope: string, state: State, tracks: CatalogTrack[], deletes: string[], clearGeneration?: number) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      this.check(scope);
      if (clearGeneration !== undefined) await tx.runAsync('DELETE FROM Songs WHERE Scope=? AND Generation=?', scope, clearGeneration);
      if (tracks.length) {
        const args: Value[] = [];
        for (const song of tracks) args.push(scope, state.generation, song.id, normalize(song.title),
          normalize([song.title, song.artist, song.album].filter(Boolean).join(' ')), Number(song.available), JSON.stringify(song));
        await tx.runAsync('INSERT OR REPLACE INTO Songs VALUES ' + tracks.map(() => '(?,?,?,?,?,?,?)').join(','), ...args);
      }
      if (deletes.length) await tx.runAsync('DELETE FROM Songs WHERE Scope=? AND Generation=? AND Id IN (' +
        deletes.map(() => '?').join(',') + ')', scope, state.generation, ...deletes);
      await tx.runAsync('INSERT OR REPLACE INTO MirrorState VALUES (?,?)', scope, JSON.stringify(state));
      this.check(scope);
    });
  }

  private async synchronize(scope: string) {
    this.check(scope);
    let state = await this.state(scope);
    let reset = false;
    for (;;) {
      this.check(scope);
      if (!state) {
        const previous = await this.state(scope);
        const mark = record(await this.request('/library/changes?take=100'));
        if (mark.initialSyncRequired !== true) throw new Error('Missing catalog checkpoint');
        const active = previous?.active ?? null;
        state = { active, generation: active === 1 ? 0 : 1, page: '', feed: cursor(mark.nextCursor) };
        await this.apply(scope, state, [], [], state.generation);
      }
      if (state.page !== null) {
        const raw = await this.request('/tracks?take=100&cursor=' + encodeURIComponent(state.page));
        const page = parseCatalogPage(raw, {kind: 'tracks', query: ''});
        if (page.nextCursor === state.page) throw new Error('Catalog cursor did not advance');
        state = { ...state, page: page.nextCursor ?? null };
        await this.apply(scope, state, page.items as CatalogTrack[], []);
        continue;
      }
      let changes: Record<string, unknown>;
      try { changes = record(await this.request('/library/changes?take=100&cursor=' + encodeURIComponent(state.feed))); }
      catch (error) {
        if (!reset && error instanceof Error && 'code' in error && error.code === 'library_sync_reset') {
          state = null; reset = true; continue;
        }
        throw error;
      }
      if (!Array.isArray(changes.items) || changes.items.length > 100 || typeof changes.hasMore !== 'boolean' ||
          changes.initialSyncRequired !== false) throw new Error('Invalid changes page');
      // Multiple log entries can project the same current song. Only its last change matters.
      const values = new Map<string, unknown>();
      for (const raw of changes.items) {
        const change = record(raw);
        if (change.entityType !== 'track' || typeof change.entityId !== 'string' || !uuid.test(change.entityId) ||
            !['upsert','delete'].includes(String(change.changeType))) throw new Error('Invalid track change');
        if (change.changeType === 'upsert' && record(change.track).id !== change.entityId) throw new Error('Track identity changed');
        values.set(change.entityId, change.changeType === 'delete' ? null : change.track);
      }
      const data = [...values.values()].filter(x => x !== null);
      const tracks = parseCatalogPage({items:data,total:data.length}, {kind:'tracks',query:''}).items as CatalogTrack[];
      const next = cursor(changes.nextCursor);
      if (changes.hasMore && next === state.feed) throw new Error('Change cursor did not advance');
      const old = state.active;
      state = { ...state, feed: next, active: changes.hasMore ? old : state.generation };
      await this.apply(scope, state, tracks, [...values].filter(([,v]) => v === null).map(([id]) => id),
        old !== null && old !== state.active ? old : undefined);
      if (!changes.hasMore) return;
    }
  }

  // Server cursors always return to the server, even if a local baseline finished mid-scroll.
  async page(path: string, scope: string): Promise<unknown | undefined> {
    if (this.erased.has(scope)) return;
    const url = new URL(path, 'https://cadence.invalid');
    if (url.pathname !== '/tracks' || url.searchParams.get('available') !== 'true') return;
    const after = url.searchParams.get('cursor') ?? '';
    if (after && !after.startsWith(localPrefix)) return;
    const term = normalize(url.searchParams.get('q') ?? '');
    let sort = '', id = '';
    if (after) {
      const parts: unknown = JSON.parse(after.slice(localPrefix.length));
      if (!Array.isArray(parts) || parts.length !== 3 || parts[0] !== term ||
          typeof parts[1] !== 'string' || typeof parts[2] !== 'string' || !uuid.test(parts[2])) throw new Error('Invalid local page');
      [,sort,id] = parts;
    }
    this.check(scope);
    const state = await this.state(scope);
    if (state?.active == null) return;
    const limit = 100;
    const filter = ' FROM Songs WHERE Scope=? AND Generation=? AND Available=1 AND instr(Search,?)>0';
    const params = [scope, state.active, term] as const;
    const rows = await this.db.getAllAsync<{Sort:string;Id:string;Data:string}>(
      'SELECT Sort,Id,Data' + filter + ' AND (Sort,Id)>(?,?) ORDER BY Sort,Id LIMIT ?', ...params,sort,id,limit+1);
    const total = await this.db.getFirstAsync<{n:number}>('SELECT count(*) AS n' + filter, ...params);
    this.check(scope);
    const last = rows[limit-1];
    return {items: rows.slice(0,limit).map(x => JSON.parse(x.Data)), total:total?.n ?? 0,
      nextCursor: rows.length > limit && last ? localPrefix + JSON.stringify([term,last.Sort,last.Id]) : null};
  }
}
