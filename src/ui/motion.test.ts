import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { palettes, validTheme } from './palettes';
import { DiscoveryBrowser, likedSongLink } from './discovery-browser';
import { bookTimeline } from '../listening/book-timeline';
import * as historyLabels from './spotify-history-label';
import { glassMaterial } from './glass';
import { savedTracksId } from '../session/discovery-wire';

type Node = { type: string; props: Record<string, any> };
const jsx = (type: string, props: Node['props']) => ({ type, props });
function load(file: string, modules: Record<string, any>) {
  const exports: Record<string, any> = {};
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX} }).outputText;
  runInNewContext(compiled, {exports, require: (id: string) => {
    if (id === 'react/jsx-runtime') return {jsx, jsxs: jsx};
    if (!(id in modules)) throw new Error(id);
    return modules[id];
  }});
  return exports;
}

function findElement(node: any, match: (node: any) => boolean): any {
  if (Array.isArray(node)) return node.map(child => findElement(child, match)).find(Boolean);
  if (!node?.props) return undefined;
  if (match(node)) return node;
  return [node.props.children].flat().map(child => findElement(child, match)).find(Boolean);
}

test('Spotify actions reflow under track details for enlarged text and narrow viewports', async () => {
  let size = {width: 390, fontScale: 1};
  const opened: string[] = [];
  const module = load('./DiscoveryLibrary.tsx', {
    react: {useState: (v: any) => [typeof v === 'function' ? v() : v, () => {}], useRef: (v: any) => ({current: v}),
      useCallback: (fn: any) => fn, useEffect: () => {}, useSyncExternalStore: (_: any, snapshot: () => any) => snapshot()},
    'react-native': {View: 'View', FlatList: 'FlatList', StyleSheet: {create: (value: any) => value},
      useWindowDimensions: () => size, Linking: {openURL: async (url: string) => { opened.push(url); }}},
    'react-native-safe-area-context': {}, '../session/discovery-wire': {savedTracksId},
    './RediscoveryMix': {RediscoveryMix:'RediscoveryMix'}, './spotify-history-label': historyLabels,
    './discovery-browser': {DiscoveryBrowser, likedSongLink}, './theme': {useCadenceTheme: () => ({colors: palettes.dark.colors, material: glassMaterial(palettes.dark.colors, 'dark')})},
    './components': {}, './Icons': {}, './Motion': {}, './SelectedReleases': {}, './SpotifyLikesReview': {},
  });
  const url = 'https://open.spotify.com/track/0123456789012345678901';
  for (const [width, fontScale, stacked] of [[390, 1, false], [390, 2, true], [320, 1, true]] as const) {
    size = {width, fontScale};
    const screen = module.DiscoveryLibrary({initial:'liked', supported:true, actions:{enabled:false}});
    const collection = findElement(screen, node => node.type?.name === 'Collection');
    const list = findElement(collection.type(collection.props), node => node.type === 'FlatList');
    const row = list.props.renderItem({index:0, item:{type:'slot',item:{title:'Song',artist:'Artist',status:'missing',spotifyTrackUrl:url}}});
    const link = findElement(row, node => node.props.accessibilityRole === 'link');
    const rowStyle = Object.assign({}, ...row.props.style);
    const linkStyle = Object.assign({}, ...link.props.style);
    assert.equal(rowStyle.flexDirection, stacked ? 'column' : 'row');
    assert.equal(linkStyle.maxWidth, stacked ? '100%' : 90);
    assert.ok(linkStyle.minHeight >= 48 && linkStyle.minWidth >= 48);
    assert.equal(link.props.accessibilityLabel, 'Open Song by Artist in Spotify');
    await link.props.onPress();
  }
  assert.deepEqual(opened, [url, url, url]);
});

