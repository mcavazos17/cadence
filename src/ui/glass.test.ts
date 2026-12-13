import assert from 'node:assert/strict';
import test from 'node:test';
import { palettes } from './palettes';
import { dockTint, canStartSheetPull, sheetGeometry, sheetPullIntent, shouldDismissSheet } from './glass';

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

test('dragging the player body scrolls content and only a toolbar pull can move the fullscreen window', () => {
  for (const topInset of [0, 24, 40]) {
    assert.equal(canStartSheetPull(topInset + 25, true, topInset, false), true);
    assert.equal(canStartSheetPull(topInset + 51, true, topInset, true), false);
    assert.equal(canStartSheetPull(240, true, topInset, false), false);
  }
  assert.equal(canStartSheetPull(24, false, 0, false), true);
  assert.equal(canStartSheetPull(240, false, 0, true), true);
  assert.equal(canStartSheetPull(240, false, 0, false), false);
});


test('dock text and idle icons keep at least 4.5:1 contrast over extreme artwork in every palette', () => {
  const rgb = (hex:string) => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16) / 255);
  const luminance = (channels:number[]) => channels.reduce((sum,v,i) => sum + [.2126,.7152,.0722][i]! *
    (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), 0);
  for (const {colors, appearance, name} of Object.values(palettes)) {
    const tint = dockTint(colors,appearance), alpha = parseInt(tint.slice(7),16) / 255;
    for (const artwork of [0,1]) {
      const background = luminance(rgb(tint).map(channel => channel * alpha + artwork * (1 - alpha)));
      const text = luminance(rgb(colors.text));
      const contrast = (Math.max(background,text) + .05) / (Math.min(background,text) + .05);
      assert.ok(contrast >= 4.5, name + ' contrast ' + contrast);
    }
  }
});
