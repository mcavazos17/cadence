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
  const react = { __esModule: true, default: {}, memo: (fn: unknown) => fn,
    useRef: (value: unknown) => { const index = cursor++; return slots[index] ??= { current: value }; },
    useCallback: (fn: unknown) => fn, useMemo: (fn: () => unknown) => fn(),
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
    useWindowDimensions: () => ({ width, fontScale: 1 }), Platform: { OS: 'android' },
    ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'KeyboardAvoidingView', 'Pressable', 'Modal', 'ScrollView', 'StatusBar', 'TextInput', 'View'].map(name => [name, name])) };
  const modules: Record<string, unknown> = {
    './MidnightBackdrop':{MidnightBackdrop:'MidnightBackdrop'}, './BookCoverRoute':{BookCoverRoute:'BookCoverRoute'}, './CadenceBackdrop':{CadenceBackdrop:'CadenceBackdrop'},
    './MixedLibrary': { MixedLibrary: 'MixedLibrary' }, './CadenceTabBar': { CadenceTabBar: 'CadenceTabBar' }, './palettes': { palettes },
    './GlassSheet': { GlassSheet: 'Modal', SheetScrollView: 'ScrollView' }, './SheetConfirmation': { SheetConfirmation: 'SheetConfirmation' },
    './glass': { glassMaterial: () => ({}) },
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, 'react-native': rn,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ left: 0, right: 0, top: 26, bottom: 24 }) },
    './components': Object.fromEntries(['ActionButton', 'Artwork', 'IconButton', 'Label', 'Notice', 'Title'].map(name => [name, name])),
    './Icons': { Icon: 'Icon', CadenceMark: 'CadenceMark' },
    './Player': { LiveMiniPlayer: 'MiniPlayer', PlayerPanel: 'PlayerPanel', PlayerModal: 'PlayerModal', QueueModal: 'QueueModal' },
    './theme': { CadenceThemeProvider: 'Theme', useCadenceTheme: () => ({ colors: {}, appearance: 'dark' }) },
    './ThemePicker': { ThemePicker: 'ThemePicker' },
    './SharedMusic': { SharedMusic: 'SharedMusic' },
    '../music-requests/youtube': { youtubeVideoId, youtubeWatchUrl },
    './Motion': { MotionSelection: 'MotionSelection', MotionScene: 'MotionScene', MotionPressable: 'MotionPressable' },
    'expo-router': {usePathname: () => '/'}, './PlaybackOptions': {PlaybackOptions:'PlaybackOptions'}, './layout': { mediaRailWidth },
    './LibraryBrowser': { LibraryBrowser: 'LibraryBrowser' }, './SpokenBrowser': { SpokenBrowser: 'SpokenBrowser' },
    './HomePane': { HomePane: 'HomePane', MusicStartupSkeleton: 'MusicStartupSkeleton', mediaSections: [{kind:'music',label:'Music',icon:'music'},{kind:'podcasts',label:'Podcasts',icon:'podcast'},{kind:'books',label:'Audiobooks',icon:'book'}] },
  };
  const exports: Record<string, any> = {};
  runInNewContext(compiled, { exports, require: (name: string) => { if (!(name in modules)) throw new Error(name); return modules[name]; } });
  const props: ProofScreenProps = {
    connection: { phase: 'connected', serverLabel: 'Fixture' }, catalog: { tracks: [], loading: false },
    playback: { snapshot: { queue: [], index: 0, status: 'idle', positionSeconds: 0, durationSeconds: 0 }, commands: {
      play: async () => {}, pause: async () => {}, seek: async () => {}, next: async () => {}, previous: async () => {},
      selectQueueItem: async (index, expectedId) => { calls.push(['select', index, expectedId]); },
    } },
    spoken: { capabilities: [], request: async () => { throw new Error('Legacy server must not be queried'); }, play: async () => {} },
    browser: { snapshot: { scope: { kind: 'albums' }, items: [], total: 0, revision: 0, loading: false, loadingMore: false }, title: 'Music', canGoBack: false,
      onBrowse: async (...args) => { calls.push(['browse', ...args]); }, onBack: async () => {} },
    themePreference: 'dark', onThemePreferenceChange: () => {}, onConnect: () => {}, onEnroll: () => {},
    onRefresh: () => { calls.push(['refresh']); }, onLoadMore: () => {}, onPlayTrack: () => {}, onDisconnect: () => {},
  };
  return { props, calls,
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

test('the shell owns the audiobook backdrop only while book details are visible', () => {
  const app = harness();
  find(app.render(), 'CadenceTabBar').props.onChange('library');
  press(app.render(), 'Books');
  const { onDetailChange } = find(app.render(), 'SpokenBrowser').props;
  const hasHorizon = () => nodes(app.render()).some(node => node.type === 'MidnightBackdrop');
  assert.equal(hasHorizon(), false);
  onDetailChange('books', 'book');
  assert.equal(hasHorizon(), true);
  find(app.render(), 'CadenceTabBar').props.onChange('more');
  assert.equal(hasHorizon(), false);
  find(app.render(), 'CadenceTabBar').props.onChange('library');
  onDetailChange('books', 'detail');
  assert.equal(hasHorizon(), false);
});

test('media tabs keep the spoken browsers mounted and direct search to the active medium', async () => {
  const app = harness();
  assert.equal(find(app.render(), 'CadenceTabBar').props.value, 'home');
  for (const kind of ['books', 'podcasts']) {
    find(app.render(), 'CadenceTabBar').props.onChange('library');
    press(app.render(), kind === 'books' ? 'Books' : 'Podcasts');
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
  nav().onChange('library'); press(app.render(), 'Books');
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

test('Library opens the mixed list, filters by media and returns to All', () => {
  const app = harness();
  find(app.render(), 'CadenceTabBar').props.onChange('library');
  assert.ok(find(app.render(), 'MixedLibrary'));
  press(app.render(), 'Books');
  assert.equal(find(app.render(), 'SpokenBrowser').props.kind, 'books');
  press(app.render(), 'All');
  assert.ok(find(app.render(), 'MixedLibrary'));
});

test('cover and unfolded navigation open the same full player and preserve queue identity', async () => {
  for (const width of [360, 707]) {
    const app = harness(width);
    const tree = app.render();
    assert.equal(find(tree, 'CadenceTabBar').props.width, undefined);
    const children = nodes(tree);
    assert.ok(children.indexOf(find(tree, 'CadenceTabBar')) > children.indexOf(find(tree, 'MiniPlayer')));
    find(app.render(), 'MiniPlayer').props.onExpand();
    const player = find(app.render(), 'PlayerModal');
    assert.equal(player.props.visible, true);
    assert.equal(player.props.onMenu, undefined);
    await player.props.commands.selectQueueItem(3, 'expected-part');
    assert.deepEqual(app.calls, [['select', 3, 'expected-part']]);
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
