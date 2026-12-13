import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as lighting from './vivid-light';
import { palettes } from './palettes';

const source = readFileSync(new URL('./VividAtmosphere.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
}});

function fixture() {
  const components = new Map<string, any[]>();
  let slots: any[] = [], cursor = 0;
  const timers = new Map<number, () => void>();
  const listeners = new Set<() => void>();
  const fadeStarts: { finish: (result: { finished: boolean }) => void }[] = [];
  let drifts = 0, stops = 0, nextTimer = 0;
  const theme = { solidSurfaces: false, reducedMotion: false, appearance: 'dark', colors: palettes.dark.colors };
  const app = { currentState: 'active', addEventListener: (_: string, fn: () => void) => {
    listeners.add(fn); return {remove: () => listeners.delete(fn)};
  } };
  function effect(fn: () => unknown, deps: unknown[]) {
    const i = cursor++, last = slots[i];
    if (last && deps.every((value,n) => value === last.deps[n])) return;
    last?.cleanup?.(); slots[i] = { deps, cleanup: fn() };
  }
  const hooks = {
    memo: (fn: unknown) => fn,
    useState(initial: any) {
      const i = cursor++, storage = slots;
      if (!(i in storage)) storage[i] = typeof initial === 'function' ? initial() : initial;
      return [storage[i], (update: any) => { storage[i] = typeof update === 'function' ? update(storage[i]) : update; }];
    },
    useEffect: effect, useLayoutEffect: effect,
    useRef(value: unknown) { const i = cursor++; return slots[i] ??= {current: value}; },
    useCallback(fn: unknown) { const i = cursor++; return slots[i] ??= fn; },
  };
  const jsx = (type: any, props: any) => ({type, props});
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': { jsx, jsxs: jsx }, react: hooks, './theme': {useCadenceTheme: () => theme},
    './vivid-light': lighting,
    'react-native': {AppState: app, StyleSheet: {create: (s: unknown) => s}, Image: 'Image', View: 'View',
      useWindowDimensions: () => ({width: 390, height: 840}), Easing: {inOut: () => {}},
      Animated: {View: 'FadingView', Value: class { setValue() {} stopAnimation() {} },
        timing: () => ({start: (finish: (result: {finished: boolean}) => void) => fadeStarts.push({finish})})}},
    'react-native-reanimated': {__esModule: true, default: {View:'MovingView'}, Easing: {inOut: () => {}},
      useAnimatedStyle: (fn: () => unknown) => fn(), withTiming: (v: number) => v, withSequence: (v: number) => v,
      withRepeat: (v: number) => v, cancelAnimation: () => { stops++; },
      useSharedValue(value: number) { const i = cursor++; return slots[i] ??= {get: () => value, set: () => {drifts++;}}; }},
  };
  const exports: Record<string, any> = {};
  runInNewContext(outputText, {exports, require: (id: string) => { assert.ok(id in modules,id); return modules[id]; },
    setTimeout: (cb: () => void) => { timers.set(++nextTimer,cb); return nextTimer; },
    clearTimeout: (id: number) => timers.delete(id)});
  function render(key: string, fn: (props: any) => any, props: any) {
    if (!components.has(key)) components.set(key,[]);
    slots = components.get(key)!; cursor = 0; return fn(props);
  }
  function screen(uri?: string, playing = true) {
    const element = render('outer',exports.VividAtmosphere,{uri,playing});
    if (!element) return {enabled:false, layers:[], shade:false};
    const inner = render('inner',element.type,element.props);
    if (!inner) return {enabled:true, layers:[], shade:false};
    const layers: any[] = Array.from(inner.props.children[0].props.children, (layer: any) =>
      render(layer.props.uri,layer.type,layer.props).props.children.props);
    return {enabled:true, layers, shade:!!inner.props.children[1]};
  }
  return {screen, theme, fadeStarts, timers, drift: () => drifts, stops: () => stops,
    appState(value: string) { app.currentState = value; listeners.forEach(fn => fn()); }};
}

