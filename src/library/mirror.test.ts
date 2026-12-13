import assert from 'node:assert/strict';
import test from 'node:test';
import { ScopedLibrarySearch } from './search-feed';
import { rankedLibraryMatches } from './search';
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
  assert.equal((await mirror.mixTracks('owner', () => true))?.length, 30000);
  await assert.rejects(mirror.mixTracks('owner', () => false));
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

test('a count-free baseline publishes in order, bulk track lookup is scoped and deduplicated', async () => {
  let scope = 'owner';
  const calls: string[] = [];
  const mirror = new CatalogMirror(memory(), () => scope, async path => {
    calls.push(path);
    if (path === '/library/changes?take=100') return {initialSyncRequired:true, nextCursor:'start'};
    if (path === '/library/baseline?take=100&cursor=') return {items:[track(1)], nextCursor:'next/1'};
    if (path === '/library/baseline?take=100&cursor=next%2F1') return {items:[track(2)], nextCursor:null};
    if (path === '/library/changes?take=100&cursor=start') return {items:[],initialSyncRequired:false,hasMore:false,nextCursor:'end'};
    throw Error('Unexpected request');
  }, () => true);
  await mirror.initialize(); await mirror.sync('owner');
  assert.equal(calls.length, 4);
  assert.deepEqual((await mirror.tracksById([id(2), id(3), id(2)], 'owner')).map(item => item.id), [id(2)]);
  assert.equal((await mirror.page(first,'owner') as Page).total, 2);
  scope = 'other';
  assert.deepEqual(await mirror.tracksById([id(2)], 'other'), []);
  await assert.rejects(mirror.tracksById([id(2)], 'owner'), /scope changed/);
});


test('search reopens the complete scoped catalog offline and refreshes removed songs and artists after a change', async () => {
  let live = true, changed = false, reads = 0;
  const disk = memory(), scope = () => live ? 'owner' : undefined;
  const row = {...track(7),title:'Café Star', artist:'Moonbeat',album:'Voyage',albumId:id(5)};
  const req = async(path: string) => {
    if (!live) throw Error('offline');
    reads++;
    const u = new URL(path,'https://example.invalid');
    if (u.pathname === '/library/changes' && !u.searchParams.has('cursor')) return {initialSyncRequired:true,nextCursor:'start'};
    if (u.pathname === '/library/changes') return {initialSyncRequired:false,hasMore:false,nextCursor:changed?'after':'now',
      items:changed ? [{entityType:'track',entityId:row.id,changeType:'delete'}] : []};
    if (u.pathname === '/tracks') return {items:[row],total:1};
    if (u.pathname === '/artists') return {items:changed ? [] : [{id:id(4),name:'Moonbeat',trackCount:1,albumCount:1,available:true}],total:changed?0:1};
    if (u.pathname === '/albums') return {items:changed ? [] : [{id:id(5),title:'Voyage',artist:'Moonbeat',trackCount:1,available:true}],total:changed?0:1};
    throw Error(path);
  };
  const db = new CatalogMirror(disk,scope,req);
  await db.initialize(); await db.sync('owner');
  const open = (identity:string) => new ScopedLibrarySearch(identity,{store:async()=>db,request:req,allowed:async()=>identity==='owner',connected:()=>live});
  const load = async (feed:ScopedLibrarySearch) => {
    const done=new Promise<void>(resolve=>{const off=feed.subscribe(()=>{if(!feed.getSnapshot().loading){off();resolve();}});});
    feed.refresh(); await done;
    return feed.getSnapshot();
  };
  const current=await load(open('owner'));
  assert.equal(current.incomplete,false); assert.equal(rankedLibraryMatches(current.records,'moonbeat').length,3);
  live=false;const requests=reads;
  const offline=await load(open('owner'));assert.equal(offline.incomplete,false);assert.equal(reads,requests);
  assert.deepEqual(rankedLibraryMatches(offline.records,'voyage cafe').map(item=>item.id),[id(7)]);
  assert.equal((await load(open('other-owner'))).records.length,0);
  live=true;changed=true;
  const refreshed=await load(open('owner')); assert.equal(refreshed.incomplete,false);assert.equal(refreshed.records.length,0);
});

