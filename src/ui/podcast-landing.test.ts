import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { PodcastLandingData } from './podcast-landing-data';
import { defaultPodcast, starterPodcasts } from '../podcasts/starter-directory';
import { spokenTime } from './spoken-presentation';
const feedId = '00000000-0000-4000-8000-000000000001';
type Node = { type?: unknown; props?: Record<string, any> };
function walk(node: any): Node[] { return !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(walk) : [node, ...walk(node.props?.children)]; }
function find(tree: Node, predicate: (props: Record<string, any>, node: Node) => boolean): Node { const found = walk(tree).find(node => predicate(node.props || {}, node)); assert.ok(found); return found; }
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function fixture(capabilities: string[] = []) {
  const slots: any[] = []; let cursor = 0, refreshes = 0; const opened: any[] = [], requests: string[] = [];
  let directory = capabilities.includes('podcast-rss') || capabilities.includes('spoken-collections') ? 'unvisited' : 'open';
  const data = new PodcastLandingData(async path => { requests.push(path); return { items: [] }; });
  data.refreshFeeds = async () => { refreshes++; };
  const hooks = {
    useState(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (v: any) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useRef(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useSyncExternalStore(_sub: any, read: any) { return read(); },
  };
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const imports: Record<string, unknown> = { react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './GlassSheet': { GlassSheet: 'GlassSheet', SheetScrollView: 'ScrollView' }, './Motion': { MotionPressable: 'MotionPressable' },
    './LoadingSkeleton': { SkeletonBlock: 'SkeletonBlock', SkeletonGroup: 'SkeletonGroup' },
    'react-native': { Platform: { OS: 'android' }, ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'Pressable', 'ScrollView', 'TextInput', 'View'].map(n => [n, n])), StyleSheet: { create: (v: any) => v, hairlineWidth: 1 } },
    './components': Object.fromEntries(['ActionButton', 'IconButton', 'Label', 'Notice', 'Title'].map(n => [n, n])),
    '../podcasts/starter-directory': { defaultPodcast, starterPodcasts }, '../podcasts/covers': { starterCovers: {} }, './DirectoryCover': { DirectoryCover: 'DirectoryCover' },
    './Icons': { Icon: 'Icon' }, './theme': { useCadenceTheme: () => ({ colors: {}, reducedMotion: true }) },
    './FeedSubscription': { FeedSubscription: 'FeedSubscription' }, './SpokenArtwork': { SpokenArtwork: 'SpokenArtwork' },
    './PodcastDirectory': { PodcastDirectory: 'PodcastDirectory' }, './podcast-landing-data': { PodcastLandingData }, './spoken-presentation': { spokenTime },
  };
  const module = { exports: {} as { PodcastLanding: (props: any) => Node } };
  const code = ts.transpileModule(readFileSync(new URL('./PodcastLanding.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(code, { module, exports: module.exports, require: (name: string) => {
    if (name.endsWith('/DockScroll')) return { ...(imports['react-native'] as object), useDockClearance: () => 0 }; assert.ok(name in imports, name); return imports[name]; } });
  return { data, render: () => { cursor = 0; return module.exports.PodcastLanding({ data, directory, capabilities,
    onDirectoryChange: (open: boolean) => { if (open) directory = 'open'; else if (directory === 'open') directory = 'closed'; },
    onOpen: (entry: any) => opened.push(entry), onEpisode: () => undefined, onImport: () => undefined, onCheckServer: async () => undefined }); }, setCapabilities: (value: string[]) => { capabilities = value; }, refreshes: () => refreshes, opened, requests };
}
test('a music-only server opens discovery by default and selecting a starter does not subscribe', async () => {
  const f = fixture();
  const directory = find(f.render(), (_p, node) => node.type === 'PodcastDirectory');
  directory.props!.onSelect({ title: 'A verified starter', publisher: 'Publisher', feedUrl: 'https://publisher.example/feed?format=rss' });
  const screen = f.render(); assert.equal(walk(screen).some(node => node.type === 'FeedSubscription'), false);
  assert.ok(find(screen, p => typeof p.message === 'string' && p.message.includes('Update Cadence Server')));
  await tick(); assert.deepEqual(f.requests, []); assert.equal(f.refreshes(), 0);
});
test('custom RSS address survives a capability upgrade without automatic subscription', () => {
  const f = fixture(); find(f.render(), (_p, node) => node.type === 'PodcastDirectory').props!.onCustomUrl();
  find(f.render(), p => p.accessibilityLabel === 'Podcast RSS feed address').props!.onChangeText('https://publisher.example/custom?one=two');
  f.setCapabilities(['podcast-rss', 'feed-subscriptions']);
  const form = find(f.render(), (_p, node) => node.type === 'FeedSubscription');
  assert.equal(form.props!.initialUrl, 'https://publisher.example/custom?one=two'); assert.equal(f.refreshes(), 0);
});
test('successful subscription refreshes metadata and opens only the canonical returned show ID', async () => {
  const f = fixture(['podcast-rss', 'feed-subscriptions']);
  find(f.render(), p => p.accessibilityLabel === 'Discover shows').props!.onPress();
  find(f.render(), (_p, node) => node.type === 'PodcastDirectory').props!.onSelect({ title: 'Selected show', publisher: 'Publisher', feedUrl: 'https://publisher.example/show' });
  const form = find(f.render(), (_p, node) => node.type === 'FeedSubscription');
  assert.equal(form.props!.initialTitle, 'Selected show'); assert.equal(f.opened.length, 0);
  form.props!.onSubscribed(feedId); form.props!.onChange(); await tick();
  assert.equal(f.refreshes(), 1);
  find(f.render(), p => p.actionLabel === 'Open show' && p.action).props!.action();
  assert.equal(f.opened[0].id, feedId); assert.equal(f.opened[0].kind, 'feed'); assert.equal(f.opened[0].title, 'Selected show');
});
test('the library mounts discovery only when opened and retains its scroll view while closed', () => {
  const f = fixture(['podcast-rss']);
  const first = f.render();
  assert.equal(walk(first).some(node => node.type === 'PodcastDirectory'), false);
  find(first, p => p.accessibilityLabel === 'Discover shows').props!.onPress();
  find(f.render(), p => p.label === 'Back to my podcasts').props!.onPress();
  const screen = f.render();
  const hidden = find(screen, p => p.accessibilityElementsHidden && p.pointerEvents === 'none' && walk(p.children).some(node => node.type === 'PodcastDirectory'));
  assert.equal(hidden.props!.children.type, 'ScrollView');
  find(screen, p => p.accessibilityLabel === 'Discover shows').props!.onPress();
  assert.ok(find(f.render(), p => p.pointerEvents === 'auto' && walk(p.children).some(node => node.type === 'PodcastDirectory')));
});
test('the default publisher feed is offered for explicit confirmation in an empty library', () => {
  const f = fixture(['podcast-rss', 'feed-subscriptions']);
  f.data.getSnapshot().feeds.loaded = true;
  const initial = f.render();
  find(initial, p => p.accessibilityLabel === 'Explore ' + defaultPodcast.title).props!.onPress();
  const form = find(f.render(), (_p, n) => n.type === 'FeedSubscription');
  assert.equal(form.props!.initialUrl, defaultPodcast.feedUrl);
  assert.deepEqual(f.requests, []);
});

