import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { ProofScreenProps } from './ProofScreen';
import { mediaRailWidth } from './layout';
import { palettes } from './palettes';
import { youtubeVideoId, youtubeWatchUrl } from '../music-requests/youtube';

type Element = { type: string | { name: string }; props: Record<string, any> };
const source = readFileSync(new URL('./ProofScreen.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;

// Executes the real shell's navigation callbacks. Native drawing, focus and
// layout are deliberately outside this deterministic facade's evidence.
function harness(width = 390) {
  const slots: any[] = []; let cursor = 0;
  const calls: unknown[][] = [];
  const effects: (() => void)[] = [];
  const backHandlers = new Set<() => boolean>();
  const idleCallbacks = new Map<number, () => void>();
  const appListeners = new Set<() => void>();
  const timers = new Map<number, { deadline:number; fn:() => void }>();
  let now = 0;
  let idleId = 0;
  function memoValue(factory: () => unknown, dependencies: readonly unknown[]) {
    const index = cursor++;
    const old = slots[index];
    if (!old || old.dependencies.length !== dependencies.length || dependencies.some((value,i) => !Object.is(value,old.dependencies[i]))) {
      slots[index] = { dependencies, value:factory() };
    }
    return slots[index].value;
  }
  const react = { __esModule: true, default: {}, memo: (fn: unknown) => fn,
    useRef: (value: unknown) => { const index = cursor++; return slots[index] ??= { current: value }; },
    useCallback: (fn: unknown, deps: readonly unknown[]) => memoValue(() => fn, deps), useMemo: memoValue,
    useEffect: (fn: () => void | (() => void), deps: unknown[]) => {
      const index = cursor++;
      const previous = slots[index];
      if (previous && deps?.length === previous.deps?.length && deps?.every((dep, i) => Object.is(dep, previous.deps[i]))) return;
      effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: fn() }; });
    },
    useState: (initial: unknown) => { const index = cursor++; if (!(index in slots)) slots[index] = initial;
      return [slots[index], (next: any) => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }]; },
  };
  const jsx = (type: Element['type'], props: Element['props']) => ({ type, props });
  const rn = { StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
    BackHandler: { addEventListener: (_event: string, handler: () => boolean) => {
      backHandlers.add(handler); return { remove: () => backHandlers.delete(handler) };
    } },
    AppState: { currentState: 'active', addEventListener: (_event:string,fn:()=>void) => {
      appListeners.add(fn); return {remove:()=>appListeners.delete(fn)};
    } }, useWindowDimensions: () => ({ width, fontScale: 1 }), Platform: { OS: 'android' },
    ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'KeyboardAvoidingView', 'Pressable', 'Modal', 'ScrollView', 'StatusBar', 'TextInput', 'View'].map(name => [name, name])) };
  const modules: Record<string, unknown> = {
    './DockSearchFilters':{DockFilterHost:{Provider:'DockFilterHost'},SearchFilterRow:'SearchFilterRow'},
    'expo-blur': {BlurTargetView:'BlurTargetView'}, './DockScroll':{DockClearance:{Provider:'DockClearance'}, FlatList:'FlatList', ScrollView:'ScrollView'},
    './LiquidDock':{DockStage:'DockStage',DockUpper:'DockUpper',DockGlass:'DockGlass',FloatingPlayer:'FloatingPlayer'},
    './MidnightBackdrop':{MidnightBackdrop:'MidnightBackdrop'}, './BookCoverRoute':{BookCoverRoute:'BookCoverRoute'}, './CadenceBackdrop':{CadenceBackdrop:'CadenceBackdrop'},
    './MixedLibrary': { MixedLibrary: 'MixedLibrary' }, './CadenceTabBar': { CadenceTabBar: 'CadenceTabBar' }, './palettes': { palettes },
    './GlassSheet': { GlassSheet: 'Modal', SheetScrollView: 'ScrollView' }, './SheetConfirmation': { SheetConfirmation: 'SheetConfirmation' },
    './AmbientLight': { AmbientLight:'AmbientLight' },
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, 'react-native': rn,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ left: 0, right: 0, top: 26, bottom: 24 }) },
    './components': Object.fromEntries(['ActionButton', 'Artwork', 'IconButton', 'Label', 'Notice', 'Title'].map(name => [name, name])),
    './Icons': { Icon: 'Icon', CadenceMark: 'CadenceMark' },
    './Player': { LiveMiniPlayer: 'MiniPlayer', PlayerPanel: 'PlayerPanel', PlayerModal: 'PlayerModal', QueueModal: 'QueueModal' },
    './theme': { CadenceThemeProvider: 'Theme', useCadenceTheme: () => ({ colors: {}, material:{}, appearance: 'dark' }) },
    './ThemePicker': { ThemePicker: 'ThemePicker' },
    './SharedMusic': { SharedMusic: 'SharedMusic' },
    '../music-requests/youtube': { youtubeVideoId, youtubeWatchUrl },
    './Motion': { MotionSelection: 'MotionSelection', MotionScene: 'MotionScene', MotionPressable: 'MotionPressable' },
    'expo-router': {usePathname: () => '/'}, './PlaybackOptions': {PlaybackOptions:'PlaybackOptions'}, './layout': { mediaRailWidth },
    './LibraryBrowser': { LibraryBrowser: 'LibraryBrowser' }, './SpokenBrowser': { SpokenBrowser: 'SpokenBrowser' },
    './HomePane': { HomePane: 'HomePane', MusicStartupSkeleton: 'MusicStartupSkeleton', mediaSections: [{kind:'music',label:'Music',icon:'music'},{kind:'podcasts',label:'Podcasts',icon:'podcast'},{kind:'books',label:'Audiobooks',icon:'book'}] },
  };
  const exports: Record<string, any> = {};
  runInNewContext(compiled, { exports, __DEV__:false, require: (name: string) => { if (!(name in modules)) throw new Error(name); return modules[name]; },
    requestIdleCallback: (fn:() => void) => {const id = ++idleId; idleCallbacks.set(id,fn); return id;},
    cancelIdleCallback: (id:number) => idleCallbacks.delete(id),
    setTimeout: (fn:() => void, delay:number) => { const id = ++idleId; timers.set(id,{deadline:now+delay,fn}); return id; },
    clearTimeout: (id:number) => timers.delete(id) });
  const props: ProofScreenProps = {
    connection: { phase: 'connected', serverLabel: 'Fixture' }, catalog: { tracks: [], loading: false },
    playback: { snapshot: { queue: [], index: 0, status: 'idle', positionSeconds: 0, durationSeconds: 0 }, commands: {
      play: async () => {}, pause: async () => {}, seek: async () => {}, next: async () => {}, previous: async () => {},
      selectQueueItem: async (...args) => { calls.push(['select', ...args]); },
    } },
    spoken: { capabilities: [], request: async () => { throw new Error('Legacy server must not be queried'); }, play: async () => {} },
    browser: { snapshot: { scope: { kind: 'albums' }, items: [], total: 0, revision: 0, loading: false, loadingMore: false }, title: 'Music', canGoBack: false,
      onBrowse: async (...args) => { calls.push(['browse', ...args]); }, onBack: async () => {} },
    themePreference: 'dark', onThemePreferenceChange: () => {}, onConnect: () => {}, onEnroll: () => {},
    onRefresh: () => { calls.push(['refresh']); }, onLoadMore: () => {}, onPlayTrack: () => {}, onDisconnect: () => {},
  };
  return { props, calls,
    advance(ms:number) { now += ms; for (const [id,timer] of timers) if (timer.deadline <= now) { timers.delete(id); timer.fn(); } },
    foreground(active:boolean) { rn.AppState.currentState=active ? 'active':'background'; for(const fn of appListeners) fn(); },
    idle() { const callbacks=[...idleCallbacks.values()]; idleCallbacks.clear(); for(const fn of callbacks) fn(); return callbacks.length; },
    render() {
      cursor = 0;
      const tree = exports.ProofScreen(props) as Element;
      for (const runEffect of effects.splice(0)) runEffect();
      return tree;
    },
    back() { return [...backHandlers].reverse().some(handler => handler()); },
  };
}
function nodes(root: any, visibleOnly = true): Element[] {
  if (!root || typeof root !== 'object') return [];
  if (Array.isArray(root)) return root.flatMap(value => nodes(value, visibleOnly));
  const styles = [root.props?.style].flat(3);
  if (visibleOnly && root.type === 'Modal' && !root.props?.visible) return [];
  if (visibleOnly && root.type?.name === 'LibraryPanel' && !root.props.visible) return [];
  if (visibleOnly && styles.some(value => value?.display === 'none')) return [];
  if (visibleOnly && root.props?.['aria-hidden'] && styles.some(value => value?.opacity === 0)) return [];
  return [root, ...nodes(root.props?.children, visibleOnly)];
}
function find(root: Element, name: string, visibleOnly = true): Element {
  const result = nodes(root, visibleOnly).find(node => (typeof node.type === 'string' ? node.type : node.type?.name) === name);
  assert.ok(result, `${name} should exist`); return result;
}
function press(root: Element, label: string) {
  const result = nodes(root).find(node => node.props.label === label || node.props.accessibilityLabel === label);
  assert.ok(result, `${label} should be available`);
  result.props.onPress();
}