test('a revoked owner scope cannot publish a delayed artist directory or persist it for another account', async () => {
  const gate=Promise.withResolvers<void>(), called=Promise.withResolvers<void>();
  let scope:string|undefined='owner';
  const req=async(path:string)=>{
    if (path.startsWith('/artists?')) {called.resolve();await gate.promise;return {items:[{id:id(9),name:'Private',available:true,albumCount:0,trackCount:1}],total:1};}
    if (path.startsWith('/library/changes')) throw Error('legacy server');
    return {items:[],total:0};
  };
  const db=new CatalogMirror(memory(),()=>scope,req);await db.initialize();
  const feed=new ScopedLibrarySearch('owner',{store:async()=>db,allowed:async()=>scope==='owner',connected:()=>scope==='owner',request:req});
  const finished=new Promise<void>(done=>{const off=feed.subscribe(()=>{if(!feed.getSnapshot().loading){off();done();}});});
  feed.refresh();await called.promise;scope='other';gate.resolve();await finished;
  assert.equal(feed.getSnapshot().records.length,0);
  assert.equal(await db.searchDirectory('owner'),null);
});

test('recent albums use catalog dates across songs, hide unavailable and undated entries, and isolate listeners', async () => {
  const db = memory();
  const song = (n:number, album:number, addedUtc?:string) => ({...track(n),albumId:id(album),album:'Album '+album,addedUtc});
  const tracks = [song(1,10,'2024-01-03T00:00:00Z'),song(2,11,'2024-01-04T00:00:00Z'),
    song(3,10,'2024-01-03T23:00:00-05:00'),song(4,12,'invalid'),{...song(5,13,'2026-02-01T00:00:00Z'),available:false}];
  let user = 'owner';
  const mirror = new CatalogMirror(db, () => user, async path => path.startsWith('/library/changes')
    ? {initialSyncRequired:!path.includes('cursor='),hasMore:false,items:[],nextCursor:'mark'}
    : {items:tracks,total:tracks.length});
  await mirror.initialize();
  await mirror.sync(user);
  assert.deepEqual((await mirror.newestAlbums(user)).map(a=>[a.id,a.trackCount]),[[id(10),2],[id(11),1]]);
  user='second';
  await assert.rejects(mirror.newestAlbums('owner'));
  assert.deepEqual(await mirror.newestAlbums(user),[]);
});

test('upgrading an undated mirror keeps the old generation readable until the new one commits', async () => {
  const db = memory();
  const owner='owner';
  const old = {...track(6),kind:'track'};
  const request=async(path:string): Promise<unknown> => {
    if (path.startsWith('/library/changes')) return {initialSyncRequired:!path.includes('cursor='),hasMore:false,items:[],nextCursor:'new'};
    assert.equal((await mirror.tracksById([old.id],owner))[0]?.title,old.title);
    return {total:1,items:[{...track(7),albumId:id(4),album:'New',addedUtc:'2026-01-01T00:00:00Z'}]};
  };
  const mirror = new CatalogMirror(db,()=>owner,request);
  await mirror.initialize();
  await db.runAsync('INSERT INTO MirrorState VALUES (?,?)',owner,JSON.stringify({active:1,generation:1,page:null,feed:'old'}));
  await db.runAsync('INSERT INTO Songs VALUES (?,?,?,?,?,?,?)',owner,1,old.id,old.title,old.title,1,JSON.stringify(old));
  await mirror.sync(owner);
  assert.equal((await mirror.newestAlbums(owner))[0]?.title,'New');
  assert.deepEqual(await mirror.tracksById([old.id],owner),[]);
});
