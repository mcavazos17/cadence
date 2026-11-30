import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { CatalogMirror, type Connection, type MirrorDatabase } from './mirror';

const id = (n: number) => '11111111-1111-4111-8111-' + n.toString().padStart(12,'0');
const track = (n: number) => ({id:id(n),title:'Song ' + n.toString().padStart(5,'0'),available:true});
const first = '/tracks?cursor=&take=100&available=true&q=';

function memory(): MirrorDatabase {
  const db = new DatabaseSync(':memory:');
  const connection: Connection = {
    async runAsync(sql, ...args) { return db.prepare(sql).run(...args); },
    async getFirstAsync<T>(sql: string, ...args: (string|number|null)[]) { return (db.prepare(sql).get(...args) as T) ?? null; },
    async getAllAsync<T>(sql: string, ...args: (string|number|null)[]) { return db.prepare(sql).all(...args) as T[]; },
  };
  return {...connection, async withExclusiveTransactionAsync(work) {
    db.exec('BEGIN IMMEDIATE');
    try { await work(connection); db.exec('COMMIT'); }
    catch(error) { db.exec('ROLLBACK'); throw error; }
  }};
}
type Page = {items: {id:string;title:string}[];total:number;nextCursor?:string};

test('30,000 songs page by keyset, checkpoint survives restart and later changes repair the mirror', async () => {
  const db = memory();
  let delta = false, enumerations = 0;
  const request = async(path: string) => {
    const u = new URL(path, 'https://example.invalid');
    const cursor = u.searchParams.get('cursor');
    if (u.pathname === '/library/changes' && !cursor)
      return {items:[],initialSyncRequired:true,hasMore:false,nextCursor:'checkpoint'};
    if (u.pathname === '/library/changes')
      return {items:delta ? [{entityType:'track',entityId:id(149),changeType:'delete'},
        {entityType:'track',entityId:id(72),changeType:'upsert',track:{...track(72),title:'Café Home'}}] : [],
        initialSyncRequired:false,hasMore:false,nextCursor:delta ? 'after' : 'checkpoint'};
    enumerations++;
    const skip = Number(cursor || '0');
    return {items: Array.from({length:100},(_, i)=>track(skip+i)),total:30000,nextCursor:skip+100 < 30000 ? String(skip+100) : null};
  };
  const mirror = new CatalogMirror(db, ()=>'owner', request);
  await mirror.initialize();
  await mirror.sync('owner');
  assert.equal(enumerations,300);
  const a = await mirror.page(first,'owner') as Page;
  assert.equal(a.total,30000);
  assert.equal(a.items.length,100);
  const b = await mirror.page('/tracks?available=true&cursor=' + encodeURIComponent(a.nextCursor!), 'owner') as Page;
  assert.equal(b.items[0]?.id,id(100));
  delta = true;
  const reopened = new CatalogMirror(db, ()=>'owner', request);
  await reopened.initialize();
  await reopened.sync('owner');
  assert.equal(enumerations,300);
  const search = await reopened.page(first + 'cafe','owner') as Page;
  assert.equal(search.total,1);
  assert.equal(search.items[0]?.id,id(72));
  assert.equal((await reopened.page(first,'owner') as Page).total,29999);
  const offline = new CatalogMirror(db, () => undefined, request);
  await offline.clear();
  assert.equal(await reopened.page(first,'owner'),undefined);
  assert.equal((await db.getFirstAsync<{n:number}>('SELECT count(*) n FROM Songs'))!.n,0);
  assert.equal((await db.getFirstAsync<{n:number}>('SELECT count(*) n FROM MirrorState'))!.n,0);
});

test('an interrupted initial scan never exposes a partial library, and resumes the same page', async () => {
  const db = memory();
  let attempt = 0;
  const mirror = new CatalogMirror(db, () => 'owner', async path => {
    if (path.includes('changes') && !path.includes('cursor=')) return {initialSyncRequired:true,nextCursor:'start'};
    if (path.includes('changes')) return {items:[],initialSyncRequired:false,hasMore:false,nextCursor:'end'};
    if (path.endsWith('cursor=')) return {items:[track(1)],total:2,nextCursor:'second'};
    if (++attempt === 1) throw new Error('interrupted');
    return {items:[track(2)],total:2};
  });
  await mirror.initialize();
  await assert.rejects(mirror.sync('owner'), /interrupted/);
  assert.equal(await mirror.page(first,'owner'),undefined);
  await mirror.sync('owner');
  assert.equal((await mirror.page(first,'owner') as Page).total,2);
});
