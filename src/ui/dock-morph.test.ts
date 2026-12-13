import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {dockMorph,musicArtSize,playerEnterMs,playerExitMs,smooth} from './dock-morph';

test('390 by 880 geometry matches the approved dock and floating card endpoints', () => {
  const closed=dockMorph(0,87,688,358,358,43);
  assert.equal(closed.width,338);assert.equal(closed.height,69);assert.equal(closed.upper,87);
  const open=dockMorph(1,87,688,358,358,43);
  assert.equal(open.width,358);assert.equal(open.height,688);assert.equal(open.lift,43);
  assert.equal(open.neckWidth,0);assert.equal(musicArtSize(358,688),310);
});
test('the connected neck spans exactly the moving surfaces until its waist closes', () => {
  for(let frame=0;frame<=100;frame++){
    const t=smooth(frame/100),g=dockMorph(t,87,688,358,358,43);
    assert.equal(g.gap,g.lift-g.upper);
    if(g.neckWidth>0){assert.ok(g.gap>0);assert.ok(t<.65);}
    if(t>.65)assert.equal(g.neckWidth,0);
  }
});

test('opening retains its approved timing and closing completes in 300 ms', () => {
  assert.equal(playerEnterMs,480);
  assert.equal(playerExitMs,300);
  const midway=dockMorph(smooth(.5),87,688,358,358,43);
  assert.ok(midway.neckWidth>0 && midway.height>69 && midway.height<688);
});