test('Liked Songs preserves its title, summary and three icon filters across Missing, Playable and Back', () => {
  let cursor = 0;
  const state: any[] = [];
  const reviewApi = { list: () => { throw new Error('Reviews only load after opening Missing'); } };
  const ui = load('./DiscoveryLibrary.tsx', {
    react: { useState: (initial: any) => {
      const slot = cursor++;
      if (slot >= state.length) state.push(typeof initial === 'function' ? initial() : initial);
      return [state[slot], (value: any) => { state[slot] = value; }];
    }, useCallback: (fn: any) => fn, useEffect() {}, useRef: (value: any) => ({ current: value }),
    useSyncExternalStore: (_: unknown, get: () => unknown) => get() },
    'react-native': { View: 'View', FlatList: 'FlatList', StyleSheet: { create: (v: any) => v },
      useWindowDimensions: () => ({ width: 390, fontScale: 1 }) },
    'react-native-safe-area-context': {}, '../session/discovery-wire': { savedTracksId },
    './RediscoveryMix': {RediscoveryMix:'RediscoveryMix'}, './spotify-history-label': historyLabels,
    './discovery-browser': { DiscoveryBrowser, likedSongLink }, './theme': { useCadenceTheme: () => ({ colors: palettes.dark.colors, material: glassMaterial(palettes.dark.colors, 'dark') }) },
    './components': {}, './Icons': {}, './Motion': {}, './SelectedReleases': {}, './SpotifyLikesReview': { SpotifyLikesReview: 'Reviews' },
  });
  function render(enabled: boolean) {
    cursor = 0;
    return ui.DiscoveryLibrary({ initial: 'liked', supported: true, actions: { enabled: false }, reviewApi: enabled ? reviewApi : undefined });
  }
  function content(tree: any) {
    const collection = findElement(tree, node => node.type?.name === 'Collection');
    return collection.type(collection.props);
  }
  function header(tree: any) {
    return findElement(content(tree), node => node.type === 'FlatList').props.ListHeaderComponent;
  }
  function tab(tree: any, name: string) {
    return findElement(tree, n => n.props.accessibilityRole === 'radio' && !!findElement(n.props.children, c => c.props.children === name));
  }
  let filters = header(render(false));
  assert.equal(tab(filters, 'All songs').props.accessibilityState.checked, true);
  assert.equal(tab(filters, 'Missing'), undefined);
  filters = header(render(true));
  assert.equal(tab(filters, 'Playable in Cadence').props.accessibilityState.checked, false);
  tab(filters, 'Missing').props.onPress();
  const reviews = content(render(true));
  assert.equal(reviews.type, 'Reviews');
  assert.equal(reviews.props.api, reviewApi);
  const gallery = reviews.props.gallery;
  assert.ok(findElement(gallery.heading, n => n.props.children === 'Liked Songs'));
  assert.ok(findElement(gallery.header, n => n.props.children === 'From Spotify'));
  assert.equal(tab(gallery.header, 'Missing').props.accessibilityState.checked, true);
  for (const name of ['All songs','Missing','Playable in Cadence']) {
    const normal = tab(filters, name), review = tab(gallery.header, name);
    assert.deepEqual(review.props.style[0], normal.props.style[0]);
    assert.equal(review.props.children[0].props.name, normal.props.children[0].props.name);
  }
  tab(gallery.header, 'Playable in Cadence').props.onPress();
  assert.equal(tab(header(render(true)), 'Playable in Cadence').props.accessibilityState.checked, true);
  tab(header(render(true)), 'Missing').props.onPress();
  content(render(true)).props.onBack();
  assert.equal(tab(header(render(true)), 'Playable in Cadence').props.accessibilityState.checked, true);
  tab(header(render(true)), 'Missing').props.onPress();
  tab(content(render(true)).props.gallery.header, 'All songs').props.onPress();
  assert.equal(tab(header(render(true)), 'All songs').props.accessibilityState.checked, true);
});

function musicHomeFixture(width = 390, fontScale = 1) {
  return load('./HomePane.tsx', {
    './glass':{glassMaterial:()=>({})},
    './spotify-history-label': historyLabels,
    './ListeningShelf': { ResumeSpotlight: 'Spotlight', MediaRow: 'MediaRow', ListenArtwork: 'ListenArtwork', mediaLabel: {music:'Song', audiobook:'Audiobook', podcast:'Podcast'} },
    './GlassSheet': { GlassSheet: 'Sheet', SheetScrollView: 'SheetScroll' },
    react: { useState: () => [undefined, () => {}] }, 'react-native': { View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: (style: unknown) => style },
      useWindowDimensions: () => ({ width, fontScale }) },
    './theme': { useCadenceTheme: () => ({ colors: palettes.dark.colors, material: glassMaterial(palettes.dark.colors, 'dark') }) },
    './LoadingSkeleton': { SkeletonGroup: 'LoadingRegion', SkeletonBlock: 'Shape' },
    './components': { Title: 'Title', SectionHeading: 'Heading', Label: 'Label', CollectionLink: 'Link', ActionButton: 'Button', Artwork: 'Artwork' },
    './Motion': { MotionPressable: 'Press' }, './Icons': {},
  });
}