test('restoring uses the Music layout and keeps offline downloads reachable until the session settles', () => {
  const app = harness();
  app.props.connection.phase = 'restoring';
  let opened = false;
  app.props.downloads = { available:true, open:() => { opened = true; }, enqueue:async () => {} };
  const restoring = app.render();
  assert.equal(Object.assign({}, ...restoring.props.style).paddingTop, 26);
  find(restoring, 'MusicStartupSkeleton');
  press(restoring, 'Open Downloads');
  assert.ok(opened);
  app.props.connection.phase = 'disconnected';
  assert.ok(!nodes(app.render()).some(node => node.type === 'MusicStartupSkeleton'));
});

test('saved queue recovery exposes the independent online action and one reconnect action while offline, even without a player', () => {
  const app = harness();
  let retries = 0;
  app.props.queueRestore = { retrying:false, network:true, onRetry:async () => { retries++; } };
  const online = nodes(app.render()).find(node => node.props.actionLabel === 'Retry saved queue')!;
  assert.match(online.props.message, /server could not be reached/);
  online.props.action();
  assert.equal(retries, 1);
  assert.deepEqual(app.calls, []);
  app.props.queueRestore.retrying = true;
  const busy = nodes(app.render()).find(node => node.props.actionLabel === 'Retry saved queue')!;
  assert.equal(busy.props.action, undefined);
  assert.match(busy.props.message, /Restoring/);

  app.props.queueRestore.retrying = false;
  app.props.connection = { phase:'error', message:'The server is offline.', serverUrl:'https://fixture.example' };
  app.props.canBuildTimedMix = true;
  const offline = nodes(app.render()).filter(node => node.props.action);
  assert.equal(offline.length, 1);
  assert.equal(offline[0]!.props.actionLabel, 'Retry connection and queue');
  assert.match(offline[0]!.props.message, /The server is offline.*saved queue/);
  offline[0]!.props.action();
  assert.deepEqual(app.calls, [['refresh']]);
  app.props.canBuildTimedMix = false;
  app.props.downloads = { available:true, open:() => {}, enqueue:async () => {} };
  const form = find(app.render(), 'ConnectionForm');
  assert.match(form.props.queueMessage, /saved queue/);
  assert.equal(form.props.onDownloads, app.props.downloads.open);
});

