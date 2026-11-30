import assert from 'node:assert/strict';
import test from 'node:test';
import { sheetGeometry, shouldDismissSheet } from './glass';

test('sheet content occupies 85% between system bars and extends the surface behind the navigation bar', () => {
  assert.deepEqual(sheetGeometry(850, 30, 20), { height: 700, offset: 0, safeBottom: 20 });
  assert.deepEqual(sheetGeometry(400, 0, 0), { height: 340, offset: 0, safeBottom: 0 });
});

test('keyboard occlusion is applied once whether or not the native window resized', () => {
  assert.deepEqual(sheetGeometry(850, 30, 20, 530), { height: 425, offset: 320, safeBottom: 0 });
  assert.deepEqual(sheetGeometry(530, 30, 20, 530), { height: 425, offset: 0, safeBottom: 0 });
});

test('short accidental movements return to rest while a deliberate pull or downward flick dismisses', () => {
  assert.equal(shouldDismissSheet(12, 1.2, 680), false);
  assert.equal(shouldDismissSheet(-55, -2, 680), false);
  assert.equal(shouldDismissSheet(65, .1, 680), false);
  assert.equal(shouldDismissSheet(30, 1, 680), true);
  assert.equal(shouldDismissSheet(122, .2, 680), true);
  assert.equal(shouldDismissSheet(56, .2, 250), true);
});