test('Home reserves the spotlight until recent history settles and keeps known entries playable during refresh', () => {
  for (const [width, scale] of [[390, 1], [768, 1.5]]) {
    const {HomePane, MusicStartupSkeleton} = musicHomeFixture(width, scale);
    const played: string[] = [];
    const book = { id: 'book', mediaKind: 'audiobook', title: 'Morning Star' };
    const song = { id: 'song', mediaKind: 'music', title: 'Tongue' };
    const props = { recentLoading: true, albumsLoading: false, loading: false, tracks: [], albums: [{id:'album', title:'An album'}],
      onOpenAlbum: () => {}, onPlayRecent: (item: {id:string}) => played.push(item.id) };
    const pending = HomePane(props);
    assert.ok(findElement(pending, n => n.props.label === 'Loading recently played'));
    assert.ok(findElement(MusicStartupSkeleton(), n => n.props.label === 'Loading home'));
    assert.ok(!findElement(pending, n => n.props.accessibilityLabel === 'Open album An album'));
    const loaded = HomePane({...props, recentListens: [book, song]});
    const hero = findElement(loaded, n => n.type === 'Spotlight');
    assert.equal(hero.props.item, book); hero.props.onPlay();
    findElement(loaded, n => n.type === 'MediaRow' && n.props.title === 'Tongue').props.onPress();
    assert.deepEqual(played, ['book', 'song']);
    const empty = HomePane({...props, recentLoading:false});
    assert.ok(findElement(empty, n => n.props.accessibilityLabel === 'Open album An album'));
  }
});

function playerFixture(fontScale = 1) {
  const colors = palettes.cyberpunk.colors;
  return load('./Player.tsx', {
    './DeleteTrackAction': { DeleteTrackAction: 'DeleteTrackAction' },
    '../playback': {}, './SongRail': { SongRail: 'SongRail' }, '../cast/CastOutputButton': { CastOutputButton: 'CastOutputButton' },
    react: { memo: (fn: unknown) => fn, useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn, useState: (value: unknown) => [value, () => {}] },
    'react-native': { Platform: { OS: 'android' }, useWindowDimensions: () => ({fontScale, height: 844}), StyleSheet: { create: (value: unknown) => value }, View: 'View' },
    '@react-native-community/slider': { __esModule: true, default: 'NativeSlider' },
    './theme': { useCadenceTheme: () => ({ colors, appearance: 'dark', material: {} }) },
    './GlassSheet': { GlassSheet: 'GlassSheet', SheetScrollView: 'ScrollView', SheetFlatList: 'FlatList' }, './glass': { glassMaterial: () => ({}) },
    './components': {durationLabel: String}, './Icons': {}, './Motion': {}, './PlaybackOptions': { PlaybackOptionsSheet: 'PlaybackOptionsSheet' },
    '../playback/controls': {DEFAULT_CONTROLS: {skipForwardSeconds: 30, skipBackwardSeconds: 15}}, './Bookmarks': {}, './ListeningNotes': {},
    './MidnightBackdrop': { MidnightBackdrop: 'MidnightBackdrop' }, './SourceFacts': { usePlayerSource: () => ({}), SourceFacts: 'SourceFacts' }, './PlayerVisuals': { PlayerArtistCard: 'ArtistCard' },
    './SavedPlaces': { SavedPlaces: 'SavedPlaces' }, '../listening/book-timeline': {bookTimeline},
  });
}