test('cached Home opens the device-code form above offline media, and its cancel and Back leave the grant alone', () => {
  const app = harness();
  app.props.connection = { phase:'error', reapproval:true, serverUrl:'https://fixture.example', message:'Fresh device approval is required.' };
  app.props.canBuildTimedMix = true;
  app.props.onRefresh = () => { app.props.connection.phase = 'approval'; };
  app.props.onCancelReapproval = () => { app.calls.push(['cancel']); app.props.connection.phase = 'error'; };
  app.props.onDisconnect = () => { assert.fail('Cancel cannot sign out'); };
  for (const hardware of [false,true]) {
    const approval = nodes(app.render()).find(node => node.props.actionLabel === 'Approve this device')!;
    assert.equal(approval.props.message, 'Fresh device approval is required.');
    approval.props.action();
    const tree = app.render(), form = find(tree, 'ConnectionForm');
    assert.equal(form.props.connection.phase, 'approval');
    assert.equal(nodes(tree).some(node => node.type === 'HomePane'), false);
    if (hardware) assert.equal(app.back(), true);
    else form.props.onCancelApproval();
  }
  assert.deepEqual(app.calls, [['cancel'],['cancel']]);
});

test('interrupted approval without cached Home fixes the destination to the remembered server', () => {
  const app = harness(), origin = 'https://remembered.example';
  app.props.connection = { phase:'error', reapproval:true, serverUrl:origin };
  app.props.onConnect = url => { assert.equal(url, origin); app.props.connection.phase = 'approval'; };
  const form = () => {
    const node = find(app.render(), 'ConnectionForm');
    return (node.type as unknown as (props:Element['props']) => Element)(node.props);
  };
  const interrupted = form();
  assert.equal(nodes(interrupted).some(node => node.props.accessibilityLabel === 'Your server HTTPS address'), false);
  assert.ok(nodes(interrupted).some(node => node.props.selectable && node.props.children === origin));
  press(interrupted, 'Approve this device');
  const codeForm = form();
  assert.ok(nodes(codeForm).some(node => node.props.accessibilityLabel === 'Device approval code'));
  assert.ok(nodes(codeForm).some(node => node.props.label === 'Cancel'));
  assert.equal(nodes(codeForm).some(node => node.props.label === 'Use a different server'), false);
});

