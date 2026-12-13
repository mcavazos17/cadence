import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as queueModel from './queue-model';

test('startup distinguishes an absent journal from a retryable native read failure', async () => {
  let reply = JSON.stringify({ ok: false, code: 'storage' });
  const bridge = { journalRead: async () => reply, journalPrepareReapproval: async () => reply };
  const modules: Record<string, unknown> = { expo: { requireOptionalNativeModule: () => bridge },
    'react-native': { Platform: { OS: 'android' } }, './queue-model': queueModel, '../listening/native-checkpoint': {} };
  const source = readFileSync(new URL('./queue-journal.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  const api = {} as typeof import('./queue-journal');
  runInNewContext(compiled.outputText, { exports: api, require: (path: string) => modules[path] });
  await assert.rejects(api.readQueueJournal(true), /could not be read/);
  assert.equal(await api.readQueueJournal(), undefined);
  reply = JSON.stringify({ ok: true, value: null });
  assert.equal(await api.readQueueJournal(true), undefined);
  const id = 'f2e994c3-ecc8-4d9f-aa13-81a790912f74';
  reply = JSON.stringify({ ok: true, value: { items: [{ id, kind: 'track', mediaKind: 'music', trackId: id }], index: 0,
    positionSeconds: 21.625, rate: 1, repeat: 'off', shuffle: false, skipBackwardSeconds: 15, skipForwardSeconds: 30 } });
  assert.equal((await api.readQueueJournal(true))?.positionSeconds, 21.625);
  // A readable but ineligible journal does not prevent fresh enrollment.
  for (const eligible of [false, true]) {
    reply = JSON.stringify({ok: true, value: eligible});
    await api.prepareQueueReapproval();
  }
  for (const failure of [{ok: false, code: 'storage'}, {ok: true}, null]) {
    reply = JSON.stringify(failure);
    await assert.rejects(api.prepareQueueReapproval(), /could not save your queue/);
  }
});