test('the player uses the editorial stage photo when a track has no verified artist portrait or biography', () => {
  let lookup = false, opened = false;
  const { PlayerArtistCard } = load('./PlayerVisuals.tsx', {
    react: { memo: (fn: unknown) => fn, useEffect: (fn: () => void) => fn(), useState: () => [undefined, () => {}] },
    'react-native': { View: 'View', Pressable: 'Button', Image: 'Image', useWindowDimensions: () => ({ fontScale: 1 }),
      StyleSheet: { create: (value: unknown) => value } }, 'react-native-svg': {},
    '../artwork/cache': { artworkScope: () => undefined },
    '../metadata/native': { musicMetadataGeneration: () => 1, sharedArtistProfile: () => { lookup = true; } },
    '../metadata/provider': {}, './ArtistProfile': { useProfileImage: () => ({}) },
    './components': { Label: 'Label' }, './Icons': {}, './theme': {}, '../../assets/player-stage.jpg': 'stage-photo',
  });
  const tree = PlayerArtistCard({ artist: 'Artist', onOpen: () => { opened = true; } });
  assert.equal(lookup, false);
  assert.equal(findElement(tree, node => node.type === 'Image').props.source, 'stage-photo');
  assert.ok(findElement(tree, node => node.props.children === 'Artist'));
  assert.equal(findElement(tree, node => node.props.numberOfLines === 3), undefined);
  findElement(tree, node => node.props.accessibilityLabel === 'Open artist profile for Artist').props.onPress();
  assert.equal(opened, true);
});

test('the player keeps queue text inset and lets enlarged count labels stack inside the open-queue control', () => {
  for (const fontScale of [1, 1.6]) {
    let opened = false;
    const panel = playerFixture(fontScale).PlayerPanel({ commands: {}, onQueue: () => { opened = true; }, snapshot: {
      status: 'paused', index: 0, positionSeconds: 0, durationSeconds: 60,
      queue: ['Current', 'Next'].map(title => ({ id: title, title, mediaKind: 'music' })),
    } });
    const button = findElement(panel, node => node.props.accessibilityLabel === 'View queue');
    const [labels, arrow] = button.props.children;
    assert.ok(button.props.style.minHeight >= 48 && button.props.style.paddingVertical > 0);
    assert.equal(Object.assign({}, ...labels.props.style).flexDirection, fontScale === 1 ? 'row' : 'column');
    assert.deepEqual(Array.from(labels.props.children, (child: Node) => child.props.children), ['Up next', 1]);
    assert.equal(arrow.props.name, 'chevron');
    button.props.onPress();
    assert.equal(opened, true);
  }
});

test('a shuffled queue remains navigable at the final catalog index', () => {
  const queue = ['First', 'Second', 'Third'].map((title, index) => ({ id: String(index), title, mediaKind: 'music' }));
  const panel = playerFixture().PlayerPanel({ commands: {}, onQueue() {}, snapshot: {
    status: 'paused', index: 2, positionSeconds: 0, durationSeconds: 60, queue,
    controls: { shuffle: true, repeat: 'off' },
  } });
  assert.ok(findElement(panel, node => node.props.children === 'Shuffle on · 3 tracks'));
  assert.equal(findElement(panel, node => node.props.label === 'Next track').props.disabled, false);
  assert.equal(findElement(panel, node => node.props.item?.id === '0').props.index, 0);
});

test('the animated song rail follows playback while the native slider owns seeking and accessibility', () => {
  const player = playerFixture();
  let queueOpened = false;
  const panel = player.PlayerPanel({ commands: {}, onQueue: () => { queueOpened = true; }, onCredit: () => {}, snapshot: {
    status: 'playing', index: 0, positionSeconds: 5, durationSeconds: 60,
    queue: [{ id: 'song', mediaKind: 'music', title: 'Track', artist: 'Artist', albumTitle: 'Album' }],
  } });
  const findControl = (label: string) => findElement(panel, node => node.props.accessibilityLabel === label);
  const queueButton = findElement(panel, node => node.props.name === 'queue' && node.props.label?.startsWith('View queue'));
  assert.ok(queueButton);
  queueButton.props.onPress();
  assert.equal(queueOpened, true);
  for (const label of ['View artist Artist', 'View album Album']) {
    const target = findControl(label);
    assert.ok(target, label);
    const style = Object.assign({}, ...[target.props.style].flat());
    assert.ok(style.minWidth >= 48 && style.minHeight >= 48, label);
  }
  const seek = findControl('Playback position');
  assert.ok(seek);
  const [rail, native] = seek.type(seek.props).props.children;
  assert.equal(rail.type, 'SongRail');
  assert.equal(rail.props.running, true);
  assert.equal(rail.props.seconds, 5);
  assert.equal(rail.props.duration, 60);
  assert.equal(native.type, 'NativeSlider');
  assert.equal(native.props.maximumTrackTintColor, 'transparent');
  assert.equal(native.props.accessibilityValue.now, 5);
  assert.equal(native.props.onSlidingComplete, seek.props.onSlidingComplete);
});