test('every primary tab and spoken detail keeps the same single themed backdrop', () => {
  const app = harness();
  function check(){
    assert.equal(nodes(app.render()).filter(node => node.type === 'CadenceBackdrop').length,1);
  }
  check();
  find(app.render(), 'CadenceTabBar').props.onChange('search');
  check();
  find(app.render(), 'CadenceTabBar').props.onChange('library');
  check();
  press(app.render(), 'Podcasts');
  check();
  press(app.render(), 'Audiobooks');
  const { onDetailChange } = find(app.render(), 'SpokenBrowser').props;
  check();
  onDetailChange('books', 'book');
  check();
  find(app.render(), 'CadenceTabBar').props.onChange('more');
  check();
  find(app.render(), 'CadenceTabBar').props.onChange('library');
  onDetailChange('books', 'detail');
  check();
});

test('media tabs keep the spoken browsers mounted and direct search to the active medium', async () => {
  const app = harness();
  assert.equal(find(app.render(), 'CadenceTabBar').props.value, 'home');
  for (const kind of ['books', 'podcasts']) {
    find(app.render(), 'CadenceTabBar').props.onChange('library');
    press(app.render(), kind === 'books' ? 'Audiobooks' : 'Podcasts');
    const browser = find(app.render(), 'SpokenBrowser');
    assert.equal(browser.props.kind, kind);
    assert.equal(browser.props.active, true);
    await browser.props.actions.checkServer();
    nodes(app.render()).find(node => node.props.label?.startsWith('Search '))!.props.onPress();
    assert.equal(find(app.render(), 'SpokenBrowser').props.searchSignal, 1);
  }
  find(app.render(), 'CadenceTabBar').props.onChange('home');
  assert.ok(find(app.render(), 'HomePane'));
  assert.ok(nodes(app.render(), false).filter(node => node.type === 'SpokenBrowser').every(node => !node.props.active));
  assert.deepEqual(app.calls, [['refresh'], ['refresh']]);
});

test('Library header and dock search open My library and Back restores the originating tab', () => {
  const app = harness();
  const nav = () => find(app.render(), 'CadenceTabBar').props;
  for (const entry of ['header', 'dock']) {
    nav().onChange('library');
    if (entry === 'header') press(app.render(), 'Search my library');
    else nav().onChange('search');
    assert.equal(find(app.render(), 'LibraryBrowser').props.initialSearchSection, 'library');
    assert.equal(app.back(), true);
    assert.equal(nav().value, 'library');
  }
  nav().onChange('home'); nav().onChange('search');
  assert.equal(find(app.render(), 'LibraryBrowser').props.initialSearchSection, 'discover');
});

test('search collections open their exact detail and hardware Back restores the scoped library query', async () => {
  for (const kind of ['album','artist'] as const) {
    const app = harness(), browser = app.props.browser!;
    browser.localSearch = {scope:'owner',online:true,feed:{subscribe:()=>()=>{},getSnapshot:()=>({records:[],loading:false,incomplete:false}),refresh(){}},play:async()=>{}};
    find(app.render(),'CadenceTabBar').props.onChange('library');
    press(app.render(),'Search my library');
    const search = find(app.render(),'LibraryBrowser').props;
    search.onLocalDraft('coast');
    search.onSearchSelection({kind,id:'destination',name:'Coast',title:'Coast'});
    const dest = kind === 'album' ? 'albumTracks' : 'artistTracks';
    assert.deepEqual(JSON.parse(JSON.stringify(app.calls.at(-1))),['browse',{kind:dest,id:'destination'},'Coast']);
    browser.canGoBack=true; browser.snapshot={...browser.snapshot,scope:{kind:dest,id:'destination'}};
    assert.equal(find(app.render(),'CadenceTabBar').props.value,'library');
    assert.ok(app.back());
    const returned=find(app.render(),'LibraryBrowser').props;
    assert.equal(returned.initialSearchSection,'library');assert.equal(returned.localDraft,'coast');
  }
});

test('Home schedules the mixed Library for its own settled session and an immediate tab press cancels the idle mount', () => {
  const app = harness();
  app.props.libraryScope = 'first';
  app.props.catalog.recentLoading = true;
  const shelf = (tree:Element) => nodes(tree, false).find(n => typeof n.type !== 'string' && n.type?.name === 'LibraryPanel' && n.props.children?.type === 'MixedLibrary')!;
  assert.equal(shelf(app.render()).props.warm,false);
  assert.equal(app.idle(),0);
  app.props.catalog.recentLoading = false;
  find(app.render(),'CadenceTabBar').props.onChange('library');
  assert.equal(shelf(app.render()).props.visible,true);
  assert.equal(app.idle(),0);
  find(app.render(),'CadenceTabBar').props.onChange('home');
  app.render();
  assert.equal(app.idle(),1);
  let panel = shelf(app.render());
  assert.equal(panel.props.visible,false);
  assert.equal(panel.props.warm,true);
  assert.equal(panel.props.children.props.active,false);
  app.props.libraryScope = 'second';
  panel = shelf(app.render());
  assert.equal(panel.props.warm,false);
  app.props.playback.snapshot = {...app.props.playback.snapshot, queue:[{id:'song', title:'Song', mediaKind:'music'} as any]};
  find(app.render(),'MiniPlayer').props.onExpand();
  app.render();
  assert.equal(app.idle(),0);
});

