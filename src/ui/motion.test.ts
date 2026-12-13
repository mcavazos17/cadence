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
import * as gatefoldModel from './gatefold-model';
import { savedTracksId } from '../session/discovery-wire';

type Node = { type: string; props: Record<string, any> };
const jsx = (type: string, props: Node['props']) => ({ type, props });
function load(file: string, modules: Record<string, any>, globals: Record<string, unknown> = {}) {
  const exports: Record<string, any> = {};
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX} }).outputText;
  runInNewContext(compiled, {...globals, exports, require: (id: string) => {
    if (id === './LiquidDock') return {RestingArtwork:'RestingArtwork',useBeginPlayerMotion:()=>undefined};
    if (id === './dock-morph' && !(id in modules)) return {musicArtSize:(w:number,h:number)=>Math.min(w-48,h-345,430)};
    if (id === './TransportGlyph') return {TransportGlyph:'TransportGlyph',ShelfGlyph:'ShelfGlyph'};
    if (id.endsWith('/DockScroll')) return { ...(modules['react-native'] as object), useDockClearance: () => 0 };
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
    './LoadingSkeleton': {MediaRowsSkeleton:'MediaRowsSkeleton'},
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
    './LoadingSkeleton': {MediaRowsSkeleton:'MediaRowsSkeleton'},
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

function playerFixture(fontScale = 1, now = () => performance.now(), useState = (value?: unknown): [any, (next: any) => void] => [value, () => {}]) {
  const colors = palettes.cyberpunk.colors;
  return load('./Player.tsx', {
    './AlbumGatefold': { AlbumGatefold:'AlbumGatefold' },
    './VividAtmosphere': { VividAtmosphere: 'VividAtmosphere' }, './VividSleeve': { VividSleeve: 'VividSleeve' },
    './vivid-light': { localLightSource: (uri?: string) => uri },
    './DeleteTrackAction': { DeleteTrackAction: 'DeleteTrackAction' },
    './CadenceIntelligence': { RecordingComparison: 'RecordingComparison' },
    '../playback': {}, './SongRail': { SongRail: 'SongRail' }, '../cast/CastOutputButton': { CastOutputButton: 'CastOutputButton' },
    react: { memo: (fn: unknown) => fn, useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn, useLayoutEffect: (fn: () => void) => fn(),
      useRef: (value: unknown) => ({current: value}), useState },
    'react-native': { Platform: { OS: 'android' }, useWindowDimensions: () => ({fontScale, height: 844, width: 390}), StyleSheet: { create: (value: unknown) => value }, View: 'View' },
    '@react-native-community/slider': { __esModule: true, default: 'NativeSlider' },
    './theme': { useCadenceTheme: () => ({ colors, appearance: 'dark', material: {} }) },
    './GlassSheet': { GlassSheet: 'GlassSheet', SheetScrollView: 'ScrollView', SheetFlatList: 'FlatList' }, './glass': { glassMaterial: () => ({}) },
    './components': {durationLabel: String}, './Icons': {}, './Motion': {}, './PlaybackOptions': { PlaybackOptionsSheet: 'PlaybackOptionsSheet' },
    '../playback/controls': {DEFAULT_CONTROLS: {skipForwardSeconds: 30, skipBackwardSeconds: 15}}, './Bookmarks': {}, './ListeningNotes': {},
    './MidnightBackdrop': { MidnightBackdrop: 'MidnightBackdrop' }, './SourceFacts': { usePlayerSource: () => ({}), SourceFacts: 'SourceFacts' }, './PlayerVisuals': { PlayerArtistCard: 'ArtistCard' },
    './SavedPlaces': { SavedPlaces: 'SavedPlaces' }, '../listening/book-timeline': {bookTimeline},
  }, {performance: {now}});
}

test('Back restarts immediately, pairs only quick presses, and offers a direct accessible previous action', () => {
  let time = 0;
  const render = playerFixture(1, () => time).PlayerPanel;
  const calls: (string | number)[] = [];
  const build = (index: number) => {
    const panel = render({ commands: {seek: (s: number) => calls.push(s), previous: () => calls.push('previous')},
      snapshot: {status: 'paused', index, positionSeconds: 1, durationSeconds: 60,
        queue: ['A', 'B'].map(id => ({id, title: id, mediaKind: 'music'}))} });
    const button = findElement(panel, n => n.props.unit === 'song');
    return button.type(button.props).props;
  };
  const second = build(1);
  second.onPress();
  assert.deepEqual(calls, [0]);
  time += 700;
  second.onPress();
  time += 200;
  second.onPress();
  second.onPress();
  second.onAccessibilityAction({nativeEvent: {actionName: 'previous'}});
  assert.deepEqual(calls.splice(0), [0, 0, 'previous', 0, 'previous']);
  const first = build(0);
  first.onPress(); first.onPress();
  assert.deepEqual(calls, [0, 0]);
  assert.equal(first.accessibilityActions, undefined);
});

test('Back honors embedded chapter starts, skips unavailable parts and preserves pause', async () => {
  const render = playerFixture().PlayerPanel;
  const parts = [
    {id: 'a', title: 'A', durationSeconds: 80, chapters: [{title: 'First', startSeconds: 0}, {title: 'Second', startSeconds: 40}]},
    {id: 'missing', title: 'Missing', trackId: null},
    {id: 'b', title: 'B', durationSeconds: 60, chapters: [{title: 'Third', startSeconds: 0}, {title: 'Fourth', startSeconds: 20}]},
  ];
  const calls: (string | number | boolean)[] = [];
  const pressTwice = async (positionSeconds: number) => {
    const panel = render({snapshot: {status: 'paused', index: 0, positionSeconds, durationSeconds: 60,
      queue: [{...parts[2], mediaKind: 'audiobook'}]}, book: {entry: parts[2], allParts: parts, completeBook: true},
      commands: {seek: (s: number) => calls.push(s)},
      bookmarks: {jump: (id: string, ms: number, play: boolean) => calls.push(id, ms, play)}});
    const target = findElement(panel, n => n.props.unit === 'chapter');
    const {onPress} = target.type(target.props).props;
    onPress(); onPress();
    await new Promise(resolve => setImmediate(resolve));
  };
  await pressTwice(25);
  assert.deepEqual(calls.splice(0), [20, 0]);
  await pressTwice(5);
  assert.deepEqual(calls, [0, 'a', 40000, false]);
});

test('music modes show their native state, cycle queue then song, and preview what repeats', () => {
  const render = playerFixture().PlayerPanel;
  const calls: (string | boolean)[] = [];
  for (const [repeat, next, expectedId] of [['off', 'all', undefined], ['all', 'one', 'A'], ['one', 'off', 'B']]) {
    const shuffle = repeat === 'one';
    const panel = render({snapshot: {status: 'playing', index: 1, positionSeconds: 10, durationSeconds: 60,
      controls: {repeat, shuffle}, queue: ['A', 'B'].map(id => ({id, title: id, mediaKind: 'music'}))},
      commands: {setShuffle: (s: boolean) => calls.push(s), setRepeat: (s: string) => calls.push(s)}});
    const control = (icon: string) => {
      const child = findElement(panel, n => n.props.icon === icon);
      return child.type(child.props).props;
    };
    assert.equal(control('repeat').accessibilityState.selected, repeat !== 'off');
    assert.equal(control('shuffle').accessibilityState.selected, shuffle);
    control('repeat').onPress(); control('shuffle').onPress();
    assert.deepEqual(calls.splice(0), [next, !shuffle]);
    assert.equal(findElement(panel, n => n.props.compact && n.props.item)?.props.item.id, expectedId);
    assert.equal(!!findElement(panel, n => n.props.children === 'End of queue'), repeat === 'off');
  }
});

test('a restored queue can rewind to the last chapter of the preceding file before book metadata loads', async () => {
  const calls: unknown[][] = [];
  const queue = [[0, 18, 60], [0, 20]].map((starts, i) => ({
    id: String(i), mediaKind: 'audiobook', title: 'Book', bookTiming: {starts, firstChapter: i ? 4 : 1, totalChapters: 5},
  }));
  const panel = playerFixture().PlayerPanel({snapshot: {queue, index: 1, durationSeconds: 40, positionSeconds: 15, status: 'paused'},
    commands: {seek: (seconds: number) => calls.push(['seek', seconds]), selectQueueItem: (...args: unknown[]) => calls.push(args)}});
  assert.ok(findElement(panel, n => n.props.children === 'Chapter 4'));
  assert.equal(findElement(panel, n => n.props.accessibilityLabel === 'Playback position').props.maximumValue, 20);
  const back = findElement(panel, n => n.props.unit === 'chapter');
  const button = back.type(back.props);
  button.props.onPress(); button.props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [['seek', 0], [0, '0', false, 60]]);
});

test('the player uses the editorial stage photo when a track has no verified artist portrait or biography', () => {
  let lookup = false, opened = false;
  const { PlayerArtistCard } = load('./PlayerVisuals.tsx', {
    react: { memo: (fn: unknown) => fn, useEffect: (fn: () => void) => fn(), useState: () => [undefined, () => {}] },
    'react-native': { View: 'View', Pressable: 'Button', Image: 'Image', useWindowDimensions: () => ({ fontScale: 1 }),
      StyleSheet: { create: (value: unknown) => value } }, 'react-native-svg': {},
    '../artwork/cache': { artworkScope: () => undefined },
    '../metadata/native': { musicMetadataGeneration: () => 1, sharedArtistProfile: () => { lookup = true; } },
    '../metadata/provider': {}, './MetadataCredits': { MetadataCredits: 'MetadataCredits' }, './ArtistProfile': { useProfileImage: () => ({}) },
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
  assert.equal(findElement(panel, node => typeof node.type === 'function' && node.type.name === 'NextTrack').props.disabled, false);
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
  const [rail,native] = seek.type(seek.props).props.children;
  assert.equal(rail.props.pointerEvents,'none');
  assert.equal(seek.props.straight,true);
  assert.equal(native.type, 'NativeSlider');
  assert.equal(native.props.maximumTrackTintColor, 'transparent');
  assert.equal(native.props.accessibilityValue.now, 5);
  assert.equal(native.props.onSlidingComplete, seek.props.onSlidingComplete);
});

test('only music uses the Vivid sleeve and the covered player stops its ambient and rail motion', () => {
  const { PlayerPanel } = playerFixture();
  const render = (mediaKind: string, visible = true, status = 'playing') => PlayerPanel({
    commands: {}, onQueue() {}, visible, snapshot: { status, index: 0, positionSeconds: 5, durationSeconds: 60,
      queue: [{ id: 'item', title: 'Sample', mediaKind }] },
  });
  const music = render('music');
  assert.ok(findElement(music, node => node.type === 'VividSleeve'));
  assert.ok(!findElement(music, node => node.type === 'MidnightBackdrop'));
  assert.ok(findElement(music,node => node.type === 'CastOutputButton').props.showRoute);
  for (const resting of [render('music', false), render('music', true, 'paused')]) {
    assert.equal(findElement(resting, node => node.props.accessibilityLabel === 'Playback position').props.playing, false);
  }
  for (const kind of ['audiobook', 'podcast']) {
    const spoken = render(kind);
    assert.ok(!findElement(spoken, node => node.type === 'VividSleeve' || node.type === 'VividAtmosphere'));
  }
});

test('opening a music sleeve captures the displayed cover and leaves the transport and queue alone', () => {
  const panel = playerFixture().PlayerPanel;
  const item = {id:'song',title:'First',albumTitle:'Album',artist:'Artist',artworkUri:'file://cover',mediaKind:'music'};
  let opened: {item:unknown; artwork?:string} | undefined;
  const props = {commands:{},onQueue:() => assert.fail('queue changed'),onSleeve:(value: typeof opened) => { opened = value; },
    snapshot:{status:'playing',index:0,positionSeconds:4,durationSeconds:60,queue:[item]}};
  findElement(panel(props), n => n.props.label === 'Open album sleeve').props.onPress();
  assert.equal(opened?.item, item);
  assert.equal(opened?.artwork, item.artworkUri);
  assert.ok(!findElement(panel({...props, onSleeve:undefined}), n => n.props.label === 'Open album sleeve'));
  assert.ok(!findElement(panel({...props,snapshot:{...props.snapshot,queue:[{...item,mediaKind:'podcast'}]}}), n => n.props.label === 'Open album sleeve'));
});

test('Android Back dismisses only the sleeve, and changing sessions cannot reopen the pinned album', () => {
  let cursor = 0;
  const slots: any[] = [];
  const { PlayerModal } = playerFixture(1, undefined, (initial?: unknown) => {
    const index = cursor++;
    if (slots.length === index) slots[index] = initial;
    return [slots[index], value => { slots[index] = value; }];
  });
  const calls: string[] = [];
  const item = {id:'from',title:'From',mediaKind:'music'};
  const snapshot = {queue:[item],index:0,status:'playing'};
  const selected = {item,artwork:'file://opening'};
  const adapter = {load:() => {},play:() => calls.push('play')};
  function render(gatefold: typeof adapter | undefined, live = snapshot) {
    cursor = 0;
    return PlayerModal({snapshot:live,visible:true,gatefold,commands:{},onClose:() => calls.push('close player')});
  }
  function panel(tree: Node) { return findElement(tree, n => n.type?.name === 'LivePlayerPanel'); }
  const sleeve = (tree: Node) => findElement(tree, n => n.type === 'AlbumGatefold');
  panel(render(adapter)).props.onSleeve(selected);
  const changed = {...snapshot,queue:[{...item,id:'to',title:'To'}]};
  const browsed = render(adapter, changed);
  assert.equal(sleeve(browsed).props.sleeve,selected);
  assert.equal(sleeve(browsed).props.snapshot,changed);
  assert.equal(panel(browsed).props.visible,false);
  findElement(browsed,n => n.props.accessibilityLabel === 'Close album sleeve').props.onRequestClose();
  const returned = render(adapter, changed);
  assert.equal(sleeve(returned),undefined);
  assert.equal(panel(returned).props.visible,true);
  assert.deepEqual(calls,[]);
  panel(returned).props.onSleeve(selected);
  assert.equal(sleeve(render({...adapter})),undefined);
  assert.equal(sleeve(render(adapter)),undefined);
});

test('gatefold drag coalesces touch bursts to display frames, rests at the finger and cancels queued work on release', () => {
  const frames = new Map<number, (time:number) => void>();
  let nextId = 0, time = 0, reducedMotion = false;
  const native = load('./AlbumGatefold.tsx', {
    react: {useState:(v:unknown) => [v, () => {}], useRef:(v:unknown) => ({current:v}),
      useEffect:() => {}, useCallback:(fn:unknown) => fn, useMemo:(fn:() => unknown) => fn()},
    'react-native':{Platform:{select:() => 'serif'}, View:'View', useWindowDimensions:() => ({width:390,height:840,fontScale:1}),
      StyleSheet:{create:(v:unknown) => v}},
    'react-native-gesture-handler':{GestureDetector:'Gesture',usePanGesture:(v:unknown) => v},
    'react-native-reanimated':{__esModule:true,default:{View:'Animated'},Easing:{out:() => 0},
      useSharedValue:(initial:unknown) => { let value=initial; return {get:()=>value,set:(n:unknown) => {value=n;}}; },
      useAnimatedStyle:(fn:() => unknown) => fn(),cancelAnimation:() => {},withTiming:(value:number) => value},
    'react-native-worklets':{scheduleOnRN:(fn:(n:number) => void,n:number) => fn(n)},
    './theme':{useCadenceTheme:() => ({colors:palettes.dark.colors,reducedMotion})},
    '../metadata/native':{},'./gatefold-model':gatefoldModel,'./components':{},
  }, {requestAnimationFrame:(cb:(t:number) => void) => {const id=nextId++;frames.set(id,cb);return id;},
    cancelAnimationFrame:(id:number) => frames.delete(id)});
  function rig() {
    const tree = native.AlbumGatefold({sleeve:{item:{id:'song',title:'Song',mediaKind:'music'}},adapter:{},snapshot:{queue:[],index:0}});
    const pan = findElement(tree,n=>n.type==='Gesture').props.gesture;
    const position = findElement(tree,n=>n.props.face==='front').props.position;
    return {pan,position};
  }
  function tick() {
    time += 1000 / 120;
    const callbacks = [...frames.values()];
    frames.clear();
    for (const cb of callbacks) cb(time);
  }
  const {pan,position} = rig();
  pan.onActivate();
  for (let dx=1;dx<=60;dx++) pan.onUpdate({translationX:dx});
  assert.equal(frames.size,1);
  assert.equal(position.get(),1);
  tick();
  const first = position.get();
  tick();
  assert.ok(position.get() < first && first < 1);
  for (let i=0;i<24;i++) tick();
  assert.equal(frames.size,0);
  const pageWidth=gatefoldModel.sleeveDimensions(390,420,1).pageWidth;
  assert.equal(position.get(),1-60/(pageWidth*.82));
  pan.onUpdate({translationX:70});
  assert.equal(frames.size,1);
  pan.onDeactivate({translationX:70,velocityX:120,canceled:false});
  assert.equal(frames.size,0);
  assert.equal(position.get(),0);
  reducedMotion=true;
  const still=rig();
  still.pan.onActivate();
  still.pan.onUpdate({translationX:-90});
  assert.equal(frames.size,0);
  assert.equal(still.position.get(),1);
  still.pan.onDeactivate({translationX:-90,velocityX:120,canceled:false});
  assert.equal(still.position.get(),2);
});

test('printed songs use the pinned album while the sleeve mini controls follow the live queue', async () => {
  let cursor = 0, reducedMotion = false;
  const slots: any[] = [], effects: (() => void)[] = [];
  const springTargets: number[] = [], playback: string[] = [];
  const useState = (initial: any) => {
    const i = cursor++;
    if (i === slots.length) slots[i] = initial;
    return [slots[i], (next: any) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
  };
  const shared = (init: number) => {
    const [v] = useState({value:init});
    return {get:() => v.value,set:(x:number) => {v.value = x;}};
  };
  const module = load('./AlbumGatefold.tsx', {
    react:{useState,useEffect:(fn:() => void) => effects.push(fn),useCallback:(fn:any) => fn,useMemo:(fn:any) => fn(),useRef:(value:any) => useState({current:value})[0]},
    'react-native':{Platform:{select:() => 'serif'},View:'View',Text:'Text',Pressable:'Press',FlatList:'List',ScrollView:'Scroll',
      useWindowDimensions:() => ({width:390,height:840,fontScale:1}),StyleSheet:{create:(v:any) => v}},
    'react-native-gesture-handler':{GestureDetector:'Gesture',usePanGesture:(v:any) => v},
    'react-native-reanimated':{__esModule:true,default:{View:'Animated'},Easing:{out:()=>0},useSharedValue:shared,useAnimatedStyle:(fn:any)=>fn(),
      cancelAnimation:()=>{},withTiming:(value:number) => {springTargets.push(value);return value;}},
    'react-native-worklets':{scheduleOnRN:(fn:any,...args:any[])=>fn(...args)},
    './theme':{useCadenceTheme:() => ({colors:palettes.dark.colors,reducedMotion})},
    '../metadata/native':{},'./gatefold-model':gatefoldModel,'./components':{Artwork:'Artwork',IconButton:'IconButton',Label:'Label',durationLabel:String},
  });
  const item = {id:'opening',mediaKind:'music',title:'A',albumTitle:'Pinned'};
  const album = {title:'Pinned',artist:'Band',tracks:[{id:'a',title:'Available',available:true},{id:'b',title:'Unavailable',available:false}]};
  let isOpen!: () => boolean;
  const props = {sleeve:{item,artwork:'file://pinned'},snapshot:{status:'paused',queue:[{...item,id:'other',title:'Other song'}],index:0},
    adapter:{load:async (target:unknown, current:()=>boolean) => {assert.equal(target,item);isOpen=current;return album;},
      play:async(target:unknown,track:typeof album.tracks[number],release:unknown) => {
        assert.equal(target,item);assert.equal(track,album.tracks[0]);assert.equal(release,album); playback.push(track.id);
      }},onClose:() => playback.push('close'),onNext:() => playback.push('next'),onPlayPause:() => playback.push('play')};
  function render() {cursor=0;effects.length=0;return module.AlbumGatefold(props);}
  render();
  const dismiss = effects[0]!() as unknown as () => void;
  await Promise.resolve();
  assert.equal(isOpen(),true);
  const tree=render();
  assert.ok(findElement(tree,n=>n.props.accessibilityLabel==='Return to now playing, Other song'));
  const tracks=findElement(tree,n=>n.type?.name==='TrackPaper');
  const list=tracks.type(tracks.props);
  const rows=album.tracks.map((track,index)=>findElement(list.props.renderItem({item:track,index}),n=>n.type==='Press'));
  assert.equal(rows[1].props.disabled,true);
  rows[0].props.onPress();
  rows[0].props.onPress();
  await Promise.resolve();
  assert.deepEqual(playback,['a']);
  findElement(tree,n=>n.props.label==='Play').props.onPress();
  findElement(tree,n=>n.props.label==='Back to now playing').props.onPress();
  assert.deepEqual(playback,['a','play','close']);
  const label=(name:string)=>findElement(render(),n=>n.props.accessibilityLabel===name);
  label('Back').props.onPress();
  assert.equal(label('Back').props.accessibilityState.selected,true);
  assert.deepEqual(springTargets,[2]);
  reducedMotion=true;
  label('Front').props.onPress();
  assert.equal(label('Front').props.accessibilityState.selected,true);
  assert.deepEqual(springTargets,[2]);
  dismiss();
  assert.equal(isOpen(),false);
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
    const motion = load('./Motion.tsx', {react, './theme': {useCadenceTheme: () => ({reducedMotion, colors: {}})},
    'react-native-worklets':{scheduleOnRN:(fn:()=>void)=>fn()},
    'react-native-reanimated': {__esModule:true,default:{View:'display-clock-view'}, Easing:{out:()=>0},
      useAnimatedStyle:(fn:() => unknown) => fn(), withTiming:(to:number) => { calls.push('display-clock timing'); return to; },
      useSharedValue:(v:number) => cell(() => ({value:v, get(){return this.value;}, set(n:number){this.value=n;}})), cancelAnimation:()=>{} },
    'react-native': {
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
  assert.deepEqual(calls.splice(0), ['display-clock timing']);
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

test('the dock slides one decorative pill while all four native touch targets retain their tab semantics', () => {
  const selected: string[] = [], slides: number[] = [];
  let reducedMotion = false;
  const rtl = {isRTL:false};
  const module = load('./CadenceTabBar.tsx', {
    react:{useState:(v:unknown) => [v, () => {}],useLayoutEffect:(f:() => unknown)=>f()},
    'react-native':{StyleSheet:{create:(v:unknown)=>v},View:'View',I18nManager:rtl,useWindowDimensions:()=>({width:390,fontScale:1})},
    'react-native-reanimated':{__esModule:true,default:{View:'Pill'},Easing:{out:()=>0},cancelAnimation:()=>{},
      useSharedValue:(v:number)=>({get:()=>v,set:(next:number)=>{v=next;}}),useAnimatedStyle:(f:()=>unknown)=>f(),
      withTiming:(v:number)=>{slides.push(v);return v;}},
    './Motion':{MotionPressable:'Press'},'./Icons':{Icon:'Icon'},'./components':{Label:'Label'},
    './theme':{useCadenceTheme:()=>({colors:palettes.dark.colors,material:{},reducedMotion})},
  });
  const render=()=>module.CadenceTabBar({value:'library',onChange:(s:string)=>selected.push(s)});
  const tree=render();
  for(const label of ['Home','Search','Library','More']){
    const button=findElement(tree,n=>n.props.accessibilityLabel===label);
    assert.equal(button.props.accessibilityRole,'tab');
    assert.equal(button.props.accessibilityState.selected,label==='Library');
    button.props.onPress();
  }
  assert.deepEqual(selected,['home','search','library','more']);
  const pill = findElement(tree,n=>n.type==='Pill');
  assert.equal(pill.props.pointerEvents,'none');
  assert.equal(pill.props.accessibilityElementsHidden,true);
  assert.deepEqual(slides,[2]);
  reducedMotion=true;rtl.isRTL=true;
  const mirrored=findElement(render(),n=>n.type==='Pill');
  assert.equal(mirrored.props.style.at(-1).transform[0].translateX,-pill.props.style.at(-1).transform[0].translateX);
  assert.deepEqual(slides,[2]);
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

test('the player starts with its glass shell, retains mounted content on return, and skips waiting with reduced motion', () => {
  const frames=new Map<number,()=>void>();
  let state=false, cleaned:(()=>void)|void, effects:Array<()=>void|(()=>void)>=[];
  const context={get:()=>0};
  const native={View:'View',StyleSheet:{create:(s:any)=>s},useWindowDimensions:()=>({width:390,height:880})};
  const ui=load('./LiquidDock.tsx',{
    react:{createContext:()=>({}),useContext:()=>context,useRef:(v:any)=>({current:v}),useCallback:(v:any)=>v,
      useState:()=>[state,(value:boolean)=>{state=value;}],useEffect:(cb:()=>void)=>effects.push(cb),useLayoutEffect:()=>{}},
    'react-native':native,'expo-blur':{},'react-native-svg':{},'react-native-worklets':{},
    'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})},
    'react-native-reanimated':{default:{View:'Animated.View'},useAnimatedStyle:()=>({}),useSharedValue:()=>context},
    '../contracts/playback':{},'./components':{},'./theme':{useCadenceTheme:()=>({colors:{},material:{}})},'./glass':{},
  },{requestAnimationFrame:(cb:()=>void)=>{frames.set(1,cb);return 1;},cancelAnimationFrame:()=>{frames.delete(1);}});
  const shell=ui.FloatingPlayer({open:true,navHeight:50,upperHeight:87,fromMini:true,children:'controls'});
  const contents=findElement(shell,node=>node.type?.name==='PlayerContents');
  assert.ok(contents);
  function render(open:boolean,immediate:boolean){
    cleaned?.(); effects=[];
    const body=contents.type({...contents.props,open,immediate});
    cleaned=effects[0]!();
    return body;
  }
  assert.equal(render(true,false),null);
  assert.equal(frames.size,1);
  assert.equal(render(false,false),null);
  assert.equal(frames.size,0);
  assert.equal(render(true,false),null);
  frames.get(1)!();
  assert.equal(render(true,false),contents.props.children);
  assert.equal(render(false,false),contents.props.children);
  state=false;
  assert.equal(render(true,true),contents.props.children);
  assert.equal(frames.size,0);
});

test('a mini-player press starts native movement before presentation, and the next render leaves it running', () => {
  let calls:number[]=[],effects:(()=>void)[]=[],refs:{current:any}[]=[],cursor=0;
  const progress={set:(v:number)=>calls.push(v)};
  const ui=load('./LiquidDock.tsx',{
    react:{createContext:()=>({Provider:'Context'}),useRef:(v:any)=>refs[cursor++]??={current:v},
      useCallback:(f:any)=>f,useLayoutEffect:(f:()=>void)=>effects.push(f),useEffect:()=>{}},
    'react-native':{StyleSheet:{create:(s:any)=>s}},'expo-blur':{},'react-native-svg':{},
    'react-native-worklets':{},'react-native-safe-area-context':{},'./components':{},'./glass':{},
    'react-native-reanimated':{useSharedValue:()=>progress,withTiming:(v:number)=>v},
    './dock-morph':{playerEnterMs:480,playerExitMs:300},'./theme':{useCadenceTheme:()=>({reducedMotion:false})},
  });
  function render(open:boolean){
    cursor=0; effects=[];
    const tree=ui.DockStage({open,onClose:()=>{},children:'screen'});
    effects.forEach(effect=>effect());
    return tree.props.value;
  }
  const press=render(false);
  calls=[];press(true);assert.deepEqual(calls,[1]);
  const close=render(true);assert.deepEqual(calls,[1]);
  close(false);assert.deepEqual(calls,[1,0]);
  render(false);assert.deepEqual(calls,[1,0]);
  render(true);assert.deepEqual(calls,[1,0,1]);
});
