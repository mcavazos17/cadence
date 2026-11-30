import assert from 'node:assert/strict';
import test from 'node:test';
import { sheetGeometry, sheetPullIntent, shouldDismissSheet } from './glass';

test('sheet max height respects system bars and the 85% screen cap', () => {
  assert.deepEqual(sheetGeometry(850, 30, 20), { maxHeight: 700, offset: 0, safeBottom: 20 });
  assert.equal(sheetGeometry(400, 0, 60).maxHeight, 340);
  assert.deepEqual(sheetGeometry(400, 0, 0), { maxHeight: 340, offset: 0, safeBottom: 0 });
});

test('keyboard occlusion is applied once whether or not the native window resized', () => {
  assert.deepEqual(sheetGeometry(850, 30, 20, 530), { maxHeight: 425, offset: 320, safeBottom: 0 });
  assert.deepEqual(sheetGeometry(530, 30, 20, 530), { maxHeight: 425, offset: 0, safeBottom: 0 });
});

test('short accidental movements return to rest while a deliberate pull or downward flick dismisses', () => {
  assert.equal(shouldDismissSheet(12, 1.2, 680), false);
  assert.equal(shouldDismissSheet(-55, -2, 680), false);
  assert.equal(shouldDismissSheet(65, .1, 680), false);
  assert.equal(shouldDismissSheet(30, 1, 680), true);
  assert.equal(shouldDismissSheet(122, .2, 680), true);
  assert.equal(shouldDismissSheet(56, .2, 250), true);
});

test('direction locks after touch slop and leaves upward, diagonal and horizontal swipes to content', () => {
  assert.equal(sheetPullIntent(2, 6), 'pending');
  assert.equal(sheetPullIntent(3, 15), 'pull');
  assert.equal(sheetPullIntent(0, -12), 'scroll');
  assert.equal(sheetPullIntent(16, 10), 'scroll');
  assert.equal(sheetPullIntent(-12, 12), 'scroll');
});