test('local Search retains its own inactive browser across Back and hides its parked catalog from accessibility', () => {
  const app = harness();
  const nav = (destination:string) => find(app.render(),'CadenceTabBar').props.onChange(destination);
  const browse = (tree:Element) => nodes(tree,false).filter(n => n.type === 'LibraryBrowser');
  nav('library'); nav('search');
  let tree = app.render();
  let local = find(tree,'LibraryBrowser');
  assert.equal(local.props.active,true);
  assert.equal(local.props.searchMode,true);
  assert.equal(local.props.initialSearchSection,'library');
  assert.ok(nodes(tree,false).some(n => n.props['aria-hidden'] && n.props.pointerEvents === 'none'
    && n.props.importantForAccessibility === 'no-hide-descendants' && n.props.style?.opacity === 0));
  assert.equal(app.back(),true);
  tree = app.render();
  local = browse(tree).find(n => n.props.searchMode)!;
  assert.equal(local.props.initialSearchSection,'library');
  assert.equal(local.props.active,false);
  assert.equal(nodes(tree).some(n => n.type === 'LibraryBrowser'),false);
  nav('home'); nav('search');
  tree = app.render();
  assert.equal(find(tree,'LibraryBrowser').props.initialSearchSection,'discover');
  assert.equal(browse(tree).filter(n => n.props.active && n.props.searchMode).length,1);
});

test('mixed Library stages a single inactive Search only after its own entrance has settled and the foreground is idle', () => {
  const app = harness();
  app.props.libraryScope = 'first';
  const nav = (destination:string) => find(app.render(),'CadenceTabBar').props.onChange(destination);
  const searchPanel = (tree:Element) => nodes(tree,false).find(n => typeof n.type !== 'string' && n.type?.name === 'LibraryPanel'
    && n.props.children?.props?.searchMode && n.props.children.props.initialSearchSection === 'library')!;
  const settled = () => find(app.render(),'MotionScene').props.onSettled();
  nav('library');
  assert.equal(searchPanel(app.render()).props.warm,false);
  assert.equal(app.idle(),0);
  settled();
  app.foreground(false);
  assert.equal(app.idle(),0);
  app.foreground(true);
  nav('more'); app.render();
  assert.equal(app.idle(),0);
  nav('library'); app.render();
  assert.equal(app.idle(),0);
  settled();
  assert.equal(app.idle(),1);
  const warmed = searchPanel(app.render());
  assert.equal(warmed.props.warm,true);
  assert.equal(warmed.props.visible,false);
  assert.equal(warmed.props.children.props.active,false);
  assert.deepEqual(app.calls,[]);
  nav('search');
  assert.equal(searchPanel(app.render()).props.children.props.active,true);
  app.props.libraryScope = 'second';
  assert.equal(searchPanel(app.render()).props.warm,false);
});

test('Home gives its mixed shelf and entrance time to settle before staging local Search, then waits for foreground idle', () => {
  const app=harness();
  app.props.libraryScope='scope';
  const searchPanel=(tree:Element)=>nodes(tree,false).find(n=>typeof n.type!=='string' && n.type?.name==='LibraryPanel'
    && n.props.children?.props?.searchMode && n.props.children.props.initialSearchSection==='library')!;
  let tree=app.render();
  assert.equal(app.idle(),1); // Mixed shelf mounts first.
  tree=app.render();
  app.advance(2000);
  assert.equal(app.idle(),0);
  assert.equal(searchPanel(tree).props.warm,false);
  find(tree,'MotionScene').props.onSettled();
  app.advance(699);
  assert.equal(app.idle(),0);
  app.foreground(false);
  app.advance(1000);
  assert.equal(app.idle(),0);
  app.foreground(true);
  app.advance(699);
  assert.equal(app.idle(),0);
  app.advance(1);
  assert.equal(searchPanel(app.render()).props.warm,false);
  assert.equal(app.idle(),1);
  const warmed=searchPanel(app.render());
  assert.equal(warmed.props.warm,true);
  assert.equal(warmed.props.visible,false);
  assert.equal(warmed.props.children.props.active,false);
  assert.equal(warmed.props.children.props.tabVisible,false);
  assert.deepEqual(app.calls,[]);
});

