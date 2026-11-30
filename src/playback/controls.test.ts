import assert from 'node:assert/strict';
import test from 'node:test';
import { controlsFromNative, DEFAULT_CONTROLS } from './controls';

test('native controls use an immutable allowlist without source or credential fields', () => {
  const status = controlsFromNative({ ...DEFAULT_CONTROLS, secret: 'credential',
    sleep: { mode: 'chapter', targetIndex: 0, chapterEndSeconds: 120, uri: 'secret' } })!;
  assert.equal(status.sleep.chapterEndSeconds, 120);
  assert.ok(!JSON.stringify(status).includes('secret'));
  assert.ok(Object.isFrozen(status)); assert.ok(Object.isFrozen(status.sleep));
  assert.equal(controlsFromNative({ ...DEFAULT_CONTROLS, rate: Infinity }), undefined);
  assert.equal(controlsFromNative({ ...DEFAULT_CONTROLS, repeat: 'secret' }), undefined);
});