test('only resolved local artwork enters the atmosphere; solid surfaces and background remove it', () => {
  const f = fixture();
  for (const uri of [undefined,'https://host/cover','#000','data:image/jpeg;base64,AA']) assert.equal(f.screen(uri).layers.length,0);
  const [sample] = f.screen('content://offline/cover').layers;
  assert.equal(sample.source.uri,'content://offline/cover');
  assert.equal(sample.resizeMethod,'resize');
  assert.equal(sample.style[0].width,48);
  f.theme.solidSurfaces = true; assert.equal(f.screen('file:///art').enabled,false);
  f.theme.solidSurfaces = false; f.appState('background'); assert.equal(f.screen('file:///art').enabled,false);
  f.appState('active'); assert.equal(f.screen('file:///art').enabled,true);
});

test('new native colors fade over the displayed cover; rapid skips, decode failures and missing art release stale textures', () => {
  const f = fixture(), a='file:///a', b='file:///b', c='file:///c';
  const uris = (uri?: string) => f.screen(uri).layers.map(s => s.source.uri);
  f.screen(a).layers[0]!.onLoad();
  assert.deepEqual(uris(a),[a]); assert.equal(f.fadeStarts.length,0);
  const pending = f.screen(b).layers[1]!;
  assert.deepEqual(uris(b),[a,b]);
  assert.deepEqual(uris(c),[a,c]);
  pending.onLoad();
  assert.deepEqual(uris(c),[a,c]);
  f.screen(c).layers[1]!.onLoad();
  assert.deepEqual(uris(c),[a,c]);
  f.fadeStarts.at(-1)!.finish({finished:true});
  assert.deepEqual(uris(c),[c]);
  const missing = f.screen(undefined); assert.equal(missing.layers[0]!.source.uri,c);
  [...f.timers.values()].forEach(expire => expire());
  assert.deepEqual(uris(undefined),[]);
  const fresh = fixture();
  fresh.screen(a).layers[0]!.onLoad(); fresh.screen(b).layers[1]!.onError();
  assert.deepEqual(fresh.screen(b).layers,[]);
  assert.equal(fresh.screen(b).shade,false);
  const stalled = fixture();
  stalled.screen(a).layers[0]!.onLoad();
  const waiting = stalled.screen(b).layers[1]!;
  [...stalled.timers.values()].forEach(expire => expire());
  assert.deepEqual(stalled.screen(b).layers.map(s => s.source.uri),[b]);
  assert.equal(stalled.screen(b).shade,false);
  waiting.onLoad();
  assert.equal(stalled.screen(b).shade,true);
});

test('pause freezes the native drift; reduced motion keeps artwork static and swaps it without a fade', () => {
  const f = fixture(), a='file:///a', b='file:///b';
  f.screen(a).layers[0]!.onLoad(); f.screen(a); assert.equal(f.drift(),1);
  f.screen(a,false); assert.equal(f.stops(),1);
  assert.equal(f.screen(a,false).shade,true);
  f.screen(a); assert.equal(f.drift(),2);
  f.theme.reducedMotion = true; f.screen(a); assert.equal(f.stops(),2);
  f.screen(b).layers[1]!.onLoad();
  assert.equal(f.fadeStarts.length,0);
  assert.deepEqual(f.screen(b).layers.map(l => l.source.uri),[b]);
});

test('the title, controls and header retain contrast across all themes even over extreme covers', () => {
  const channels = (hex: string) => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
  function luminance(values: number[]) {
    return values.reduce((sum,x,i) => {
      const c = x / 255;
      return sum + [0.2126,0.7152,0.0722][i]! * (c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
    },0);
  }
  for (const {colors, appearance, name} of Object.values(palettes)) {
    const {header, art, controls} = lighting.lightShade(appearance);
    assert.ok(art < .3, 'retain the actual cover colors around the sleeve');
    for (const alpha of [header,controls]) for (const cover of [0,255]) {
      const bg = luminance(channels(colors.background).map(x => x * alpha + cover * (1-alpha)));
      for (const ink of [colors.text,colors.secondary,colors.accent]) {
        const fg = luminance(channels(ink));
        assert.ok((Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05) >= 4.5, name+' '+ink);
      }
    }
  }
});