test('leaving Home during its Search dwell cancels the timer and immediately restores the Library entrance fallback', () => {
  const app=harness();
  app.props.libraryScope='scope';
  let scene=find(app.render(),'MotionScene');
  scene.props.onSettled();
  app.idle();app.render();app.advance(500);
  find(app.render(),'CadenceTabBar').props.onChange('library');
  scene=find(app.render(),'MotionScene');
  app.advance(1000);
  assert.equal(app.idle(),0);
  scene.props.onSettled();
  assert.equal(app.idle(),1);
});

test('idle Search staging excludes detail catalogs, pending pages, offline libraries and player overlays', () => {
  const app = harness();
  app.props.libraryScope = 'scope';
  app.props.browser!.snapshot.scope={kind:'artistTracks', id:'artist'};
  find(app.render(),'CadenceTabBar').props.onChange('library');
  find(app.render(),'MotionScene').props.onSettled();
  assert.equal(app.idle(),0);
  app.props.browser!.snapshot.scope={kind:'albumTracks', id:'album'};
  app.render();assert.equal(app.idle(),0);
  app.props.browser!.snapshot.scope={kind:'tracks',query:''};
  app.props.browser!.snapshot.loading=true;
  app.render();assert.equal(app.idle(),0);
  app.props.browser!.snapshot.loading=false;
  app.props.connection.phase='disconnected';
  app.render();assert.equal(app.idle(),0);
  app.props.connection.phase='connected';
  app.props.playback.snapshot = {...app.props.playback.snapshot, queue:[{id:'song', title:'Song', mediaKind:'music'} as any]};
  find(app.render(),'MiniPlayer').props.onExpand();
  app.render();assert.equal(app.idle(),0);
  find(app.render(),'PlayerModal').props.onClose();
  app.render();assert.equal(app.idle(),1);
});

test('Music search and the global queue open distinct destinations', () => {
  const app = harness();
  nodes(app.render()).find(node => node.props.label === 'Search Music')!.props.onPress();
  assert.equal(find(app.render(), 'LibraryBrowser').props.initialSearchSection, 'discover');
  assert.ok(!nodes(app.render()).some(node => node.props.label === 'Open menu'));
  find(app.render(), 'CadenceTabBar').props.onChange('more');
  nodes(app.render()).find(node => node.props.label === 'Requests')!.props.onPress();
  assert.equal(find(app.render(), 'LibraryBrowser').props.initialSearchSection, 'requests');
  assert.equal(find(app.render(), 'LibraryBrowser').props.searchMode, true);
  assert.equal(app.back(), true);
  assert.equal(find(app.render(), 'CadenceTabBar').props.value, 'more');
});

test('More on cover and unfolded screens returns from Settings or Downloads to the active media screen', () => {
  for (const width of [360, 707]) {
    const app = harness(width);
    app.props.downloads = { available: true, open() {}, async enqueue() {} };
    app.props.renderTool = (page, back) => ({ type: 'Embedded', props: { page, back } } as any);
    const nav = () => find(app.render(), 'CadenceTabBar').props;
    nav().onChange('library'); press(app.render(), 'Podcasts');
    nav().onChange('more');
    assert.equal(nav().value, 'more');
    assert.ok(!nodes(app.render()).some(node => node.type === 'Modal'));
    assert.ok(!nodes(app.render()).some(node => node.props.label === 'Import from YouTube'));
    assert.ok(!nodes(app.render()).some(node => node.props.label === 'Settings'));
    press(app.render(), 'Appearance');
    assert.ok(find(app.render(), 'SettingsPane'));
    assert.equal(app.back(), true);
    assert.equal(nav().value, 'more');
    press(app.render(), 'Downloads');
    assert.equal(find(app.render(), 'Embedded').props.page, 'downloads');
    assert.equal(app.back(), true);
    assert.equal(nav().value, 'more');
    assert.equal(app.back(), true);
    assert.equal(nav().value, 'library');
    assert.equal(find(app.render(), 'SpokenBrowser').props.active, true);
  }
});

test('audiobook Requests from More opens the book request flow and keeps the music library out of search', () => {
  const app = harness();
  const nav = () => find(app.render(), 'CadenceTabBar').props;
  nav().onChange('library'); press(app.render(), 'Audiobooks');
  nav().onChange('more');
  press(app.render(), 'Requests');
  assert.equal(nav().value, 'library');
  const browser = find(app.render(), 'SpokenBrowser');
  assert.equal(browser.props.kind, 'books');
  assert.equal(browser.props.requestsSignal, 1);
});