test('the book desk seeks embedded chapters in their own file and uses the full book for overall progress', async () => {
  const first = {id: 'a', title: 'First', durationSeconds: 70};
  const second = {id: 'b', title: 'Second', durationSeconds: 30, chapters: [{title: 'Arrival', startSeconds: 0}, {title: 'Departure', startSeconds: 10}]};
  const calls: (string | number)[] = [];
  const panel = playerFixture().PlayerPanel({
    commands: {seek: async (value: number) => calls.push(value), play: async () => calls.push('play')}, onQueue: () => {},
    snapshot: {status: 'playing', index: 0, positionSeconds: 5, durationSeconds: 30, queue: [{...second, mediaKind: 'audiobook'}]},
    book: {entry: second, parts: [second], allParts: [first, second], completeBook: true, collectionTitle: 'Miles'},
    bookmarks: {jump: async (part: string, position: number) => calls.push(part, position)},
    savedPlaces: { places: [] },
  });
  const control = (label: string) => findElement(panel, node => node.props.accessibilityLabel === label);
  assert.equal(control('Book progress').props.accessibilityValue.now, 75);
  assert.ok(findElement(panel, node => node.type === 'SavedPlaces'));
  assert.equal(findElement(panel, node => node.type === 'ArtistCard'), undefined);
  assert.equal(control('Playback position').props.maximumValue, 10);
  const timer = findElement(panel, node => node.type === 'PlaybackOptionsSheet').props.chapter;
  assert.equal(timer.title, 'Arrival');
  assert.equal(timer.endSeconds, 10);
  control('Play chapter 3, Departure').props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  control('Play chapter 1, First').props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [10, 'play', 'a', 0]);
});

test('book and podcast rails follow the current section while native seeks use file time', async () => {
  const render = playerFixture().PlayerPanel;
  const part = {id: 'a', title: 'Long filename', durationSeconds: 78000, chapters: [{title: 'Arrival', startSeconds: 0}, {title: 'Departure', startSeconds: 12000}]};
  const calls: number[] = [];
  const snapshot = {status: 'playing', index: 0, positionSeconds: 12446, durationSeconds: 78000, queue: [{...part, mediaKind: 'audiobook'}]};
  const renderWith = (item: any, book?: any) => render({snapshot: {...snapshot, queue: [item]}, book,
    commands: {seek: async (value: number) => { calls.push(value); }}, onQueue() {}});
  const book = {entry: part, completeBook: true, collectionTitle: 'Morning Star', collectionAuthor: 'Pierce Brown'};
  const panel = renderWith(snapshot.queue[0], book);
  assert.ok(findElement(panel, el => el.props.children === 'Morning Star'));
  assert.ok(findElement(panel, el => el.props.children === 'Pierce Brown'));
  function slider(tree: any) {
    const element = findElement(tree, el => el.props.accessibilityLabel === 'Playback position');
    return element.type(element.props).props.children;
  }
  const [rail, native] = slider(panel);
  assert.equal(rail.type, 'SongRail');
  assert.equal(rail.props.running, true);
  assert.equal(rail.props.seconds, 446);
  assert.equal(rail.props.duration, 66000);
  assert.equal(native.props.minimumValue, 12000);
  native.props.onSlidingComplete(12700);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [12700]);
  const [podcast] = slider(renderWith({...part, mediaKind: 'podcast'}));
  assert.equal(podcast.type, 'SongRail');
  assert.equal(podcast.props.seconds, 12446);
  assert.equal(podcast.props.duration, 78000);
  // A restored queue entry alone cannot establish the book's chapter count.
  const partial = renderWith(snapshot.queue[0], {...book, completeBook: false, entry: {...part, chapters: []}});
  assert.equal(findElement(partial, el => el.props.accessibilityLabel === 'View all parts'), undefined);
  assert.equal(findElement(partial, el => el.props.accessibilityLabel === 'View all chapters'), undefined);
  assert.equal(slider(partial)[0].props.seconds, 12446);
});

