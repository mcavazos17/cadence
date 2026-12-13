import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hingeOffset, sleeveDimensions, turnSleeve } from './gatefold-model';

test('a sleeve turn moves one face, resists incidental motion and respects canceled gestures', () => {
  assert.equal(turnSleeve(1, 4, 1500, false), 1);
  assert.equal(turnSleeve(1, 20, 80, false), 1);
  assert.equal(turnSleeve(1, 21, -700, false), 1);
  assert.equal(turnSleeve(1, 21, 700, false), 0);
  assert.equal(turnSleeve(1, -140, 0, false), 2);
  assert.equal(turnSleeve(1, -140, 800, true), 1);
  assert.equal(turnSleeve(0, 150, 300, false), 0);
  assert.equal(turnSleeve(2, -150, -300, false), 2);
  assert.equal(turnSleeve(0, -900, -4000, false), 1);
});

test('closed sleeves and each compact reading page stay centered through an unfold or text-size change', () => {
  for (const [width,height,font,wide] of [[390,450,1,false],[800,390,1,true],[800,390,2,false],[320,210,1.4,false]] as const) {
    const {wide:spread,pageWidth,pageHeight} = sleeveDimensions(width,height,font);
    assert.equal(spread, wide);
    assert.ok(pageWidth * (wide ? 2 : 1) <= width - 32);
    assert.ok(pageHeight <= height);
    assert.ok(pageWidth > 200);
    for (const page of ['notes','tracks'] as const) {
      assert.equal(hingeOffset(0,pageWidth,wide,page), -pageWidth / 2);
      assert.equal(hingeOffset(1,pageWidth,wide,page), (wide ? 0 : page === 'notes' ? 1 : -1) * pageWidth / 2);
      assert.equal(hingeOffset(2,pageWidth,wide,page), pageWidth / 2);
      assert.equal(hingeOffset(.5,pageWidth,wide,page), (hingeOffset(0,pageWidth,wide,page) + hingeOffset(1,pageWidth,wide,page)) / 2);
    }
  }
});
