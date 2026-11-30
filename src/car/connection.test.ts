import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { PlaybackSnapshot } from '../contracts/playback';

test('connecting before browse reports phone playback and follows changes without issuing a transport command', async () => {
  const first = { id:'a', title:'First', artist:'Artist', mediaKind:'music' as const };
  const second = { ...first, id:'b', title:'Second' };
  let snapshot: PlaybackSnapshot = { queue:[first, second], index:1, status:'playing', positionSeconds:15.75, durationSeconds:180 };
  let listener: (() => void) | undefined;
  let connected = true;
  const replies: string[] = [], updates: string[] = [];
  const bridge = {
    reply: (_: string, json: string) => replies.push(json),
    publish(json: string) { updates.push(json); return connected; },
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
  };
  const source = readFileSync(new URL('./driver.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions:{ target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS } }).outputText;
  const driver = {} as typeof import('./driver');
  runInNewContext(code, { exports:driver, require:(key: string) => imports[key] ?? {} });
  const attach = () => driver.carTask({ request:'connection', action:'attach', value:'', expiresAt:Date.now() + 30000 });

  await attach();
  assert.deepEqual(JSON.parse(replies[0]!), { ok:true, snapshot:{
    id:'b', title:'Second', artist:'Artist', duration:180000, position:15750, status:'playing', next:false, previous:true,
  } });
  assert.deepEqual(updates, []);
  snapshot = { ...snapshot, index:0, status:'paused', positionSeconds:0 };
  listener!();
  assert.equal(JSON.parse(updates[0]!).id, first.id);
  assert.equal(JSON.parse(updates[0]!).status, 'paused');
  connected = false;
  listener!();
  assert.equal(listener, undefined);
  connected = true;
  await attach();
  assert.equal(JSON.parse(replies[1]!).snapshot.status, 'paused');
});
