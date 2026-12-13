import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as spoken from '../session/spoken';
import * as presentation from './spoken-presentation';
import { PodcastLandingData } from './podcast-landing-data';
import type { BookSpotlight } from './BookCoverRoute';
import type { SpokenBrowserActions } from './SpokenBrowser';
import type { ProgressPoint } from '../listening/types';
const book = '00000000-0000-4000-8000-000000000001', part = '00000000-0000-4000-8000-000000000002', last = '00000000-0000-4000-8000-000000000003';
type Node = { type?: unknown; props?: Record<string, any> };
function walk(node: any): Node[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(walk);
  const props = node.props || {};
  return [node, ...walk(props.children), ...walk(props.ListHeaderComponent), ...walk(props.ListFooterComponent), ...walk(props.ListEmptyComponent)];
}
function find(tree: Node, predicate: (props: Record<string, any>) => boolean): Node {
  const value = walk(tree).find(node => predicate(node.props || {})); assert.ok(value); return value;
}
function textOf(node: any): string { if (typeof node === 'string') return node; if (Array.isArray(node)) return node.map(textOf).join(''); return node?.props ? textOf(node.props.children) : ''; }
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function fixture(kind: 'books' | 'podcasts', actions: SpokenBrowserActions, active = true, spotlight?: BookSpotlight) {
  const backHandlers = new Set<() => boolean>();
  const slots: any[] = [], effects: (() => void)[] = []; let cursor = 0;
  const hooks = {
    useMemo(fn: () => unknown, deps: unknown[]) { const i = cursor++, previous = slots[i]; if (!previous || deps.some((v, index) => !Object.is(v, previous.memoDeps[index]))) slots[i] = { memoDeps:deps, value: fn() }; return slots[i].value; },
    useState(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (v: any) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useRef(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useSyncExternalStore(_subscribe: any, read: any) { return read(); },
    useEffect(fn: () => any, deps?: any[]) { const i = cursor++, previous = slots[i]; if (!previous || !deps || deps.some((v, index) => !Object.is(v, previous.deps?.[index]))) { slots[i] = { deps, cleanup: previous?.cleanup }; effects.push(() => { slots[i].cleanup?.(); slots[i].cleanup = fn(); }); } },
  };
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const native = Object.fromEntries(['ActivityIndicator', 'FlatList', 'Modal', 'Pressable', 'ScrollView', 'View'].map(name => [name, name]));
  const imports: Record<string, unknown> = { react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './LoadingSkeleton': { SkeletonGroup: 'SkeletonGroup', SkeletonBlock: 'SkeletonBlock' },
    './SpokenLibrarySearch': { SpokenLibrarySearch: 'SpokenLibrarySearch' },
    './DeleteTrackAction': { DeleteTrackAction: 'DeleteTrackAction' }, './GlassSheet': { GlassSheet: 'GlassSheet', SheetScrollView: 'SheetScrollView', SheetFlatList: 'FlatList' }, './Motion': { MotionScene: 'MotionScene', MotionPressable: 'MotionPressable' },
    './ListeningNotes': { ListeningDetails: 'ListeningDetails' }, './MetadataCredits': { MetadataCredits: 'MetadataCredits' },
    'react-native': { ...native, StyleSheet: { create: (v: any) => v, hairlineWidth: 1 }, BackHandler: { addEventListener: (_name: string, fn: () => boolean) => { backHandlers.add(fn); return { remove: () => backHandlers.delete(fn) }; } }, useWindowDimensions: () => ({ fontScale: 1, width: 411 }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, '../session/spoken': spoken,
    './components': Object.fromEntries(['ActionButton', 'IconButton', 'Label', 'Notice', 'SectionHeading', 'Title'].map(name => [name, name]).concat([['durationLabel', (value: number) => String(value)] as any])),
    './ListeningShelf':{ListenArtwork:'ListenArtwork'}, './MidnightBackdrop':{MidnightBackdrop:'MidnightBackdrop'}, './glass':{glassMaterial:()=>({})},
    './Icons': { Icon: 'Icon' }, './theme': { useCadenceTheme: () => ({ colors: {}, reducedMotion: true }) }, './AudiobookRequests': { AudiobookRequests: 'AudiobookRequests' },
    './FeedSubscription': { FeedSubscription: 'FeedSubscription' }, './SpokenArtwork': { SpokenArtwork: 'SpokenArtwork' }, './SpokenImportHelp': { SpokenImportHelp: 'SpokenImportHelp' }, './spoken-presentation': presentation, './PodcastLanding': { PodcastLanding: 'PodcastLanding' }, './podcast-landing-data': { PodcastLandingData },
  };
  const module = { exports: {} as { SpokenBrowser: (props: any) => Node } };
  const source = ts.transpileModule(readFileSync(new URL('./SpokenBrowser.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(source, { module, exports: module.exports, require: (name: string) => {
    if (name.endsWith('/DockScroll')) return { ...(imports['react-native'] as object), useDockClearance: () => 0 }; assert.ok(name in imports, name); return imports[name]; } });
  let searchSignal = 0, requestsSignal = 0, addSignal = 0;
  const render = () => { cursor = 0; const value = module.exports.SpokenBrowser({ kind, actions, active, spotlight, searchSignal, requestsSignal, addSignal }); effects.splice(0).forEach(fn => fn()); return value; };
  return { render, add: () => { addSignal++; }, search: () => { searchSignal++; }, requests: () => { requestsSignal++; }, setActive: (value: boolean) => { active = value; }, backHandlers,
    replayEffects: () => { for (const slot of slots) if (slot && Object.hasOwn(slot, 'deps')) { slot.cleanup?.(); slot.cleanup = undefined; slot.deps = undefined; } },
  };
}
test('the audiobook grid opens before saved places arrive and keeps its resolved resume card on revisit and refresh', async () => {
  const catalog = deferred<unknown>(), refresh = deferred<unknown>();
  const first = deferred<ProgressPoint>(), second = deferred<ProgressPoint>();
  let visits = 0;
  const f = fixture('books', {
    capabilities:['spoken-collections','listening-progress'],
    bookRequests:{scope:'fixture', api:{} as any},
    request:async () => ++visits === 1 ? catalog.promise : refresh.promise,
    readProgress:async entry => entry.id === book ? first.promise : second.promise,
    play:async () => {},
  });
  const list = () => find(f.render(), p => p.numColumns !== undefined).props!;
  function loading() {
    const screen = list();
    assert.equal(screen.ListHeaderComponent.type.name, 'BookShelfLoading');
    assert.equal(screen.ListEmptyComponent, undefined);
    assert.equal(screen.data.length, 0);
  }
  loading();
  catalog.resolve({ items:[{id:book, title:'First book'}, {id:last, title:'Second book'}] });
  const checking = () => {
    const screen = list();
    assert.equal(screen.data.length, 2);
    const bookTile = screen.renderItem({ item:screen.data[0] });
    assert.equal(typeof bookTile.props.onPress, 'function');
    assert.equal(bookTile.props.disabled, false);
    find(screen.ListHeaderComponent, p => p.label === 'Checking saved places');
    find(screen.ListHeaderComponent, p => p.label === 'Find and request audiobooks');
    assert.equal(walk(screen.ListHeaderComponent).some(n => n.props?.accessibilityLabel?.startsWith('Continue ')), false);
  };
  await tick(); checking(); await tick();
  const point = { revision:1, epoch:0, partId:part, positionMs:14000, completed:false };
  second.resolve(point); await tick(); checking();
  first.resolve({ ...point, revision:0, partId:null, positionMs:0 }); await tick();
  const ready = () => {
    const screen = list();
    assert.equal(screen.data.length, 2);
    find(screen.ListHeaderComponent, p => p.accessibilityLabel?.startsWith('Continue Second book'));
    return screen;
  };
  ready();
  f.setActive(false); f.render(); f.setActive(true); ready();
  find(ready().ListHeaderComponent, p => p.label === 'Refresh collection').props!.onPress();
  ready();
  refresh.resolve({items:[]}); await tick();
  assert.equal(list().data.length, 0);
  assert.ok(textOf(list().ListEmptyComponent).includes('A good book starts here.'));
});
test('a populated audiobook shelf without saved progress has no resume carousel or invented recommendation', async () => {
  const f = fixture('books', { capabilities:['spoken-collections','listening-progress'],
    request:async () => ({items:[{id:book, title:'A book'}]}),
    readProgress:async () => ({revision:0, epoch:0, partId:null, positionMs:0, completed:false}), play:async () => {} });
  f.render(); await tick(); f.render(); await tick();
  const list = find(f.render(), p => p.numColumns !== undefined).props!;
  assert.equal(list.data.length, 1);
  assert.ok(textOf(list.ListHeaderComponent).includes('Your audiobooks'));
  assert.equal(walk(list.ListHeaderComponent).some(n => n.props?.accessibilityLabel?.startsWith('Continue ')), false);
});
test('offline Books resumes the latest unfinished download without visiting the catalog or promoting a completed book', async () => {
  const played: string[] = [];
  const ids = [book, last], local = ids.map((id, i) => ({ id, partId:part, mediaKind:'audiobook' as const,
    title: i ? 'Morning Star' : 'Finished book', progressKind:'books' as const, playedAt:100 - i, positionSeconds:43, downloadId:'a'.repeat(64) }));
  const f = fixture('books', { capabilities:[], offline:true, recentListens:local,
    readProgress:async entity => ({ revision:3, epoch:1, partId:part, positionMs:43000, completed:entity.id === book }),
    request:async () => { throw Error('No catalog access offline'); }, play:async () => { throw Error('No stream offline'); },
    playRecent:async item => { played.push(item.id); } });
  f.render(); await tick(); f.render(); await tick();
  const list = find(f.render(), p => p.numColumns !== undefined).props!;
  const button = find(list.ListHeaderComponent, p => p.accessibilityLabel?.startsWith('Continue Morning Star'));
  assert.equal(walk(list.ListHeaderComponent).some(node => node.props?.accessibilityLabel?.startsWith('Continue Finished book')),false);
  button.props!.onPress(); await tick(); assert.deepEqual(played,[last]);
});
test('a filtered book shelf distinguishes pending or failed progress from a genuinely empty result', async () => {
  const invalid = deferred<ProgressPoint>();
  const f = fixture('books', { capabilities:['spoken-collections','listening-progress'],
    request:async () => ({items:[{id:book, title:'A book'}]}), readProgress:() => invalid.promise, play:async () => {} });
  const list = () => find(f.render(), p => p.numColumns !== undefined).props!;
  list(); await tick();
  find(list().ListHeaderComponent, p => p.accessibilityRole === 'button' && textOf(p.children) === 'Finished').props!.onPress();
  assert.equal(list().ListEmptyComponent.props.label, 'Checking saved places');
  invalid.resolve({revision:0, epoch:0, partId:null, positionMs:-1, completed:false});
  await tick();
  assert.equal(list().ListEmptyComponent, undefined);
  find(list().ListHeaderComponent, p => p.message?.startsWith('Some saved places could not be loaded'));
});
test('audiobook requests open inside the shelf, support hardware back, and open an indexed spoken book', async () => {
  const paths: string[] = [];
  const f = fixture('books', { capabilities: ['spoken-collections','music-requests'], bookRequests: {scope: 'fixture', api: {} as any},
    request: async path => { paths.push(path); return path.includes('?') ? {items:[]} : {id:book,kind:'books',title:'The crossing',parts:[]}; },
    play: async () => { throw Error('Opening a book must leave playback alone'); } });
  f.render(); await tick();
  const open = () => find(f.render(), p => p.label === 'Find and request audiobooks').props!.onPress();
  open(); const panel = f.render(); assert.equal(panel.type, 'AudiobookRequests');
  assert.equal([...f.backHandlers].at(-1)!(), true);
  open(); f.render().props!.onOpen(book, 'The crossing'); await tick();
  assert.ok(paths.includes('/spoken/books/' + book)); assert.notEqual(f.render().type, 'AudiobookRequests');
});
test('actual spoken screen makes no catalog or progress request on a legacy server and exposes recovery', async () => {
  let calls = 0, checked = 0;
  const f = fixture('books', { capabilities: [], request: async () => { calls++; }, play: async () => undefined, readProgress: async () => { throw Error('Must not load'); }, checkServer: async () => { checked++; } });
  const screen = f.render(); await tick(); f.render(); assert.equal(calls, 0);
  find(screen, p => p.label === 'Check server again').props!.onPress(); await tick(); assert.equal(checked, 1);
  find(f.render(), p => p.label === 'How to add audiobooks').props!.onPress();
  assert.equal(f.render().type, 'SpokenImportHelp');
});
test('actual book chapters and downloads keep ordered parts, author and true final-part provenance', async () => {
  const plays: spoken.SpokenSelection[] = [], downloads: any[] = [];
  const bookDeletion = { eligibility: async () => 'seeding' as const, remove: async () => assert.fail('inspection cannot delete') };
  const actions: SpokenBrowserActions = { bookDeletion, capabilities: ['spoken-collections'], request: async path => path.startsWith('/spoken/books?') ? { items: [{ id: book, title: 'The crossing', author: 'A Writer' }] } : {
    id: book, kind: 'books', title: 'The crossing', author: 'A Writer', narrator: 'A Reader', series: 'Book one', parts: [
      { assetId: part, title: 'Part one', durationMs: 120000, chapters: [{ title: 'Departure', startMs: 0 }, { title: 'Arrival', startMs: 45000 }] },
      { assetId: last, title: 'Part two', durationMs: 60000, chapters: [] },
    ],
  }, play: async selection => { plays.push(selection); }, download: async (...args) => { downloads.push(args); } };
  const f = fixture('books', actions); f.render(); await tick();
  let screen = f.render(); let list = find(screen, p => p.numColumns !== undefined);
  const card = list.props!.renderItem({ item: list.props!.data[0] }); card.props!.onPress(); await tick();
  screen = f.render(); list = find(screen, p => p.numColumns !== undefined);
  assert.equal(list.props!.data.length, 3);
  assert.equal(walk(screen).some(node => node.type === 'DeleteTrackAction'),false);
  find(screen, p => p.label === 'Server deletion options').props!.onPress();
  const deletion = find(f.render(),p => p.deletion === bookDeletion).props!;
  assert.equal(deletion.book,true); assert.equal(deletion.track.id,book); assert.equal(deletion.track.title,'The crossing');
  deletion.onCancel(); assert.equal(walk(f.render()).some(node => node.type === 'DeleteTrackAction'),false);
  const chapter = list.props!.renderItem({ item: list.props!.data[1] });
  find(chapter, p => p.accessibilityLabel === 'Play Arrival').props!.onPress(); await tick();
  assert.equal(plays[0]!.startSeconds, 45); assert.equal(plays[0]!.collectionAuthor, 'A Writer');
  assert.deepEqual(Array.from(plays[0]!.allParts!, p => p.id), [part, last]);
  screen = f.render(); find(screen, p => p.accessibilityRole === 'tab' && textOf(p.children) === 'Audio files').props!.onPress();
  screen = f.render(); list = find(screen, p => p.numColumns !== undefined);
  const row = list.props!.renderItem({ item: list.props!.data[0] });
  find(row, p => p.label === 'Download Part one').props!.onPress(); await tick();
  assert.equal(downloads[0][3].entity.id, book); assert.equal(downloads[0][3].lastPartId, last);
});
test('actual podcast screen distinguishes subscription episodes from imported parts and resumes the episode identity', async () => {
  const plays: spoken.SpokenSelection[] = [];
  const f = fixture('podcasts', { capabilities: ['podcast-rss', 'feed-subscriptions'], request: async path => path === '/podcasts/feeds' ? { items: [{ id: book, title: 'A real feed' }] } : { items: [{ id: part, feedId: book, title: 'A real episode', durationSeconds: 2069, description: '<p>About the episode</p>' }], nextOffset: null }, play: async selection => { plays.push(selection); } });
  f.render(); await tick(); let screen = f.render();
  assert.equal(screen.type, 'PodcastLanding');
  screen.props!.onOpen(screen.props!.data.getSnapshot().feeds.items[0]); await tick();
  screen = f.render(); let list = find(screen, p => p.numColumns !== undefined);
  find(list.props!.renderItem({ item: list.props!.data[0] }), p => p.accessibilityLabel === 'Open A real episode').props!.onPress();
  screen = f.render(); find(screen, p => p.label === 'Play episode').props!.onPress(); await tick();
  assert.equal(plays[0]!.entity?.kind, 'rss'); assert.equal(plays[0]!.entity?.id, part); assert.equal(plays[0]!.resume, true);
  assert.equal(plays[0]!.entry.durationSeconds, 2069, 'publisher estimate stays metadata, not a UI resume bound');
});

test('retained hidden spoken screens neither fetch initially nor intercept Android Back', async () => {
  let calls = 0;
  const f = fixture('books', { capabilities: ['spoken-collections'], request: async () => { calls++; return { items: [{ id: book, title: 'A book' }] }; }, play: async () => undefined }, false);
  f.render(); await tick(); assert.equal(calls, 0); assert.equal(f.backHandlers.size, 0);
  f.setActive(true); f.render(); await tick(); f.render(); assert.equal(calls, 1); assert.equal(f.backHandlers.size, 1);
  f.setActive(false); f.render(); assert.equal(f.backHandlers.size, 0);
  f.setActive(true); const screen = f.render(); await tick(); assert.equal(calls, 1, 'returning preserves the existing library');
  assert.equal(find(screen, p => p.numColumns !== undefined).props!.data.length, 1);
});

test('React effect cleanup replay reloads an existing RSS library rather than reporting an empty shelf', async () => {
  let requests = 0;
  const f = fixture('podcasts', { capabilities: ['podcast-rss'], request: async path => { if (path === '/podcasts/feeds') { requests++; return { items: [{ id: book, title: 'An existing subscription' }] }; } return { items: [], nextOffset: null }; }, play: async () => undefined });
  f.render(); await tick(); assert.equal(f.render().props!.data.getSnapshot().feeds.items.length, 1);
  f.replayEffects(); f.render(); await tick();
  assert.equal(requests, 2);
  assert.equal(f.render().props!.data.getSnapshot().feeds.items[0].title, 'An existing subscription');
});

test('podcast landing remains available without spoken capability and automatically loads both supported libraries', async () => {
  const paths: string[] = [];
  const legacy = fixture('podcasts', { capabilities: [], request: async path => { paths.push(path); }, play: async () => undefined });
  assert.equal(legacy.render().type, 'PodcastLanding'); await tick(); assert.equal(paths.length, 0);
  const modern = fixture('podcasts', { capabilities: ['podcast-rss', 'spoken-collections'], request: async path => { paths.push(path); return { items: [] }; }, play: async () => undefined });
  modern.render(); await tick(); assert.deepEqual(paths.sort(), ['/podcasts/feeds', '/spoken/shows?take=100'].sort());
});

test('unfolding keeps the active book and switching books in the sidebar uses one Back to the shelf', async () => {
  const books = [{ id: book, title: 'The crossing' }, { id: last, title: 'The return' }];
  const f = fixture('books', { capabilities: ['spoken-collections'], request: async path => {
    if (path.includes('?take')) return { items: books };
    const selected = books.find(item => path.endsWith(item.id))!;
    return { ...selected, kind: 'books', parts: [] };
  }, play: async () => {} });
  f.render(); await tick();
  let list = find(f.render(), p => p.numColumns !== undefined);
  list.props!.renderItem({ item: list.props!.data[0] }).props.onPress(); await tick();
  find(f.render(), p => !!p.onLayout).props!.onLayout({ nativeEvent: { layout: { width: 670 } } });
  const master = find(f.render(), p => p.accessibilityLabel === 'Audiobook library');
  assert.ok(master.props!.renderItem({ item: master.props!.data[0] }).props.accessibilityState.selected);
  master.props!.renderItem({ item: master.props!.data[1] }).props.onPress(); await tick();
  const screen = f.render(); list = find(screen, p => p.numColumns !== undefined);
  assert.ok(textOf(list.props!.ListHeaderComponent).includes('The return'));
  find(screen, p => p.label === 'Back to your library').props!.onPress(); await tick();
  assert.equal(find(f.render(), p => p.numColumns !== undefined).props!.data.length, 2);
});

test('the contextual requests shortcut opens audiobook history exactly once', async () => {
  const f = fixture('books', { capabilities: ['spoken-collections'], bookRequests: { scope: 'test', api: {} as any },
    request: async () => ({ items: [] }), play: async () => {} });
  f.render(); await tick();
  f.requests(); f.render(); assert.equal(f.render().props!.initialTab, 'requests');
  f.render().props!.onBack(); assert.notEqual(f.render().type, 'AudiobookRequests');
  f.search(); f.render(); assert.equal(f.render().type, 'SpokenLibrarySearch');
});

test('contextual podcast search stays in the library and Android Back returns to subscriptions', async () => {
  const f = fixture('podcasts', { capabilities: ['podcast-rss'], request: async () => ({ items: [] }), play: async () => {} });
  f.render(); await tick();
  f.search(); f.render();
  assert.equal(f.render().type, 'SpokenLibrarySearch');
  assert.equal([...f.backHandlers].at(-1)!(), true);
  assert.equal(f.render().type, 'PodcastLanding');
});

const recentBook: BookSpotlight['item'] = {
  id: book, title: 'Morning Star', artist: 'Pierce Brown', partId: part, mediaKind: 'audiobook',
  progressKind: 'books', positionSeconds: 46, playedAt: 2, downloadId: 'local-file',
};
const bookDetail = { kind:'books', id:book, title:'Morning Star', author:'Pierce Brown', parts:[
  { assetId:part, title:'Volume one', durationMs:90000,
    chapters:[{title:'Departure',startMs:0}, {title:'Arrival',startMs:45000}] },
  { assetId:last, title:'Volume two', durationMs:30000, chapters:[{title:'Epilogue',startMs:0}] },
] };
function spotlight(onBack = () => {}) {
  return { item:recentBook, anchor:{ current:null }, hideJacket:false, onBack };
}

test('opening a recent jacket fetches that book directly, leads with its current chapter and preserves earlier chapters', async () => {
  const paths: string[] = [], plays: spoken.SpokenSelection[] = [];
  let closed = false;
  const f = fixture('books', { capabilities:['spoken-collections'],
    request: async path => { paths.push(path); return bookDetail; }, play: async value => { plays.push(value); },
  }, true, spotlight(() => { closed = true; }));
  f.render(); await tick();
  let tree = f.render(), list = find(tree, p => p.numColumns !== undefined).props!;
  assert.deepEqual(paths, ['/spoken/books/' + book]);
  assert.equal(plays.length, 0);
  assert.deepEqual(Array.from(list.data, (r: any) => r.chapter.title), ['Arrival', 'Epilogue']);
  const current = find(list.renderItem({item:list.data[0]}), p => p.accessibilityLabel === 'Play Arrival').props!;
  assert.equal(current.accessibilityState.selected, true);
  find(tree, p => p.accessibilityLabel === 'Show previous chapters').props!.onPress();
  tree = f.render(); list = find(tree, p => p.numColumns !== undefined).props!;
  assert.deepEqual(Array.from(list.data, (r: any) => r.ordinal), [1, 2, 3]);
  find(tree, p => p.label === 'Back to Home').props!.onPress();
  assert.equal(closed, true); assert.equal(plays.length, 0);
});

test('Home and library book details offer a labeled server management entry with verified book identity', async () => {
  const deletion = { eligibility: async () => 'deletable' as const, remove: async () => assert.fail('opening options cannot delete') };
  const oldBook = { ...recentBook, id:part, progressKind:undefined, artworkRef:{kind:'books' as const,id:book} };
  for (const item of [recentBook, oldBook]) {
    const paths:string[] = [];
    const f = fixture('books', {capabilities:['spoken-collections'],bookDeletion:deletion,play:async () => {},
      request:async path => {paths.push(path); return bookDetail;},
    }, true, {...spotlight(),item});
    f.render(); await tick();
    assert.deepEqual(paths,['/spoken/books/'+book]);
    const screen=f.render();
    assert.equal(walk(screen).some(n=>n.type==='DeleteTrackAction'),false);
    find(screen,p=>p.label==='Server deletion options').props!.onPress();
    const control=find(f.render(),p=>p.deletion===deletion).props!;
    assert.equal(control.book,true); assert.equal(control.track.id,book);
  }
});
test('an unlinked download explains server deletion without using its local part ID for a server lookup', async () => {
  const f=fixture('books',{capabilities:['spoken-collections'],request:async()=>assert.fail('unlinked download'),play:async()=>{},
    bookDeletion:{eligibility:async()=>assert.fail('unlinked book inspection'),remove:async()=>assert.fail('unlinked book removal')},
  },true,{...spotlight(),item:{...recentBook,id:part,progressKind:undefined}});
  f.render(); await tick();
  find(f.render(),p=>p.label==='Server deletion options').props!.onPress();
  const opened=f.render(); assert.equal(walk(opened).some(n=>n.type==='DeleteTrackAction'),false);
  find(opened,p=>typeof p.children==='string' && p.children.includes('isn’t linked to a server audiobook'));
});
test('offline recent detail uses saved chapters, seeks the downloaded part, and can resume an older download without metadata', async () => {
  const pages = [spoken.parseSpoken(bookDetail, {kind:'book', id:book}), undefined];
  for (const page of pages) {
    const reads: string[] = [], selections: spoken.SpokenSelection[] = [], resumes: string[] = [];
    const f = fixture('books', { capabilities:[], offline:true,
      request: async () => { throw Error('An offline detail made a network request'); },
      readOfflineBook: async item => { reads.push(item.id); return page; },
      playOfflineChapter: async (_item, selection) => { selections.push(selection); },
      playRecent: async item => { resumes.push(item.id); },
      play: async () => { throw Error('Unexpected remote play'); },
    }, true, spotlight());
    f.render(); await tick();
    const tree = f.render();
    assert.deepEqual(reads, [book]);
    find(tree, p => p.label === 'Server deletion options').props!.onPress();
    find(f.render(),p=>typeof p.children==='string' && p.children.startsWith('Connect to Cadence Server to check deletion'));
    assert.equal(walk(f.render()).some(n=>n.type==='DeleteTrackAction'),false);
    find(f.render(),p=>p.label==='Close').props!.onPress();
    if (page) {
      const list = find(tree, p => p.numColumns !== undefined).props!;
      const chapter = find(list.renderItem({ item:list.data[0] }), p => p.accessibilityLabel === 'Play Arrival').props!;
      assert.equal(chapter.disabled, false); chapter.onPress(); await tick();
      assert.equal(selections[0]?.startSeconds, 45);
      const absent = find(list.renderItem({ item:list.data[1] }), p => p.accessibilityLabel === 'Play Epilogue').props!;
      assert.equal(absent.disabled, true);
    } else {
      find(tree, p => p.message?.includes('Chapter details are unavailable offline'));
    }
    find(f.render(), p => p.label === 'Resume').props!.onPress(); await tick();
    assert.deepEqual(resumes, [book]);
  }
});

test('Library add opens the active collection’s import, request or discovery flow', () => {
  const actions: SpokenBrowserActions = {capabilities:['spoken-collections','podcast-rss'], request:async() => ({items:[]}), play:async() => {}};
  const books = fixture('books', actions);
  books.render(); books.add(); books.render();
  assert.equal(books.render().type, 'SpokenImportHelp');
  const requestBooks = fixture('books', {...actions, bookRequests:{scope:'library',api:{} as any}});
  requestBooks.render(); requestBooks.add(); requestBooks.render();
  assert.equal(requestBooks.render().type, 'AudiobookRequests');
  const podcasts = fixture('podcasts', actions);
  podcasts.render(); podcasts.add(); podcasts.render();
  assert.equal(podcasts.render().props?.directory, 'open');
});