test('pasting a single video opens the same import preview without submitting audio', () => {
  const app = harness();
  const unused = async (): Promise<never> => { throw new Error('Preview should not submit a request'); };
  app.props.browser!.musicRequests = {
    scopeKey: 'library', enabled: true, options: unused, list: unused, search: unused,
    create: unused, get: unused, onPlayReady: unused, checkServer: unused,
  };
  app.props.onPlayImported = unused;
  app.props.onViewImported = unused;
  const button = (label: string) => nodes(app.render()).find(node => node.props.label === label)!.props;
  find(app.render(), 'CadenceTabBar').props.onChange('more');
  button('Import from YouTube').onPress();
  const input = () => nodes(app.render()).find(node => node.props.accessibilityLabel === 'YouTube video link')!.props;
  input().onChangeText('https://example.com/watch?v=x54O7-kWNzo');
  assert.equal(button('Preview video').disabled, true);
  button('Close import').onPress();
  assert.equal(find(app.render(), 'CadenceTabBar').props.value, 'more');
  assert.ok(!nodes(app.render()).some(node => node.props.accessibilityLabel === 'YouTube video link'));
  button('Import from YouTube').onPress();
  assert.equal(input().value, '');
  input().onChangeText('https://youtu.be/x54O7-kWNzo?si=example');
  button('Preview video').onPress();
  const shared = find(app.render(), 'SharedMusic').props;
  assert.equal(shared.manualVideoUrl, 'https://www.youtube.com/watch?v=x54O7-kWNzo');
  shared.onCloseManual();
  assert.equal(find(app.render(), 'SharedMusic').props.manualVideoUrl, undefined);
});

test('Liked Songs opens directly inside the shell with an available player and a return path', () => {
  const app = harness();
  app.props.playback.snapshot = {...app.props.playback.snapshot, queue:[{id:'song', title:'Song', mediaKind:'music'} as any]};
  app.props.onDiscovery = () => {};
  app.props.renderTool = (page, back) => ({type:'Embedded',props:{page,back}} as any);
  find(app.render(), 'HomePane').props.onLikedSongs();
  const tree = app.render();
  assert.equal(find(tree,'Embedded').props.page,'liked');
  assert.ok(find(tree,'MiniPlayer'));
  find(tree,'Embedded').props.back();
  assert.ok(find(app.render(),'HomePane'));
});

test('alternate places are available on the player without a listening review prompt', () => {
  const app = harness();
  const places = { entity: { kind: 'books' as const, id: 'book' }, current: '2:19', alternatives: [] };
  app.props.listening = { savedPlaces: places };
  const tree = app.render();
  assert.ok(!nodes(tree).some(node => node.type === 'Notice'));
  assert.equal(find(tree, 'PlayerModal').props.savedPlaces, places);
});

test('all Library media keep the same masthead, tab order, selected state and contextual add', () => {
  const app = harness();
  find(app.render(), 'CadenceTabBar').props.onChange('library');
  const labels = ['Music', 'Audiobooks', 'Podcasts', 'All'];
  for (const [index, label] of [...labels, 'Music'].entries()) {
    if (index) press(app.render(), label);
    const screen = app.render();
    const tabs = nodes(screen).filter(n => n.props.accessibilityRole === 'tab' && labels.includes(n.props.accessibilityLabel));
    assert.deepEqual(tabs.map(n => n.props.accessibilityLabel), labels);
    assert.deepEqual(tabs.filter(n => n.props.accessibilityState.selected).map(n => n.props.accessibilityLabel), [label]);
    assert.equal(nodes(screen).filter(n => n.type === 'Title' && n.props.children === 'Library').length, 1);
    if (label === 'Audiobooks' || label === 'Podcasts') {
      press(screen, label === 'Audiobooks' ? 'Add an audiobook' : 'Add a podcast');
      const spoken = find(app.render(), 'SpokenBrowser').props;
      assert.equal(spoken.kind, label === 'Audiobooks' ? 'books' : 'podcasts');
      assert.equal(spoken.addSignal, 1);
    } else assert.equal(find(screen, 'MixedLibrary').props.showAll, label === 'All');
  }
});

test('choosing a parked spoken collection opens its shelf and consumes old search and add intents', () => {
  const app = harness(), nav = () => find(app.render(), 'CadenceTabBar').props;
  nav().onChange('library');
  press(app.render(), 'Podcasts');
  press(app.render(), 'Add a podcast');
  find(app.render(), 'SpokenBrowser').props.onDetailChange('podcasts', 'detail');
  nav().onChange('more');
  assert.equal(nav().value, 'more');
  assert.equal(app.back(), true);
  assert.equal(find(app.render(), 'SpokenBrowser').props.addSignal, 1);
  nav().onChange('library');
  press(app.render(), 'Podcasts');
  assert.equal(find(app.render(), 'SpokenBrowser').props.addSignal, 0);
  assert.ok(nodes(app.render()).some(node => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === 'Podcasts' && node.props.accessibilityState.selected));
});

