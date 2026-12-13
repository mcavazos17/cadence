import * as layout from './layout';
import * as searchHelp from '../discovery/search-help';
import * as librarySearch from '../library/search';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { MusicRequestsModel } from '../music-requests/model';
import * as review from '../music-requests/catalog-review';
import * as wire from '../music-requests/types';
import * as bookSearch from '../audiobook-requests/search';
import * as spelling from '../discovery/spelling';
import * as previewSamples from '../music-requests/previews';
import { glassMaterial } from './glass';
import { palettes } from './palettes';
import { SessionError } from '../session/client';
type Node = { type: any; props: Record<string, any> };

test('Find music cards swipe or tap without opening a result, and only a chosen video starts a preview',()=>{
  const f=fixture('./FindMusicCards.tsx','FindMusicCards',{'../music-requests/previews':previewSamples,'./YouTubePreview':{YouTubePreview:'YouTubePreview'}});
  const best={key:'album',kind:'album',title:'Blue Tides',credit:'North Shore Assembly',score:120,alternatives:[{source:'Apple Music',item:{id:17}}]};
  const upload={source:'YouTube',item:{kind:'video',id:'abc01234567'}};
  const live={key:'live',kind:'song',title:'Blue Tides (Live)',credit:'Field Sessions',score:101,alternatives:[upload]};
  const opened:unknown[]=[];
  const props={rows:[best,live],active:true,loading:false,open:(hit:unknown)=>opened.push(hit),artwork:()=>null};
  const screen=()=>f.render(props),tab=(label:string)=>find(screen(),p=>p.accessibilityLabel===label).props;
  const player=()=>walk(screen()).find(n=>n.type==='YouTubePreview');
  assert.equal(tab('Best Match, card 1 of 2').accessibilityState.selected,true);
  find(screen(),p=>p.horizontal===true).props.onMomentumScrollEnd({nativeEvent:{contentOffset:{x:371}}});
  assert.equal(tab('Preview, card 2 of 2').accessibilityState.selected,true);
  assert.equal(player(),undefined);
  tab('Preview Blue Tides (Live) on YouTube').onPress();
  assert.equal(player()?.props.videoId,'abc01234567');
  const newer={...live,key:'new',title:'Later arrival',score:130,alternatives:[{source:'YouTube',item:{kind:'video',id:'def01234567'}}]};
  props.rows=[newer,best,live];
  assert.equal(player()?.props.videoId,'abc01234567');
  assert.deepEqual(opened,[]);
  tab('Review Blue Tides (Live) on YouTube').onPress();
  assert.equal(opened[0],upload);
  assert.equal(player(),undefined);
  tab('Preview Blue Tides (Live) on YouTube').onPress();
  tab('Best Match, card 1 of 2').onPress();
  assert.equal(player(),undefined);
  tab('Preview, card 2 of 2').onPress();
  assert.equal(player(),undefined);
  tab('Preview Later arrival on YouTube').onPress();
  props.active=false;
  assert.equal(player(),undefined);
  props.active=true;
  assert.equal(player(),undefined);
});