test('presses, destination changes and selection updates respect reduced motion', () => {
  const calls: string[] = [];
  let reducedMotion = false;
  let slot = 0;
  const state: any[] = [];
  const cell = (initial: () => any) => { const i = slot++; return state[i] ??= initial(); };
  const effect = (f: () => any) => { f(); };
  const react = {
    useMemo: (f: () => any) => f(), useEffect: effect, useLayoutEffect: effect,
    useState: (f: () => any) => [cell(f)], useRef: (v: any) => cell(() => ({current: v})),
  };
  class Value {
    constructor(public value: number) {}
    setValue(v: number) { this.value = v; }
    interpolate() { return this; }
    stopAnimation() {}
  }
  const tween = (kind: string) => (v: Value, options: any) => ({
    start() { assert.equal(options.useNativeDriver, true); assert.equal(options.isInteraction, false); calls.push(kind); v.setValue(options.toValue); },
    stop() {},
  });
  const motion = load('./Motion.tsx', {react, './theme': {useCadenceTheme: () => ({reducedMotion, colors: {}})}, 'react-native': {
    StyleSheet: {flatten: () => ({})}, Easing: {out: () => () => {}}, Animated: {Value, timing: tween('timing'), spring: tween('spring'), createAnimatedComponent: () => 'animated-control', View: 'animated-view'},
  }});
  function render(fn: string, props: any) { slot = 0; return motion[fn](props) as Node; }
  let button = render('MotionPressable', {});
  button.props.onPressIn({}); button.props.onPressOut({});
  assert.deepEqual(calls.splice(0), ['timing', 'spring']);
  reducedMotion = true;
  button = render('MotionPressable', {});
  assert.equal(button.type, 'animated-control');
  button.props.onPressIn({}); button.props.onPressOut({});
  assert.deepEqual(calls, []);

  state.length = 0;
  reducedMotion = false;
  render('MotionScene', {destination:'music', variant:'tab'});
  render('MotionScene', {destination:'books', variant:'tab'});
  assert.deepEqual(calls.splice(0), ['timing']);
  reducedMotion = true;
  render('MotionScene', {destination:'podcasts', variant:'tab'});
  assert.deepEqual(calls, []);
  state.length = 0;
  const indicator = render('MotionSelection', {active:false});
  render('MotionSelection', {active:true});
  assert.equal(indicator.props.accessibilityElementsHidden, true);
  assert.equal(state[0].value, 1);
  assert.deepEqual(calls, []);
});

test('motion and appearance choices persist independently while old reads are outstanding', async () => {
  const slots: any[] = [];
  let cursor = 0;
  const pending = new Map<string, (value: string | null) => void>();
  const writes = new Map<string, string>();
  const react = {
    createContext: () => ({Provider: 'preferences'}), useMemo: (f: () => any) => f(), useCallback: (fn: Function) => fn,
    useRef: (initial: any) => {const i = cursor++; return slots[i] ??= {current:initial};},
    useEffect: (effect: () => void) => {const i = cursor++; if (!slots[i]) {slots[i] = true; effect();}},
    useState: (initial: any) => {const i = cursor++; return [slots[i] ??= initial, (next: any) => { slots[i] = next; }];},
  };
  const mod = load('./AppearancePreferences.tsx', {react, 'react-native':{Platform:{OS:'android'}}, expo:{requireOptionalNativeModule:()=>null}, './theme': {CadenceThemeProvider: 'theme'}, './palettes': {validTheme},
    'expo-secure-store': {getItemAsync: (key: string) => new Promise(resolve => pending.set(key, resolve)),
      setItemAsync: async (key: string, value: string) => {writes.set(key, value);} },
  });
  const render = () => {cursor = 0; return mod.AppearancePreferences({}) as Node;};
  const first = render();
  assert.equal(first.props.children.props.preference, 'cyberpunk');
  assert.equal(first.props.children.props.reduceMotion, true);
  const prefs = first.props.value;
  await prefs.setReduceMotion(true);
  pending.get('cadence.theme.v1')!('apricot');
  pending.get('cadence.reduce-motion.v1')!('false');
  await new Promise(resolve => setImmediate(resolve));
  const restored = render().props;
  assert.equal(restored.children.props.preference, 'apricot');
  assert.equal(restored.children.props.reduceMotion, true);
  assert.equal(writes.get('cadence.reduce-motion.v1'), 'true');
  await Promise.all([prefs.setTheme('pine'), prefs.setTheme('system'), prefs.setReduceMotion(false)]);
  assert.equal(render().props.value.theme, 'system');
  assert.equal(writes.get('cadence.theme.v1'), 'system');
  assert.equal(writes.get('cadence.reduce-motion.v1'), 'false');
});
