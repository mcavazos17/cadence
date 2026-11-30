import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { PlaybackSnapshot } from '../contracts/playback';
import { CarArtwork, itemCovers } from './artwork';
import { createHash } from 'node:crypto';

test('connecting before browse reports phone playback and follows changes without issuing a transport command', async () => {
  const first = { id:'10000000-0000-4000-8000-000000000001', title:'First', artist:'Artist', mediaKind:'music' as const };
  const second = { ...first, id:'10000000-0000-4000-8000-000000000002', title:'Second' };
  const images: string[] = [];
  let snapshot: PlaybackSnapshot = { queue:[first, second], index:1, status:'playing', positionSeconds:15.75, durationSeconds:180 };
  let listener: (() => void) | undefined;
  let connected = true;
  const replies: string[] = [], updates: string[] = [];
  const bridge = {
    reply: (_: string, json: string) => replies.push(json),
    publish(json: string) { updates.push(json); return connected; },
    artworkKey(value: string) { return createHash('sha256').update(value).digest('hex'); },
  };
  const imports: Record<string, unknown> = {
    expo:{ requireNativeModule:() => bridge },
    '../playback':{ playback:{
      subscribe(fn: () => void) { assert.equal(listener, undefined); listener = fn; return () => { listener = undefined; }; },
      getSnapshot:() => snapshot,
    } },
    '../session/native':{ session:{} },
    '../offline/native':{ downloads:{} },
    './library':{ CarLibrary:class {} },
    './artwork':{itemCovers},
    './artwork-native':{createCarArtwork:(hash: (value: string) => string) => new CarArtwork(()=>'test',hash,async (_scope,cover)=>{
      images.push(cover.id); return 'file:///cache/cover';
    })},
  };
  const source = readFileSync(new URL('./driver.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions:{ target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS } }).outputText;
  const driver = {} as typeof import('./driver');
  runInNewContext(code, { exports:driver, require:(key: string) => imports[key] ?? {} });
  const attach = () => driver.carTask({ request:'connection', action:'attach', value:'', expiresAt:Date.now() + 30000 });

  await attach();
  const artKey = JSON.parse(replies[0]!).snapshot.artKey;
  assert.match(artKey,/^[0-9a-f]{64}$/);
  assert.deepEqual(JSON.parse(replies[0]!), { ok:true, snapshot:{
    id:second.id, title:'Second', artist:'Artist', duration:180000, position:15750, status:'playing', next:false, previous:true,artKey,
  } });
  assert.deepEqual(updates, []);
  assert.deepEqual(images, []);
  snapshot = { ...snapshot, index:0, status:'paused', positionSeconds:0 };
  listener!();
  assert.equal(JSON.parse(updates[0]!).id, first.id);
  assert.equal(JSON.parse(updates[0]!).status, 'paused');
  assert.notEqual(JSON.parse(updates[0]!).artKey,artKey);
  connected = false;
  listener!();
  assert.equal(listener, undefined);
  connected = true;
  await attach();
  assert.equal(JSON.parse(replies[1]!).snapshot.status, 'paused');
  await driver.carTask({request:'cover',action:'artwork',value:artKey,expiresAt:Date.now()+1000});
  assert.deepEqual(images,[second.id]);
  assert.equal(JSON.parse(replies[2]!).fileUri,'file:///cache/cover');
});