test('every album Back control returns directly to the originating mixed Library', () => {
  for (const control of ['header', 'detail', 'hardware']) {
    const app = harness(), browser = app.props.browser!;
    let popped = 0;
    browser.onBack = () => { popped++; };
    find(app.render(), 'CadenceTabBar').props.onChange('library');
    find(app.render(), 'MixedLibrary').props.onAlbum({id: 'album', title: 'Selected'});
    assert.equal(app.calls[0]?.[4], 'mixedLibrary');
    browser.snapshot.scope = {kind:'albumTracks', id:'album'};
    browser.canGoBack = true; browser.backToMixedLibrary = true;
    const detail = app.render();
    if (control === 'header') press(detail, 'Back to music or library');
    else if (control === 'detail') find(detail, 'LibraryBrowser').props.onBack();
    else assert.equal(app.back(), true);
    assert.equal(popped, 1);
    assert.ok(find(app.render(), 'MixedLibrary'));
  }
});

test('cover and unfolded navigation open the same full player and preserve queue identity', async () => {
  for (const width of [360, 707]) {
    const app = harness(width);
    app.props.playback.snapshot = {...app.props.playback.snapshot, queue:[{id:'song', title:'Song', mediaKind:'music'} as any]};
    const tree = app.render();
    assert.equal(find(tree, 'CadenceTabBar').props.width, undefined);
    const children = nodes(tree);
    assert.ok(children.indexOf(find(tree, 'CadenceTabBar')) > children.indexOf(find(tree, 'MiniPlayer')));
    find(app.render(), 'MiniPlayer').props.onExpand();
    const player = find(app.render(), 'PlayerModal');
    assert.equal(player.props.visible, true);
    assert.equal(player.props.onMenu, undefined);
    await player.props.commands.selectQueueItem(3, 'expected-part', false, 30);
    assert.deepEqual(app.calls, [['select', 3, 'expected-part', false, 30]]);
    player.props.onClose();
    assert.equal(find(app.render(), 'PlayerModal').props.visible, false);
  }
});

test('a Home jacket keeps Home mounted behind an isolated detail and opening it leaves the audio queue alone', async () => {
  const app = harness();
  app.props.libraryScope = 'first';
  let resumeCount = 0;
  app.props.catalog.onPlayRecent = async () => { resumeCount++; };
  const source = {item:{id:'book',title:'Morning Star',mediaKind:'audiobook'}, anchor:{current:null}, setHidden() {}};
  find(app.render(), 'HomePane').props.onOpenBook(source);
  let tree = app.render();
  const route = find(tree, 'BookCoverRoute');
  assert.equal(route.props.source, source);
  assert.equal(resumeCount, 0);
  assert.equal(find(tree, 'PlayerModal').props.visible, false);
  const behind = nodes(tree, false).find(n => n.props.importantForAccessibility === 'no-hide-descendants'
    && n.props.pointerEvents === 'none' && n.props['aria-hidden']);
  assert.ok(behind); find(behind, 'HomePane');
  await route.props.actions.playRecent(source.item);
  assert.equal(resumeCount, 1);
  find(app.render(), 'PlayerModal').props.onClose();
  route.props.onClose();
  tree = app.render();
  assert.ok(find(tree, 'HomePane')); assert.equal(find(tree, 'CadenceTabBar').props.value, 'home');
  find(tree, 'HomePane').props.onOpenBook(source);
  app.props.libraryScope = 'second';
  assert.ok(!nodes(app.render()).some(n => n.type === 'BookCoverRoute'));
});


test('empty playback shows page shortcuts and a tab from the open player closes it in place', () => {
  const app = harness();
  const initial = app.render();
  assert.ok(!nodes(initial).some(n => n.type === 'MiniPlayer'));
  press(initial, 'Music');
  assert.equal(find(app.render(),'CadenceTabBar').props.value,'library');
  app.props.playback.snapshot = {...app.props.playback.snapshot, queue:[{id:'song', title:'Song', mediaKind:'music'} as any]};
  find(app.render(),'MiniPlayer').props.onExpand();
  assert.equal(find(app.render(),'DockUpper').props.open,true);
  find(app.render(),'CadenceTabBar').props.onChange('more');
  const closed = app.render();
  assert.equal(find(closed,'FloatingPlayer').props.open,false);
  assert.equal(find(closed,'CadenceTabBar').props.value,'more');
});

test('Library plus goes straight to Find music, and See all preserves spoken listening history', () => {
  const app=harness();
  find(app.render(),'HomePane').props.onShowRecent();
  assert.equal(find(app.render(),'MixedLibrary').props.showAll,true);
  press(app.render(),'Find music to add');
  assert.equal(find(app.render(),'LibraryBrowser').props.initialSearchSection,'discover');
  assert.equal(app.back(),true);
  assert.equal(find(app.render(),'CadenceTabBar').props.value,'library');
});
