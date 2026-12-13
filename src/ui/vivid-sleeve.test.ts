import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { sheetPullIntent } from './glass';

// Evaluate the component's real gesture/style callbacks without an Android or iOS renderer.
const source = readFileSync(new URL('./VividSleeve.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
}});

function fixture() {
  let cursor = 0;
  const slots: any[] = [], springs: number[] = [], callbacks = new Map<string, (v: any) => void>();
  const theme = { reducedMotion: false, solidSurfaces: false };
  const subscribe = (name: string, fn: (value: any) => void) => {
    callbacks.set(name,fn); return {remove: () => callbacks.delete(name)};
  };
  const jsx = (type: unknown, props: any) => ({type,props});
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': {jsx, jsxs: jsx},
    react: {
      useState(value: unknown) { const index = cursor++; slots[index] ??= value; return [slots[index], (v: unknown) => { slots[index] = v; }]; },
      useEffect(effect: () => void, deps: unknown[]) {
        const index = cursor++, prior = slots[index];
        if (prior && deps.every((v,i) => v === prior.deps[i])) return;
        prior?.cleanup?.(); slots[index] = {deps, cleanup:effect()};
      },
      useMemo: (read: () => unknown) => read(),
    },
    'react-native': {
      AppState: {currentState:'active',addEventListener:subscribe},
      AccessibilityInfo: {isScreenReaderEnabled:async () => false,addEventListener:subscribe},
      StyleSheet:{create:(v: unknown) => v}, View:'View',
    },
    'react-native-gesture-handler': {GestureDetector:'GestureDetector',usePanGesture:(v: unknown) => v},
    'react-native-reanimated': {
      __esModule:true,default:{View:'Animated.View'}, useAnimatedStyle:(v: unknown) => v,
      useSharedValue(initial: number) {
        const i=cursor++; let value=initial;
        return slots[i] ??= {get:()=>value,set:(next: number)=>{value=next;}};
      },
      cancelAnimation:()=>{},withSpring:(target: number)=>{springs.push(target);return target;},withTiming:(target: number)=>target,
    },
    './theme': {useCadenceTheme:()=>theme},
  };
  const exports: Record<string, any> = {};
  runInNewContext(outputText,{exports,require:(id: string)=>{ assert.ok(id in modules,id); return modules[id]; }});
  function render() {
    cursor=0;
    const tree=exports.VividSleeve({size:200,children:'cover'}), frame=tree.props.children, face=frame.props.children;
    const sheen=face.props.children[1];
    return {gesture:tree.props.gesture,frame:frame.props,tilt:face.props.style[1],sheen:sheen && sheen.props.style[1], art:face.props.children[0]};
  }
  return {render,callbacks,springs,theme};
}

test('a sideways sleeve drag tilts both axes, moves the reflection and springs to rest on release or cancel', async () => {
  const f=fixture(); f.render(); await Promise.resolve();
  const {gesture,frame,tilt,sheen,art}=f.render();
  assert.equal(art,'cover'); assert.equal(frame.style.width,200); assert.equal(frame.style.height,200);
  assert.equal(gesture.enabled,true); assert.equal(gesture.maxPointers,1);
  assert.equal(sheetPullIntent(gesture.activeOffsetX[1]+1,2),'scroll');
  assert.equal(sheetPullIntent(1,gesture.failOffsetY[1]+1),'pull');
  gesture.onActivate({x:100,y:100}); assert.equal(sheen().opacity,1);
  for (const canceled of [false,true]) {
    gesture.onUpdate({x:320,y:-100});
    assert.equal(tilt().transform[1].rotateY,'15deg'); assert.equal(tilt().transform[2].rotateX,'15deg');
    assert.ok(sheen().transform[0].translateX>0); assert.ok(sheen().transform[1].translateY<0);
    gesture.onDeactivate({canceled});
    assert.equal(tilt().transform.length,0); assert.equal(sheen().opacity,0);
  }
  assert.deepEqual(f.springs,[0,0,0,0]);
});

test('accessibility and app lifecycle preserve the original cover while removing its gesture and light', async () => {
  const f=fixture(); assert.equal(f.render().gesture.enabled,false); await Promise.resolve();
  const active=f.render(); active.gesture.onActivate({x:170,y:70});
  f.callbacks.get('change')!('background');
  const hidden=f.render(); assert.equal(hidden.gesture.enabled,false); assert.equal(hidden.sheen,false); assert.equal(hidden.art,'cover');
  f.callbacks.get('change')!('active');
  const restored=f.render(); assert.equal(restored.tilt().transform.length,0);
  f.theme.reducedMotion=true; assert.equal(f.render().gesture.enabled,false);
  f.theme.reducedMotion=false; f.callbacks.get('screenReaderChanged')!(true);
  assert.equal(f.render().gesture.enabled,false);
  f.callbacks.get('screenReaderChanged')!(false); f.theme.solidSurfaces=true;
  assert.equal(f.render().sheen,false);
});