test('a subscribed listener sees their shelf and latest episodes before imported shows', () => {
  const f = fixture(['podcast-rss', 'spoken-collections']);
  const state = f.data.getSnapshot();
  state.feeds.loaded = true;
  state.feeds.items = [{ id: feedId, title: 'Subscribed example', kind: 'feed' }];
  const screen = f.render();
  const list = walk(screen);
  const shelf = list.findIndex(n => n.props?.title === 'Subscriptions');
  const latest = list.findIndex(n => n.props?.children === 'Latest episodes');
  const imports = list.findIndex(n => n.props?.title === 'Imported shows');
  assert.ok(shelf >= 0 && latest > shelf && imports > latest);
  assert.equal(list.some(n => n.props?.accessibilityLabel === 'Explore ' + defaultPodcast.title), false);
});

test('the first podcast library render reserves the show shelf and two episode rows before configuration', () => {
  const f = fixture(['podcast-rss', 'spoken-collections']);
  const tree = f.render();
  const shelf = find(tree, p => p.title === 'Subscriptions');
  const renderShelf = shelf.type as (props: any) => Node;
  assert.ok(find(renderShelf(shelf.props), (p, n) => n.type === 'SkeletonGroup' && p.label === 'Loading subscriptions'));
  const placeholders = find(tree, (p, n) => n.type === 'SkeletonGroup' && p.label === 'Loading latest episodes');
  assert.equal(placeholders.props!.children.length, 2);
  assert.equal(walk(tree).some(n => n.props?.accessibilityLabel === 'Explore ' + defaultPodcast.title), false);
  assert.equal(walk(tree).some(n => typeof n.props?.children === 'string' && n.props.children.startsWith('These shows do not have episodes')), false);

  const state = f.data.getSnapshot();
  const feed = { id: feedId, title: 'News', kind: 'feed' as const };
  state.feeds = { items: [feed], loaded: true, loading: false };
  state.recent = { items: [{ feed, episode: { ...feed, kind: 'episode', title: 'Today' } }], checked: 1, failed: [], loading: true };
  const refreshing = f.render();
  assert.ok(find(refreshing, p => p.accessibilityLabel === 'Open Today from News'));
  assert.equal(walk(refreshing).some(n => n.type === 'SkeletonGroup' || n.type === 'ActivityIndicator'), false);
});