test('an unrelated video cannot displace a stronger catalog sample and artists have a clear no-preview state',()=>{
  const f=fixture('./FindMusicCards.tsx','FindMusicCards',{'../music-requests/previews':previewSamples,'./YouTubePreview':{YouTubePreview:'YouTubePreview'}});
  const song={key:'song',kind:'song',title:'Blue Tides',credit:'North Shore Assembly',score:125,alternatives:[{source:'Apple Music',item:{id:17}}]};
  const weak={key:'weak',kind:'song',title:'Different upload',credit:'Elsewhere',score:5,alternatives:[{source:'YouTube',item:{kind:'video',id:'abc01234567'}}]};
  const props={rows:[song,weak],active:true,loading:false,open:()=>assert.fail(),artwork:()=>null};
  const screen=()=>f.render(props);
  find(screen(),p=>p.accessibilityLabel==='Preview, card 2 of 2').props.onPress();
  const sample=find(screen(),(_p,n)=>n.type==='CandidatePreview');
  assert.equal(sample.props.candidate.title,'Blue Tides');
  assert.equal(sample.props.closeOnUnmount,true);
  find(screen(),p=>p.accessibilityLabel==='Best Match, card 1 of 2').props.onPress();
  assert.equal(walk(screen()).some(n=>n.type==='CandidatePreview'),false);
  props.rows=[{...song,kind:'artist'}];
  find(screen(),p=>p.accessibilityLabel==='Preview, card 2 of 2').props.onPress();
  find(screen(),p=>p.children==='No preview is available for these results.');
});
function walk(node: any): Node[] { return !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(walk) : [node, ...walk(node.props?.children), ...walk(node.props?.ListHeaderComponent), ...walk(node.props?.ListEmptyComponent), ...walk(node.props?.ListFooterComponent)]; }
function find(tree: Node, predicate: (props: Record<string, any>, node: Node) => boolean): Node { const found = walk(tree).find(node => predicate(node.props || {}, node)); assert.ok(found); return found; }
function fixture(file: string, exportsName: string, imports: Record<string, unknown> = {}) {
  const slots: any[] = [], effects: (() => void)[] = [], timers = new Map<number, () => void>(), stateListeners = new Set<(state: string) => void>(); let cursor = 0, timerId = 0;
  const hooks = {
    memo: (fn: unknown) => fn, useCallback(fn: unknown, deps: unknown[]): unknown { return hooks.useMemo(() => fn, deps); },
    useMemo(fn: () => any, deps: any[]) { const i = cursor++, old = slots[i]; if (!old || deps.some((dep, j) => dep !== old.deps[j])) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useState(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (v: any) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useRef(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useSyncExternalStore(_subscribe: any, get: () => unknown) { return get(); },
    useEffect(fn: () => any, deps: any[] = []) { const i = cursor++, previous = slots[i]; if (!previous || deps.some((item, index) => item !== previous.deps[index])) { effects.push(() => { previous?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); } },
  };
  Object.assign(hooks, { useLayoutEffect: hooks.useEffect });
  const jsx = (type: unknown, props: unknown, key?: string) => ({ type, props, key });
  const modules: Record<string, unknown> = { './CadenceIntelligence': { RecordingComparison: 'RecordingComparison' },
    './SearchHelp': { useSearchPreference: () => true, LunaSwitch: 'LunaSwitch' }, './LoadingSkeleton': {MediaRowsSkeleton:'MediaRowsSkeleton'}, './DockSearchFilters': { DockSearchFilters: 'DockSearchFilters' }, '../discovery/album-editions': {}, './Motion': { MotionPressable:'MotionPressable', MotionScene:'MotionScene' }, '../music-requests/catalog-review': review, './MusicCatalogSearch': { MusicCatalogSearch: 'MusicCatalogSearch' }, './ArtistCatalog': { ArtistCatalog: 'ArtistCatalog' }, react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { StyleSheet: { create: (v: any) => v, hairlineWidth: 1 }, AppState: { currentState: 'active', addEventListener: (_: string, fn: (state: string) => void) => { stateListeners.add(fn); return { remove: () => stateListeners.delete(fn) }; } },
      BackHandler: { addEventListener: () => ({ remove() {} }) }, Keyboard: { dismiss() {} }, useWindowDimensions: () => ({ width: 411, fontScale: 1 }), ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'Pressable', 'View', 'TextInput', 'Modal'].map(name => [name, name])) },
    './LocalSearchResults': {LocalSearchResults:'LocalSearchResults'}, './layout': layout, './ArtistAlbumTile': { ArtistAlbumTile: 'ArtistAlbumTile' },
    './GlassSheet': { GlassSheet: 'GlassSheet', SheetScrollView: 'ScrollView', SheetFlatList: 'SheetFlatList' },
    './DeleteTrackAction': { DeleteTrackAction: 'DeleteTrackAction' }, '../session/client': { SessionError },
    'expo/fetch': { fetch: async () => {throw Error('Unexpected public lookup');} },
    '../audiobook-requests/search': bookSearch, '../discovery/spelling': spelling,
    expo: { uuid: { v4: () => '00000000-0000-4000-8000-000000000003' } }, '../music-requests/model': { MusicRequestsModel }, '../music-requests/types': wire,
    './components': Object.fromEntries(['ActionButton', 'Artwork', 'CollectionLink', 'IconButton', 'Label', 'Notice', 'Title'].map(name => [name, name]).concat([['durationLabel', (n: number) => String(n)] as any])),
    './SongLookup': { SongLookup: 'SongLookup' }, './CandidatePreview': { CandidatePreview: 'CandidatePreview' }, './Icons': { Icon: 'Icon' }, './theme': { useCadenceTheme: () => ({ colors: palettes.dark.colors, material: glassMaterial(palettes.dark.colors, 'dark') }) }, './ArtistProfile': { ArtistProfile: 'ArtistProfile', AlbumProfile: 'AlbumProfile', DiscoveryArtwork: 'DiscoveryArtwork', DiscoveryReleaseProfile: 'DiscoveryReleaseProfile' }, './AlbumImportReview': { AlbumImportReview: 'AlbumImportReview' }, './MusicRequestsPanel': { MusicRequestsPanel: 'MusicRequestsPanel' }, ...imports,
  };
  if (file === './LocalSearchResults.tsx') {
    const help = { exports: {} };
    const source = readFileSync(new URL('./SearchHelp.tsx', import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
    runInNewContext(compiled.outputText, { module:help, exports:help.exports, require:(name:string) => modules[name] });
    modules['./SearchHelp'] = help.exports;
  }
  const module = { exports: {} as Record<string, (props: any) => Node> };
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(code, { module, exports: module.exports, require: (name: string) => {
    if (name.endsWith('/DockScroll')) return { ...(modules['react-native'] as object), useDockClearance: () => 0 }; assert.ok(name in modules, name); return modules[name]; },
    AbortController, setTimeout, clearTimeout, requestIdleCallback: setImmediate, cancelIdleCallback: clearImmediate,
    setInterval: (fn: () => void, ms: number) => { assert.ok(ms >= 15000); const id = ++timerId; timers.set(id, fn); return id; }, clearInterval: (id: number) => timers.delete(id) });
  let browserKey: string | undefined;
  return { render(props: any) { cursor = 0; let node = module.exports[exportsName]!(props);
    while (typeof node.type === 'function') {
      if (exportsName === 'LibraryBrowser' && node.type.name === 'BrowserContent') {
        const key = (node as Node & { key?: string }).key;
        if (key !== browserKey) { slots.splice(cursor).forEach(slot => slot?.cleanup?.()); browserKey = key; }
      }
      node = node.type(node.props);
    }
    effects.splice(0).forEach(fn => fn()); return node; },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); }, foreground(value: boolean) { stateListeners.forEach(fn => fn(value ? 'active' : 'background')); }, timers };
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
test('parked Search artwork prepares a cached image before activation and leaves cache misses offline', async () => {
  const uri = 'file:///cache/synthetic.cover';
  let requests = 0;
  const f = fixture('./components.tsx', 'Artwork', {
    'react-native': { View: 'View', Image: 'Image', PixelRatio: {getPixelSizeForLayoutSize: () => 128},
      Platform: {select: () => 'monospace'}, StyleSheet: {create: (style: unknown) => style} },
    '../artwork/cache': {artworkScope: () => 'test-library', knownTrackAlbum: () => undefined,
      cachedArtwork: (_scope: string, _kind: string, id: string) => id === 'cached' ? uri : undefined,
      fetchArtwork: async () => { requests++; return uri; }},
    '../artwork/retry': {}, '../metadata/cover-events': {verifiedCoverRevision: () => 0},
  });
  const props = {entityId: 'missing', title: 'Test cover', cacheOnly: true, visibleAlbum: false};
  f.render(props); await tick();
  assert.ok(!walk(f.render(props)).some(node => node.type === 'Image'));
  props.entityId = 'cached';
  f.render(props); await tick();
  assert.equal(find(f.render(props), (_p, n) => n.type === 'Image').props.source.uri, uri);
  assert.equal(requests, 0);
  assert.equal(find(f.render({...props, cacheOnly: false, visibleAlbum: undefined}), (_p, n) => n.type === 'Image').props.source.uri, uri);
  assert.equal(requests, 1);
  f.unmount();
});
test('track menus keep ordinary controls during lookup and offer deletion only after eligibility is verified', async () => {
  const f = fixture('./DeleteTrackAction.tsx', 'DeleteTrackAction');
  const deleted: string[] = [];
  let ready!: (status: string) => void, done = 0, reads = 0;
  const props = { track: { id: id(4), title: 'Ocean', artist: 'Synthetic Artist' }, deletion: {
    eligibility: async () => { reads++; return new Promise<string>(resolve => { ready = resolve; }); },
    remove: async (trackId: string) => { deleted.push(trackId); },
  }, onDone: () => { done++; }, children: {type:'ActionButton',props:{label:'Download'}} };
  const noDelete = () => assert.ok(!walk(f.render(props)).some(n => n.props?.accessibilityLabel === 'Delete from server…'));
  const press = (label: string) => find(f.render(props), p => (p.label ?? p.accessibilityLabel) === label).props.onPress();
  noDelete(); assert.ok(find(f.render(props), p => p.label === 'Download')); assert.equal(reads,1);
  ready('read-only'); await tick(); noDelete();
  assert.ok(find(f.render(props), p => p.children === 'Stored in your read-only music library.'));
  props.track = { ...props.track, id:id(5) }; noDelete();
  assert.ok(!walk(f.render(props)).some(n => n.props?.children === 'Stored in your read-only music library.'));
  ready('deletable'); await tick();
  assert.deepEqual(deleted, []);
  press('Delete from server…'); press('Keep song');
  assert.deepEqual(deleted, []);
  press('Delete from server…');
  const confirm = find(f.render(props), p => p.accessibilityLabel === 'Permanently delete song');
  confirm.props.onPress(); confirm.props.onPress(); await tick();
  assert.deepEqual(deleted, [id(5)]); assert.equal(done, 1);
});
test('songs and whole books explain seeding, keep ordinary actions, and announce a refusal after confirmation', async () => {
  for (const book of [false, true]) {
    const f = fixture('./DeleteTrackAction.tsx', 'DeleteTrackAction');
    let status = 'seeding', calls = 0;
    const props = { book, track: {id:id(4),title:'Fixture item'}, deletion: {
      eligibility: async () => status, remove: async () => { calls++; status = 'seeding'; throw new SessionError('torrent_seeding'); },
    }, children:{type:'ActionButton',props:{label:'Play'}}, onDone: () => assert.fail('blocked') };
    const noun = book ? 'audiobook' : 'song', press = (label: string) => find(f.render(props), p => (p.accessibilityLabel ?? p.label) === label).props.onPress();
    function blocked() {
      const tree = f.render(props);
      assert.ok(find(tree,p => p.accessibilityRole === 'alert' && p.children.includes('torrent') && p.children.includes('seeding')));
      assert.ok(find(tree,p => p.label === 'Play')); assert.ok(!walk(tree).some(n => n.props?.accessibilityLabel === 'Delete from server…'));
    }
    f.render(props); await tick(); blocked(); assert.equal(calls,0);
    status='deletable'; props.deletion.eligibility = async () => status;
    f.render(props); await tick(); press('Delete from server…'); press('Keep '+noun); assert.equal(calls,0);
    press('Delete from server…');
    if (book) assert.ok(find(f.render(props), p => Array.isArray(p.children) && p.children.join('').includes('Audio files used by another library item are kept.')));
    press('Permanently delete '+noun); await tick(); f.render(props); await tick();
    blocked(); assert.equal(calls,1);
  }
});
test('book deletion explains pending checks, device grants, connection failures and unavailable servers', async () => {
  for (const [code, copy] of [
    ['music_deletion_denied','doesn’t have permission'], ['incompatible','unavailable on this server'],
    ['network','Couldn’t reach Cadence Server'], ['approval_required','Reconnect this device'],
    ['unavailable','couldn’t verify that this audiobook'],
  ] as const) {
    const f=fixture('./DeleteTrackAction.tsx','DeleteTrackAction');
    let checked=0, removed=0;
    const props={book:true,track:{id:id(5),title:'Morning Star'},deletion:{
      eligibility:async () => { if (++checked > 1) return 'deletable'; if (code==='unavailable') return code; throw new SessionError(code); },
      remove:async () => {removed++;},
    },onDone:()=>{}};
    const pending=f.render(props);
    find(pending,p=>typeof p.children==='string' && p.children.startsWith('Checking whether this audiobook'));
    await tick();
    const blocked=f.render(props);
    find(blocked,p=>typeof p.children==='string' && p.children.includes(copy));
    assert.equal(walk(blocked).some(n=>n.props?.accessibilityLabel==='Delete from server…'),false);
    find(blocked,p=>p.label==='Check again').props.onPress();
    f.render(props); await tick();
    find(f.render(props),p=>p.accessibilityLabel==='Delete from server…'); assert.equal(removed,0);
  }
});
test('late eligibility, unavailable responses and refused deletes cannot enable a stale destructive action', async () => {
  const f = fixture('./DeleteTrackAction.tsx', 'DeleteTrackAction');
  let done!: (status: string) => void; let mutations=0;
  const props = { track: {id:id(2),title:'First'}, deletion:{
    eligibility: () => new Promise<string>(resolve => { done = resolve; }),
    remove: async () => { mutations++; throw new SessionError('track_not_deletable'); },
  }, onDone: () => assert.fail('refused deletion') };
  const offered = () => walk(f.render(props)).find(n => n.props?.accessibilityLabel === 'Delete from server…');
  assert.equal(offered(),undefined);
  const first=done;
  props.track={id:id(3),title:'Second'};
  assert.equal(offered(),undefined);
  done('unavailable'); first('deletable'); await tick(); assert.equal(offered(),undefined);
  props.deletion.eligibility=async () => {throw new Error('offline');};
  assert.equal(offered(),undefined); await tick(); assert.equal(offered(),undefined);
  let status='deletable';
  props.deletion.eligibility=async () => status;
  assert.equal(offered(),undefined); await tick(); offered()!.props.onPress();
  status='read-only';
  const stale=find(f.render(props),p=>p.accessibilityLabel==='Permanently delete song');
  stale.props.onPress(); await tick(); assert.equal(offered(),undefined); await tick(); assert.equal(offered(),undefined);
  assert.ok(find(f.render(props),p=>p.children==='Stored in your read-only music library.'));
  stale.props.onPress(); await tick(); assert.equal(mutations,1);
});
test('audiobook search reviews an edition, reuses the original operation after a lost response, and opens the spoken book', async () => {
  const f = fixture('./AudiobookRequests.tsx', 'AudiobookRequests');
  const operations: string[] = [], opened: string[] = [], searches: string[] = [];
  const edition = { candidateId:id(9), title:'The crossing, unabridged', seeders:3, sizeBytes:750_000_000 };
  const ready = { id:id(4), title:edition.title, status:'available', bookId:id(5) };
  const api = {
    options:async () => ({allowed:true,configured:true,pollAfterSeconds:30}),
    search:async (query: string) => { searches.push(query); return {items:[edition],expiresUtc:new Date(Date.now()+60000).toISOString()}; },
    create:async (operation:string, candidate:string) => {
      assert.equal(candidate,edition.candidateId); operations.push(operation);
      if (operations.length===1) throw Error('ambiguous transport outcome');
      return ready;
    },
    list:async () => ({items:[ready]}),
  };
  const props = {api, onOpen:(bookId:string) => opened.push(bookId), onBack() {}};
  f.render(props); await tick();
  find(f.render(props), p => p.accessibilityLabel === 'Audiobook title or author').props.onChangeText('The crossing');
  find(f.render(props), p => p.label === 'Search audiobooks').props.onPress(); await tick();
  const list = find(f.render(props), (_p,n) => n.type==='FlatList');
  list.props.renderItem({item:list.props.data[0]}).props.onPress();
  assert.deepEqual(searches,['The crossing']); assert.equal(operations.length,0);
  find(f.render(props),p=>p.label==='Request this audiobook').props.onPress(); await tick();
  find(f.render(props),p=>p.label==='Request this audiobook').props.onPress(); await tick();
  assert.deepEqual(operations,[id(3),id(3)]);
  const history=find(f.render(props), (_p,n)=>n.type==='FlatList');
  history.props.renderItem({item:history.props.data[0]}).props.onPress(); assert.deepEqual(opened,[id(5)]);
  f.unmount();
});
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const queued: wire.MusicRequest = { id: id(1), provider: 'droppedneedle', kind: 'track', title: 'Real title', artist: 'Real artist', status: 'indexing', createdUtc: '2026-11-20T16:00:00Z', updatedUtc: '2026-11-20T16:00:00Z' };
let actionScope = 0;
const actions = (overrides: Partial<wire.MusicRequestActions> = {}): wire.MusicRequestActions => ({ scopeKey: 'scope-' + (++actionScope), enabled: true,
  options: async () => ({ allowed: true, providers: [{ id: 'droppedneedle', label: 'DroppedNeedle', kinds: ['track', 'album'] }], pollAfterSeconds: 15 }),
  search: async () => ({ items: [], expiresUtc: '2026-11-20T17:00:00Z' }), list: async () => ({ items: [queued] }), get: async () => queued, create: async () => queued, onPlayReady: async () => {}, ...overrides });

test('release review shows one status and one retry action when its provider is busy', async () => {
  const f = fixture('./MusicRequestsPanel.tsx','MusicRequestsPanel',{'../music-requests/model':{ MusicRequestsModel: class extends MusicRequestsModel {
    constructor(api:wire.MusicRequestActions,uuid:()=>string) {super(api,uuid,()=>0,async()=>{});}
  }}});
  let searches=0,creates=0;
  const api=actions({options:async()=>({allowed:true,providers:[{id:'lidarr',label:'Lidarr',kinds:['album']}],pollAfterSeconds:15}),
    search:async()=>{searches++;throw {code:'rate_limited'};},create:async()=>{creates++;return queued;}});
  const props={actions:api,mode:'discover',query:'The Life of Pablo',albumLookup:id(7),onRequests(){}};
  f.render(props);await tick();f.render(props);await tick();
  const list=find(f.render(props),(_p,n)=>n.type==='FlatList');
  assert.equal(searches,2);assert.equal(list.props.ListEmptyComponent,undefined);
  assert.equal(walk(list).filter(n=>n.type==='Notice' && n.props.actionLabel==='Try again').length,1);
  assert.equal(creates,0);f.unmount();
});

test('a full queue explains why an album was refused, opens Requests and only retries on a new tap', async () => {
  const f = fixture('./MusicRequestsPanel.tsx', 'MusicRequestsPanel');
  let visits = 0;
  const operations: string[] = [];
  const candidate: wire.MusicCandidate = { candidateId: id(6), provider: 'quarry', kind: 'album', title: 'Virtual Self', artist: 'Virtual Self', musicBrainzReleaseGroupId: id(7) };
  const api = actions({ options: async () => ({ allowed: true, providers: [{ id: 'quarry', label: 'Quarry', kinds: ['album'] }], pollAfterSeconds: 15 }),
    search: async () => ({ items: [candidate], expiresUtc: '2026-11-20T17:00:00Z' }),
    create: async operation => { operations.push(operation); if (operations.length === 1) throw { code: 'request_limit' }; return queued; } });
  const props = { actions: api, mode: 'discover', query: 'Virtual Self', albumLookup: id(7), onRequests() { visits++; } };
  f.render(props); await tick(); f.render(props); await tick();
  const row = () => {
    const list = find(f.render(props), (_p, node) => node.type === 'FlatList');
    return list.props.renderItem({ item: list.props.data[0] });
  };
  find(row(), p => p.label === 'Request album').props.onPress(); await tick();
  const notice = find(f.render(props), p => p.actionLabel === 'View requests');
  assert.match(notice.props.message, /queue is full/);
  notice.props.action(); assert.equal(visits, 1); assert.deepEqual(operations, [id(3)]);
  find(row(), p => p.label === 'Request album').props.onPress(); await tick();
  assert.deepEqual(operations, [id(3), id(3)]);
  assert.ok(find(row(), p => p.label === 'View request')); f.unmount();
});

test('inline search help follows the current online tab and never replaces an unfinished draft', () => {
  const f = fixture('./LibraryBrowser.tsx', 'LibraryBrowser');
  const drafts: string[] = [];
  const props = { searchMode: true, localSearch: { online: true }, onSearchSelection() {},
    onLocalDraft: (query: string) => drafts.push(query), intelligence: { search: () => assert.fail('UI must debounce first') },
    snapshot: { scope: { kind: 'tracks', query: '' }, items: [], total: 0, revision: 1 },
    title: 'Music', musicRequests: actions() };
  const edit = (query: string) => find(f.render(props), (_p, n) => n.type === 'TextInput').props.onChangeText(query);
  const result = (overrides = {}) => find(f.render({...props,...overrides}), (_p, n) =>
    n.type === 'LocalSearchResults' || n.type === 'MusicRequestsPanel').props;
  f.render(props);
  edit('Arttst');
  assert.equal(result().help.api, props.intelligence);
  assert.equal(result({intelligence:undefined}).help, undefined);
  assert.equal(result({active:false}).help, undefined);
  assert.equal(result({tabVisible:false}).help, undefined);
  assert.equal(result({localSearch:{online:false}}).help, undefined);
  result().help.choose('Artist');
  assert.deepEqual(drafts, ['Arttst', 'Artist']);
  find(f.render(props), p => p.accessibilityLabel === 'Find music').props.onPress();
  edit('Artst song');
  assert.equal(result().help,undefined);
  find(f.render(props), (_p,n) => n.type === 'TextInput').props.onSubmitEditing();
  result().help.choose('Artist Song');
  assert.equal(result().query, 'Artist Song');
  assert.equal(drafts.length, 2);
  find(f.render(props), p => p.accessibilityLabel === 'Requests').props.onPress();
  assert.equal(result().help,undefined);
  f.unmount();
});

test('library miss runs assistance after local ranking, shows the real track, and Original only restores the miss', async () => {
  const f = fixture('./LocalSearchResults.tsx', 'LocalSearchResults', {
    '../library/search': librarySearch, '../discovery/search-help': searchHelp,
    './SearchResultRow': { SearchResultRow: 'Row' }, 'expo-secure-store': {},
  });
  const track = { kind:'track', id:'track-1', title:'Northern Lights', artist:'North', available:true } as const;
  const records = [librarySearch.searchRecord(track as Parameters<typeof librarySearch.searchRecord>[0])];
  const calls:string[] = [];
  const props = { active:true, online:true, filter:'songs', query:'Northern Lights',
    help:{ api:{search: async (term:string) => { calls.push(term); return {model:'gpt-6-luna',queries:[track.title]}; }} },
    feed:{subscribe:()=>()=>{},getSnapshot:()=>({records,loading:false,incomplete:false}),refresh(){}},
  };
  const rows = () => find(f.render(props), (_, n) => n.type === 'FlatList').props.data;
  const wait = (ms:number) => new Promise(resolve => setTimeout(resolve,ms));
  try {
    f.render(props); await wait(210);
    assert.equal(rows()[0], track);
    props.query = 'Northern Ligths';
    f.render(props); await wait(210);
    assert.equal(rows().length, 0);
    assert.deepEqual(calls, []);
    await wait(670);
    assert.equal(rows()[0],track);
    assert.deepEqual(calls, ['Northern Ligths']);
    const result = find(f.render(props), p => !!p.result?.advice);
    assert.equal(result.props.included,'Northern Lights');
    result.props.result.dismiss();
    assert.equal(rows().length, 0);
    props.online=false;
    props.query='Northrn Lights';
    f.render(props); await wait(210);
    assert.equal(rows().length,0);
    assert.deepEqual(calls,['Northern Ligths']);
  } finally { f.unmount(); }
});

test('manual comparison ignores double presses, cancels on close, and only sends the current review revision', async () => {
  const f = fixture('./CadenceIntelligence.tsx', 'RecordingComparison');
  const calls: AbortSignal[] = [];
  const props = { kind: 'review', id: 'item', revision: 3, api: { review: async (id: string, revision: number, signal: AbortSignal) => {
    assert.equal(id, 'item'); assert.equal(revision, 3); calls.push(signal);
    return { model: 'local', summary: 'Matched', fields: [], signals: [], cautions: [], duplicates: [] };
  } } };
  const button = find(f.render(props), p => p.label === 'Compare recordings');
  assert.equal(calls.length, 0);
  button.props.onPress(); button.props.onPress();
  assert.equal(calls.length, 1);
  f.unmount();
  assert.ok(calls[0]!.aborted);
  await tick();
});

test('duplicate library loads further local matches only on demand and keeps previous groups', async () => {
  const f = fixture('./CadenceIntelligence.tsx', 'DuplicateLibrary');
  const offsets: number[] = [];
  const props = { api: { duplicates: async (after: number) => {
    offsets.push(after);
    return { groups: [{ reason: 'Same title', tracks: [] }], nextAfter: after ? null : 40 };
  } } };
  f.render(props); await tick();
  const screen = f.render(props);
  assert.equal(screen.props.data.length, 1);
  assert.deepEqual(offsets, [0]);
  find(screen, p => p.label === 'Load more matches').props.onPress();
  await tick();
  assert.equal(f.render(props).props.data.length, 2);
  assert.deepEqual(offsets, [0, 40]);
  f.unmount();
});

test('a parked Search keeps its draft without running discovery or fetching additional catalog pages', () => {
  const f = fixture('./LibraryBrowser.tsx', 'LibraryBrowser');
  let more = 0;
  const props = { searchMode: true, initialSearchSection: 'library', active: true,
    snapshot: { scope: { kind: 'tracks', query: '' }, items: [], total: 0, revision: 1, nextCursor: 'page2' },
    title: 'Music', onLoadMore: () => { more++; }, musicRequests: actions() };
  let screen = f.render(props);
  find(screen, p => p.accessibilityLabel === 'Search songs by title, artist or album').props.onChangeText('draft');
  screen = f.render({...props, active: false});
  find(screen, (_p, n) => n.type === 'FlatList').props.onEndReached();
  assert.equal(more, 0);
  screen = f.render(props);
  assert.equal(find(screen, p => p.accessibilityLabel === 'Search songs by title, artist or album').props.value, 'draft');
  find(screen, p => p.accessibilityLabel === 'Find music').props.onPress();
  screen = f.render({...props, active: false});
  assert.ok(!walk(screen).some(n => n.type === 'MusicRequestsPanel'));
  assert.ok(find(f.render(props), (_p, n) => n.type === 'MusicRequestsPanel'));
  f.render({...props, active: false, tabVisible: false});
  assert.equal(find(f.render(props), p => p.accessibilityLabel === 'My library').props.accessibilityState.selected, true);
  f.unmount();
});

test('Search preserves existing music playback and reveals request discovery only through explicit navigation', () => {
  const f = fixture('./LibraryBrowser.tsx', 'LibraryBrowser'); const played: string[] = [], browsed: unknown[] = [];
  const props = { searchMode: true, snapshot: { scope: { kind: 'tracks', query: 'Real' }, items: [{ id: id(8), kind: 'track', title: 'Real track', artist: 'Real artist', available: true }], total: 1, revision: 1, loading: false, loadingMore: false },
    title: 'Music', canGoBack: false, onBrowse: (scope: unknown) => browsed.push(scope), onBack() {}, playing: true, currentId: id(8), onPlay: (id: string) => played.push(id), onRefresh() {}, onLoadMore() {}, musicRequests: actions() };
  let screen = f.render(props); const list = find(screen, (_p, node) => node.type === 'FlatList');
  const row = list.props.renderItem({ item: props.snapshot.items[0] }); row.props.onOpen(props.snapshot.items[0]); assert.deepEqual(played, [id(8)]);
  find(screen, p => p.accessibilityLabel === 'Find music').props.onPress(); screen = f.render(props);
  const panel = find(screen, (_p, node) => node.type === 'MusicRequestsPanel'); assert.equal(panel.props.mode, 'discover'); assert.equal(panel.props.query, 'Real');
  assert.equal(browsed.length, 0); assert.equal(played.length, 1, 'discovery never replaces the current queue');
  find(screen, p => p.accessibilityLabel === 'Requests').props.onPress(); screen = f.render(props); assert.equal(find(screen, (_p, node) => node.type === 'MusicRequestsPanel').props.mode, 'requests');
  find(screen, p => p.accessibilityLabel === 'My library').props.onPress(); assert.equal(find(f.render(props), (_p, node) => node.type === 'FlatList').props.data[0].id, id(8));
  find(f.render(props), p => p.accessibilityLabel === 'Requests').props.onPress(); f.render({ ...props, searchMode: false });
  assert.equal(find(f.render(props), (_p, node) => node.type === 'FlatList').props.data[0].id, id(8), 'returning to normal Search starts in the library');
});
test('entering Search and Requests paints the destination on the first render', () => {
  const f = fixture('./LibraryBrowser.tsx', 'LibraryBrowser');
  const browse = { snapshot: { scope: { kind: 'tracks', query: 'previous search' }, items: [], total: 0 },
    title: 'Your music', musicRequests: actions(), playing: false, canGoBack: false };
  const search = { ...browse, searchMode: true, initialSearchSection: 'discover' };
  for (let visit = 0; visit < 2; visit++) {
    f.render(browse);
    const first = f.render(search);
    assert.equal(walk(first).some(node => node.type === 'FlatList'), false);
    assert.equal(find(first, (_p, node) => node.type === 'MusicRequestsPanel').props.mode, 'discover');
    assert.equal(find(first, (_p, node) => node.type === 'TextInput').props.value, '');
    find(first, p => p.accessibilityLabel === 'My library').props.onPress();
    assert.equal(find(f.render(search), (_p, node) => node.type === 'TextInput').props.value, 'previous search');
    const requests = f.render({ ...search, initialSearchSection: 'requests' });
    assert.equal(find(requests, (_p, node) => node.type === 'MusicRequestsPanel').props.mode, 'requests');
  }
  f.unmount();
});
test('unsupported request capability makes no API calls and exposes a server check', () => {
  let checks = 0, calls = 0; const f = fixture('./MusicRequestsPanel.tsx', 'MusicRequestsPanel');
  const screen = f.render({ actions: actions({ enabled: false, options: async () => { calls++; throw Error(); }, checkServer: () => { checks++; } }), mode: 'discover', query: 'Artist', onRequests() {} });
  assert.equal(calls, 0); find(screen, p => p.label === 'Check server again').props.onPress(); assert.equal(checks, 1);
});
test('actual request pane never plays indexing music, polls only foreground, and only offers explicit indexed playback', async () => {
  const f = fixture('./MusicRequestsPanel.tsx', 'MusicRequestsPanel'); let current = queued, played = 0;
  const api = actions({ list: async () => ({ items: [current] }), get: async () => current, onPlayReady: async request => { assert.equal(request.playable!.tracks[0]!.assetId, id(9)); played++; } });
  const props = { actions: api, mode: 'requests', query: '', onRequests() {} };
  f.render(props); await tick(); let screen = f.render(props);
  const list = find(screen, (_p,n) => n.type === 'FlatList');
  list.props.renderItem({item:list.props.data[0]}).props.onPress();
  let row = f.render(props);
  assert.equal(find(row, (_props, node) => node.type === 'CandidatePreview').props.candidate.title, queued.title);
  assert.equal(walk(row).some(node => node.props?.label === 'Play track'), false); assert.equal(f.timers.size, 1); assert.equal(played, 0);
  f.foreground(false); f.render(props); assert.equal(f.timers.size, 0);
  current = { ...queued, status: 'available', updatedUtc: '2026-11-20T16:01:00Z', playable: { tracks: [{ trackId: id(8), assetId: id(9) }] } };
  find(row, p => p.label === 'Refresh request status').props.onPress(); await tick(); row = f.render(props);
  assert.equal(played, 0); find(row, p => p.label === 'Play track').props.onPress(); await tick(); assert.equal(played, 1); f.unmount(); assert.equal(f.timers.size, 0);
});
test('artist details pass exact local identity and distinct album corroboration into the independent profile', () => {
  const f = fixture('./LibraryBrowser.tsx', 'LibraryBrowser');
  const screen = f.render({ snapshot: { scope: { kind: 'artistTracks', id: id(4) }, items: [0, 1, 2].map(i => ({ kind: 'track', id: id(i + 10), title: 'Track', album: i < 2 ? 'Known release' : 'Another release', available: true })), total: 3, revision: 1, loading: false, loadingMore: false },
    title: 'Known artist', canGoBack: true, onBrowse() {}, onBack() {}, playing: false, onPlay() {}, onRefresh() {}, onLoadMore() {} });
  const profile = find(screen, (_p, node) => node.type === 'ArtistProfile'); assert.equal(profile.props.artistId, id(4)); assert.equal(profile.props.name, 'Known artist');
  assert.deepEqual(Array.from(profile.props.knownAlbums), ['Known release', 'Another release']);
  assert.equal(profile.props.library.counts, '3 tracks');
  assert.equal(profile.props.library.tab, 'Tracks');
});

test('artist tabs and grid reflow retain the mounted header and page the selected collection', () => {
  const view = fixture('./LibraryBrowser.tsx', 'LibraryBrowser');
  const albums = [1, 2, 3].map(i => ({ id: id(i), kind: 'album', title: 'Release ' + i, trackCount: 2, available: true }));
  const opened: { kind: string; id: string }[] = [];
  let more = 0, tab: string | undefined;
  const props = { snapshot: { scope: { kind: 'artistTracks', id: id(9) }, items: [{
    kind: 'track', title: 'Song', album:'Release 1', id: id(6), available: true,
  }], total: 12, nextCursor:'tracks-page' }, title: 'Owner', canGoBack: true,
    artistShelf: { albums, total: 25, nextCursor:'album-page', more: () => more++ }, onRefresh() {},
    onArtistTab: (next: string) => { tab = next; },
    onBrowse: (scope: { kind: string; id: string }) => { opened.push(scope); }, onLoadMore: () => assert.fail('wrong pager') };
  const profile = () => find(view.render(props), (_p,n) => n.type === 'ArtistProfile').props;
  const currentList = () => find(view.render(props), (_p, n) => n.type === 'FlatList') as Node & {key: string};
  const initialList = currentList();
  profile().library.selectTab('Albums');
  assert.equal(tab, 'Albums'); assert.equal(opened.length, 0);
  assert.equal(profile().library.tab, 'Albums'); assert.equal(profile().library.counts, '12 tracks · 25 albums');
  const list = currentList().props;
  assert.equal(currentList().key, initialList.key);
  assert.equal(list.numColumns, 1);
  assert.deepEqual(Array.from(list.data, (row: any) => Array.from(row)), [albums.slice(0, 2), albums.slice(2)]);
  assert.equal(list.refreshing, false);
  assert.ok(profile().library.onPlay); assert.deepEqual(Array.from(profile().knownAlbums), ['Release 1']);
  list.onEndReached(); assert.equal(more,1);
  list.onViewableItemsChanged({viewableItems: [{item: list.data[0]}]});
  const tileRow = (i: number) => currentList().props.renderItem({item: list.data[i], index: i});
  const button = find(tileRow(0), p => p.title === 'Release 2');
  assert.equal(button.type, 'ArtistAlbumTile');
  assert.equal(button.props.children.props.visibleAlbum, true);
  assert.equal(find(tileRow(1), p => p.title === 'Release 3').props.children.props.visibleAlbum, false);
  button.props.onPress(); assert.deepEqual(opened.map(scope => ({ ...scope })), [{kind:'albumTracks',id:albums[1]!.id}]);
  view.render(props).props.onLayout({nativeEvent: {layout: {width: 720}}});
  assert.equal(currentList().key, initialList.key);
  assert.deepEqual(Array.from(currentList().props.data[0]), albums);
  profile().library.selectTab('About');
  assert.equal(currentList().key, initialList.key);
  assert.equal(currentList().props.data.length, 0);
  assert.equal(currentList().props.ListEmptyComponent, undefined);
  profile().library.selectTab('Tracks');
  assert.equal(currentList().key, initialList.key);
  assert.equal(currentList().props.data[0], props.snapshot.items[0]);
  view.unmount();
});
test('returning to a library scope restores its own list offset and changing accounts clears it', () => {
  const view = fixture('./LibraryBrowser.tsx', 'LibraryBrowser');
  function list(kind: string, scopeKey = 'account-a') {
    const scope = kind === 'artistTracks' ? {kind, id: id(4)} : {kind};
    const screen = view.render({snapshot: {scope, items: [], total: 0}, musicRequests: {...actions(), scopeKey}, title: 'Music'});
    return find(screen, (_props, node) => node.type === 'FlatList').props;
  }
  list('albums').onScroll({nativeEvent: {contentOffset: {y: 720}}});
  assert.equal(list('artistTracks').contentOffset.y, 0);
  assert.equal(list('albums').contentOffset.y, 720);
  assert.equal(list('albums', 'account-b').contentOffset.y, 0);
});

test('only viewable album tiles watch for newly generated covers as the same grid scrolls', () => {
  const view = fixture('./LibraryBrowser.tsx', 'LibraryBrowser');
  const albums = [1, 2].map(i => ({ id: id(i), kind: 'album', title: 'Release ' + i, available: true, trackCount: 1 }));
  const props = { active: true, tabVisible: true, searchMode: true, snapshot: { scope: { kind: 'albums' }, items: albums, total: 2 }, title: 'Your music' };
  const list = () => find(view.render(props), (_p, node) => node.type === 'FlatList');
  const watches = (index: number) => find(list().props.renderItem({ item: albums[index] }), (_p, node) => node.type === 'Artwork').props.visibleAlbum;
  list().props.onViewableItemsChanged({ viewableItems: [{ item: albums[0] }] });
  assert.equal(watches(0), true); assert.equal(watches(1), false);
  list().props.onViewableItemsChanged({ viewableItems: [{ item: albums[1] }] });
  assert.equal(watches(0), false); assert.equal(watches(1), true);
  props.active = false;
  assert.equal(watches(1), false, 'a parked grid releases artwork watchers');
  props.tabVisible = false;
  const warmed = find(list().props.renderItem({ item: albums[1] }), (_p, node) => node.type === 'Artwork');
  assert.equal(warmed.props.cacheOnly, true);
  assert.equal(warmed.props.visibleAlbum, false);
  props.tabVisible = true;
  props.active = true;
  assert.equal(watches(1), true, 'the visible grid resumes its artwork');
  view.unmount();
});
test('large ready requests expose every bounded playback window with its exact start index', async () => {
  const f = fixture('./MusicRequestsPanel.tsx', 'MusicRequestsPanel'), starts: number[] = [];
  const large: wire.MusicRequest = { ...queued, kind: 'album', status: 'available', playable: { tracks: Array.from({ length: 205 }, (_, i) => ({ trackId: id(1000 + i), assetId: id(2000 + i) })) } };
  const props = { actions: actions({ list: async () => ({ items: [large] }), onPlayReady: async (_request, start) => { starts.push(start!); } }), mode: 'requests', query: '', onRequests() {} };
  f.render(props); await tick(); const screen = f.render(props);
  screen.props.onLayout({nativeEvent:{layout:{width:675}}});
  const row = f.render(props);
  assert.ok(find(row, (_p,n) => n.type === 'FlatList'), 'expanded queue keeps the list beside playback details');
  assert.deepEqual(walk(row).flatMap(node => node.props?.label?.startsWith('Play tracks') ? [node.props.label] : []), ['Play tracks 1–100', 'Play tracks 101–200', 'Play tracks 201–205']);
  find(row, p => p.label === 'Play tracks 201–205').props.onPress(); await tick(); assert.deepEqual(starts, [200]); f.unmount();
});

test('expanding a release reveals metadata and previews without requesting or interrupting playback', async () => {
  const f = fixture('./MusicRequestsPanel.tsx', 'MusicRequestsPanel');
  const candidate: wire.MusicCandidate = { candidateId: id(40), provider: 'lidarr', kind: 'album', year: 2001,
    title: 'Two Takes', artist: 'The Players', trackCount: 2, genres: ['Jazz'], artistDescription: 'A trio.' };
  let creates = 0;
  const api = actions({ options: async () => ({ allowed: true, providers: [{ id: 'lidarr', label: 'Lidarr', kinds: ['album'] }], pollAfterSeconds: 15 }),
    search: async () => ({ expiresUtc: queued.createdUtc, items: [candidate] }), create: async () => { creates++; return queued; } });
  const props = { actions: api, mode: 'discover', query: 'Two Takes', onRequests() {} };
  f.render(props); await tick(); f.render(props); await tick(); let screen = f.render(props);
  let row = screen.props.renderItem({ item: candidate });
  assert.equal(find(row, (_p,n) => n.type === 'CandidatePreview').props.candidate.title,'Two Takes');
  find(row, p => p.accessibilityLabel?.includes('Two Takes by The Players. Album · 2001 · 2 songs')).props.onPress();
  screen = f.render(props); row = screen.props.renderItem({ item: candidate });
  assert.equal(find(row, (_p, n) => n.type === 'CandidatePreview').props.candidate.candidateId, id(40));
  assert.equal(creates, 0);
  find(row, p => p.label === 'Request album').props.onPress(); await tick(); assert.equal(creates, 1);
  f.unmount();
});

test('the request pane distinguishes waiting, disabled monitoring and an active download', () => {
  assert.equal(wire.requestProgress({ ...queued, status: 'searching', errorCode: 'awaiting_release' }).title, 'No source yet');
  assert.equal(wire.requestProgress({ ...queued, status: 'searching', errorCode: 'provider_album_unmonitored' }).title, 'Release is unmonitored');
  assert.equal(wire.requestProgress({ ...queued, status: 'downloading' }).title, 'Downloading');
  assert.equal(wire.requestProgress({ ...queued, status: 'needs_review', errorCode: 'provider_metadata_pending' }).title, 'Release details need review');
  for (const [errorCode, title] of [
    ['provider_import_no_eligible_files', 'No files to import'], ['provider_import_blocked', 'Import blocked'],
    ['provider_import_warning', 'Import needs attention'], ['provider_import_pending', 'Import pending'],
    ['provider_metadata_pending', 'Updating release details'], ['provider_release_selection', 'Edition needs review'],
  ]) assert.equal(wire.requestProgress({ ...queued, status: 'importing', errorCode }).title, title);
});

test('scrolling the provider results appends a page once and stops at the final result', async () => {
  let now = 1000;
  class ClockedModel extends MusicRequestsModel {
    constructor(api: wire.MusicRequestActions, makeId: () => string) { super(api, makeId, () => now); }
  }
  const f = fixture('./MusicRequestsPanel.tsx', 'MusicRequestsPanel', { '../music-requests/model': { MusicRequestsModel: ClockedModel } });
  const offsets: number[] = [];
  const props = { actions: actions({ search: async (provider, kind, query, offset = 0) => {
    offsets.push(offset);
    return { items: [{ candidateId: id(offset + 1), provider, kind, title: query, artist: 'Artist' }],
      expiresUtc: queued.createdUtc, nextOffset: offset === 0 ? 20 : undefined };
  } }), mode: 'discover', query: 'Albums', onRequests() {} };
  f.render(props); await tick(); f.render(props); await tick(); let screen = f.render(props);
  now += 3000;
  screen.props.onEndReached(); screen.props.onEndReached();
  await tick(); screen = f.render(props);
  assert.deepEqual(offsets, [0, 20]);
  assert.deepEqual(Array.from(screen.props.data, (row: wire.MusicCandidate) => row.candidateId), [id(1), id(21)]);
  screen.props.onEndReached(); await tick();
  assert.deepEqual(offsets, [0, 20]);
  f.unmount();
});

test('song lookup scrolls past sparse MusicBrainz pages, holds results on errors and deduplicates retries', async () => {
  const calls: number[] = [];
  const a = { groupId: id(10), song: 'Song', artist: 'Artist', album: 'First' };
  let fail = true;
  const f = fixture('./SongLookup.tsx', 'SongLookup', {
    '../metadata/native': { songReleases: async (_query: string, offset: number) => {
      calls.push(offset);
      if (offset === 0) return { items: [a], nextOffset: 10 };
      if (fail) throw Error('offline');
      return { items: [a, { ...a, groupId: id(12), album: 'Second' }] };
    } }, '../metadata/provider': { songReleaseKey: (row: typeof a) => row.groupId },
  });
  const props = { query: 'Song', onSelect() {}, onClose() {} };
  f.render(props); await tick(); let screen = f.render(props);
  screen.props.onEndReached(); screen.props.onEndReached(); await tick();
  screen = f.render(props); screen.props.onEndReached(); assert.equal(screen.props.data.length, 1);
  fail = false; find(screen, p => p.actionLabel === 'Retry song results').props.action(); await tick();
  screen = f.render(props); screen.props.onEndReached();
  assert.deepEqual(calls, [0, 10, 10]); assert.equal(screen.props.data.length, 2); f.unmount();
});
test('a Quarry album opens its scoped review from request details', async () => {
  const current: wire.MusicRequest = {...queued, provider:'quarry', kind:'album', status:'needs_review', errorCode:'quarry_import_requires_review'};
  const f = fixture('./MusicRequestsPanel.tsx', 'MusicRequestsPanel');
  const props = {actions:actions({list:async () => ({items:[current]})}), mode:'requests', query:'', onRequests() {}};
  f.render(props); await tick();
  const list = find(f.render(props), (_p, node) => node.type === 'FlatList');
  list.props.renderItem({item:current}).props.onPress();
  const screen = f.render(props);
  const detail = find(screen, (_p, node) => node.type === 'AlbumImportReview');
  assert.equal(detail.props.request.id, current.id);
  detail.props.onUpdate({...current, status:'searching', errorCode:undefined, updatedUtc:'2026-11-21T09:00:00Z'});
  assert.equal(walk(f.render(props)).some(el => el.type === 'AlbumImportReview'), false);
  f.unmount();
});

test('missing album tracklist permits only an advertised explicit decision and recovers from a stale revision', async () => {
  const f = fixture('./AlbumImportReview.tsx','AlbumImportReview');
  const request: wire.MusicRequest = {...queued, provider:'quarry', kind:'album', status:'needs_review', errorCode:'quarry_import_requires_review'};
  let revision = 'first', reads = 0, statusReads = 0;
  const decisions: unknown[][] = [], updates: string[] = [];
  const api = actions({
    get:async () => {statusReads++; return request;},
    albumReview: {
      get: async () => {reads++; return {id:request.id, revision, reason:'missing_tracklist', actions:['provide-tracklist','retry','dismiss'], expectedTracks:[], observedTracks:[]};},
      decide: async (...args) => {decisions.push(args); if (args[1] === 'first') throw new SessionError('review_conflict'); return {...request, status:'searching'};},
    },
  });
  const props = { request, actions:api, onUpdate(r:wire.MusicRequest) {updates.push(r.status);} };
  const render = () => f.render(props), button = (label:string) => find(render(), p => p.label === label).props;
  render(); await tick();
  assert.equal(reads, 1); assert.equal(decisions.length, 0);
  assert.equal(walk(render()).some(el => el.props.label === 'Use the downloaded edition'), false);
  button('Enter titles manually').onPress();
  assert.equal(button('Use tracklist').disabled, true);
  const enter = (value:string) => find(render(), p => p.multiline).props.onChangeText(value);
  enter('x'.repeat(301)); assert.equal(button('Use tracklist').disabled, true);
  enter(' First \n\n Echo\r\nEcho '); assert.equal(button('Use tracklist').disabled, false);
  const submit = button('Use tracklist').onPress;
  submit(); submit(); await tick();
  assert.equal(statusReads, 1); assert.deepEqual(updates, ['needs_review']); assert.deepEqual(structuredClone(decisions), [[request.id, 'first', 'provide-tracklist', ['First','Echo','Echo']]]);
  assert.equal(walk(render()).some(el => el.props.label === 'Use tracklist'), false);
  revision = 'second'; button('Reload album review').onPress(); await tick();
  button('Use tracklist').onPress(); await tick();
  assert.equal(decisions.length, 2); assert.equal(decisions[1]![1], 'second'); assert.deepEqual(updates, ['needs_review','searching']);
  f.unmount();
});
test('the selected album and parsed track order are confirmed explicitly against the held request revision', async () => {
  const f = fixture('./AlbumImportReview.tsx','AlbumImportReview');
  const request: wire.MusicRequest = {...queued, provider:'quarry', kind:'album', status:'needs_review', errorCode:'quarry_import_requires_review'};
  const decisions: unknown[][] = [];
  const props = {request, onUpdate() {}, actions: actions({albumReview: {
    get: async () => ({id:request.id, revision:'held', reason:'missing_tracklist', expectedTracks:[], observedTracks:[], actions:['provide-tracklist']}),
    decide: async (...args) => {decisions.push(args); return {...request, status:'searching'};},
  }})};
  f.render(props); await tick();
  const picker = find(f.render(props), (_p, node) => node.type?.name === 'AlbumReleasePicker');
  assert.equal(picker.props.album, request.title);
  assert.equal(picker.props.artist, request.artist);
  assert.equal(decisions.length, 0);
  picker.props.onConfirm(['First','Echo','Echo']); await tick();
  assert.deepEqual(decisions, [[request.id, 'held', 'provide-tracklist', ['First','Echo','Echo']]]);
  f.unmount();
});

test('the edition picker previews one match automatically, permits switching editions, and ignores a superseded lookup', async () => {
  const editions = [11,12].map(id => ({id, title:'Album', artist:'Artist', date:'2020-01-01', trackCount:2}));
  let release: (tracks: string[]) => void = () => {}, didRead = 0;
  const confirmed: string[][] = [];
  const f = fixture('./AlbumImportReview.tsx','AlbumReleasePicker',{'../discovery/album-editions':{
    findAlbumEditions: async () => editions,
    editionTracks: async (_fetch:unknown, e: typeof editions[number]) => {
      didRead++; return e.id === 11 ? new Promise<string[]>(done => { release = done; }) : ['Edition two', 'B'];
    },
  }});
  const props = {artist:'Artist', album:'Album', disabled:false, onConfirm:(tracks:string[]) => confirmed.push(tracks)};
  const render = () => f.render(props);
  render(); await tick();
  assert.equal(didRead, 0); assert.equal(confirmed.length, 0);
  const preview = (id:number) => find(render(), p => p.accessibilityLabel?.endsWith('edition ' + id)).props.onPress();
  preview(11); preview(12); await tick();
  release(['Stale list', 'C']); await tick();
  const confirm = () => find(render(), p => p.label === 'Confirm and use this track list').props.onPress();
  assert.equal(confirmed.length, 0); confirm();
  assert.deepEqual(confirmed, [['Edition two', 'B']]); f.unmount();
  const single = fixture('./AlbumImportReview.tsx','AlbumReleasePicker',{'../discovery/album-editions':{
    findAlbumEditions: async () => [editions[1]], editionTracks: async () => ['One','Two'],
  }});
  single.render(props); await tick();
  assert.ok(find(single.render(props), p => p.label === 'Confirm and use this track list'));
  assert.equal(confirmed.length, 1); single.unmount();
});
test('empty and unavailable album directories keep review decisions behind a complete preview', async () => {
  for (const findAlbumEditions of [async () => [], async () => { throw Error('offline'); }]) {
    const f = fixture('./AlbumImportReview.tsx','AlbumReleasePicker',{'../discovery/album-editions':{findAlbumEditions}});
    const props = {album:'Lost',artist:'Artist',disabled:false,onConfirm: () => assert.fail('Unexpected confirmation')};
    f.render(props); await tick();
    const screen = f.render(props);
    assert.ok(find(screen, p => /enter.*manually/i.test(p.message ?? '')));
    assert.equal(walk(screen).some(n => n.props?.label === 'Confirm and use this track list'), false);
    f.unmount();
  }
});

test('search rows preserve the exact primary action and open source alternatives only from the overflow button', () => {
  const f=fixture('./SearchResultRow.tsx','SearchResultRow');
  const calls:string[]=[];
  const props={title:'North Shore (live)',subtitle:'YouTube · Field Sessions',artwork:null,label:'Preview North Shore (live) on YouTube',
    onOpen:()=>calls.push('exact-video'),onMore:()=>calls.push('menu')};
  const tree=f.render(props);
  find(tree,p=>p.accessibilityLabel==='Actions for North Shore (live)').props.onPress();
  assert.deepEqual(calls,['menu']);
  find(tree,p=>p.accessibilityLabel==='Preview North Shore (live) on YouTube').props.onPress();
  assert.deepEqual(calls,['menu','exact-video']);
});

test('Discography uses native pull or the artist header’s accessibility action, sharing one in-flight refresh', async () => {
  const f = fixture('./LibraryBrowser.tsx','LibraryBrowser');
  let done!: () => void, count = 0;
  const work = new Promise<void>(resolve => {done=resolve;});
  const props = {title:'Artist', canGoBack:true, artistBackInHeader:true, onBrowse(){}, onBack(){}, onLoadMore(){}, onPlay(){}, playing:false,
    snapshot:{scope:{kind:'artistTracks',id:id(1)},revision:1,items:[{kind:'track',title:'Song',available:true,id:id(2)}],total:1},
    artistShelf:{albums:[{kind:'album',title:'Release',trackCount:1,available:true,id:id(3)}],total:1}, onRefresh:()=>{count++;return work;}};
  const list = () => find(f.render(props), (_p,node) => node.type === 'FlatList').props!;
  assert.equal(walk(list().ListFooterComponent).some(row => row.props?.label === 'Refresh library'),false);
  const pull = list().onRefresh();
  await list().ListHeaderComponent.props.library.onRefresh();
  assert.equal(count,1); assert.equal(list().refreshing,true);
  assert.equal(list().data[0].title,'Song');
  done(); await pull; assert.equal(list().refreshing,false);
});

test('Saved playlists keep their loaded rows and storage identity while a pull fails', async () => {
  const f = fixture('./SavedMusic.tsx','SavedMusic',{
    '../session/collections':{},'../playback/music-continuation':{},'./SheetConfirmation':{SheetConfirmation:'Confirmation'},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
  });
  let reject!: (error:Error) => void, requests = 0;
  const props = {embedded:true,onBack(){},api:{capabilities:['music-collections'],playlists:async() => {
    if (++requests === 1) return {items:[{id:id(1),name:'My records'}]};
    return new Promise((_resolve,fail) => {reject=fail;});
  }}};
  const list = () => find(f.render(props),(_p,n)=>n.type==='FlatList').props!;
  assert.equal(list().ListEmptyComponent.type,'MediaRowsSkeleton');
  await tick(); const first = list().data;
  assert.equal(first[0].list.name,'My records');
  list().onRefresh(); assert.equal(list().data,first);
  reject(Error('Disconnected')); await tick();
  assert.equal(list().data,first); assert.equal(list().refreshing,false);
});
