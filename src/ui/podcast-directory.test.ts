import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as directory from '../podcasts/starter-directory';
type Node = { type?: unknown; props?: Record<string, any> };
function walk(node: any): Node[] { return !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(walk) : [node, ...walk(node.props?.children)]; }
function find(tree: Node, predicate: (props: Record<string, any>) => boolean): Node { const found = walk(tree).find(node => predicate(node.props || {})); assert.ok(found); return found; }
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function fixture(search: (term: string, signal?: AbortSignal) => Promise<directory.PodcastChoice[]> = async () => []) {
  const slots: any[] = [], cleanup: (() => void)[] = []; let cursor = 0, custom = 0;
  const selected: directory.PodcastChoice[] = [], links: string[] = [];
  const hooks = {
    useState(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (v: any) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useRef(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useEffect(fn: () => () => void) { const i = cursor++; if (!(i in slots)) { slots[i] = true; cleanup.push(fn()); } },
  };
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const imports: Record<string, unknown> = { react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './Motion': { MotionPressable: 'MotionPressable' }, 'react-native': { Linking: { openURL: async (url: string) => { links.push(url); } }, StyleSheet: { create: (v: any) => v }, TextInput: 'TextInput', View: 'View', ScrollView: 'ScrollView', Pressable: 'Pressable' },
    '../podcasts/covers': { starterCovers: {} }, './DirectoryCover': { DirectoryCover: 'DirectoryCover' },
    '../discovery/native': { searchPublicPodcasts: search }, '../podcasts/starter-directory': directory,
    './components': Object.fromEntries(['ActionButton', 'Label', 'Notice', 'SectionHeading'].map(name => [name, name])),
    './Icons': { Icon: 'Icon' }, './theme': { useCadenceTheme: () => ({ colors: {} }) },
  };
  const module = { exports: {} as { PodcastDirectory: (props: any) => Node } };
  const code = ts.transpileModule(readFileSync(new URL('./PodcastDirectory.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(code, { module, exports: module.exports, AbortController, require: (name: string) => { assert.ok(name in imports, name); return imports[name]; } });
  return { render: (props = {}) => { cursor = 0; return module.exports.PodcastDirectory({ onSelect: (entry: directory.PodcastChoice) => selected.push(entry), onCustomUrl: () => { custom++; }, ...props }); }, unmount: () => cleanup.forEach(fn => fn()), selected, links, custom: () => custom };
}
const input = (tree: Node) => find(tree, p => p.accessibilityLabel === 'Find a podcast').props!;
const choices = (tree: Node) => walk(tree).filter(node => node.props?.accessibilityLabel?.startsWith('Subscribe to '));

test('actual directory paints a compact search and bounded choices without requests or automatic subscriptions', async () => {
  let calls = 0; const f = fixture(async () => { calls++; return []; });
  let screen = f.render({ embedded: true });
  assert.equal(choices(screen).length, 2); assert.equal(f.selected.length, 0); assert.equal(calls, 0);
  assert.ok(walk(screen).findIndex(node => node.type === 'TextInput') < walk(screen).indexOf(choices(screen)[0]!));
  assert.equal(walk(screen).some(node => node.props?.label === 'Search Apple Podcasts'), false, 'empty search has no redundant submit control');
  assert.equal(walk(screen).some(node => node.type === 'SectionHeading' || node.props?.label === 'Add RSS URL'), false);
  assert.equal(walk(screen).filter(node => node.type === 'ScrollView').every(node => node.props?.horizontal === true), true);
  find(screen, p => p.label === 'Show all 9 podcasts').props!.onPress(); screen = f.render(); assert.equal(choices(screen).length, 9);
  input(screen).onChangeText('NASA'); screen = f.render(); assert.equal(choices(screen).length, 2); assert.equal(calls, 0);
  choices(screen)[0]!.props!.onPress(); assert.equal(f.selected[0]?.feedUrl, directory.starterPodcasts.find(s => s.id === 'nasa-houston')!.feedUrl);
});
test('actual public search submits explicitly and ignores an older response after the query changes', async () => {
  const calls: { term: string; signal?: AbortSignal; resolve: (items: directory.PodcastChoice[]) => void }[] = [];
  const f = fixture((term, signal) => new Promise(resolve => calls.push({ term, signal, resolve })));
  input(f.render()).onChangeText('old show'); let screen = f.render(); assert.equal(calls.length, 0);
  find(screen, p => p.label === 'Search Apple Podcasts').props!.onPress(); assert.equal(calls.length, 1);
  input(f.render()).onChangeText('new show'); assert.equal(calls[0]!.signal?.aborted, true);
  find(f.render(), p => p.label === 'Search Apple Podcasts').props!.onPress();
  calls[1]!.resolve([{ title: 'New show', publisher: 'Publisher', feedUrl: 'https://example.org/new.xml' }]); await tick();
  calls[0]!.resolve([{ title: 'Old show', publisher: 'Publisher', feedUrl: 'https://example.org/old.xml' }]); await tick();
  screen = f.render(); assert.equal(choices(screen).length, 1); assert.equal(choices(screen)[0]!.props!.accessibilityLabel, 'Subscribe to New show');
  assert.equal(f.selected.length, 0);
});
test('public failure preserves local browsing and does not print raw provider errors', async () => {
  const f = fixture(async () => { throw Error('sensitive raw transport data'); });
  input(f.render()).onChangeText('NASA'); find(f.render(), p => p.label === 'Search Apple Podcasts').props!.onPress(); await tick();
  const screen = f.render(); assert.equal(choices(screen).length, 2); const notice = find(screen, p => p.error === true);
  assert.match(notice.props!.message, /Public search is unavailable/); assert.doesNotMatch(JSON.stringify(screen), /sensitive/);
});
test('private feed addresses are never sent to public search and unmount aborts in-flight work', async () => {
  let calls = 0, signal: AbortSignal | undefined;
  const f = fixture(async (_term, incoming) => { calls++; signal = incoming; return new Promise(() => {}); });
  input(f.render()).onChangeText('https://publisher.example/private?token=secret'); input(f.render()).onSubmitEditing();
  assert.equal(calls, 0); assert.match(find(f.render(), p => p.message?.startsWith('Use Add RSS')).props!.message, /not sent/);
  input(f.render()).onChangeText('science'); input(f.render()).onSubmitEditing(); assert.equal(calls, 1); f.unmount(); assert.equal(signal?.aborted, true);
});
test('preview and custom actions are explicit and available when subscription is disabled', async () => {
  const f = fixture(); const screen = f.render({ disabled: true });
  assert.ok(choices(screen).every(node => node.props!.disabled));
  find(screen, p => p.accessibilityLabel === 'Preview Houston We Have a Podcast on Apple Podcasts').props!.onPress(); await tick();
  assert.equal(f.links[0], directory.starterPodcasts.find(s => s.id === 'nasa-houston')!.appleUrl); assert.equal(f.selected.length, 0);
  find(screen, p => p.label === 'Add RSS URL').props!.onPress(); assert.equal(f.custom(), 1);
});

test('Apple and bundled results for the default podcast share one follow action and the bounded publisher feed', async () => {
  const show = directory.defaultPodcast;
  const f = fixture(async () => [{ ...show, feedUrl: show.feedUrl.split('?')[0]! }]);
  input(f.render()).onChangeText('Joe Rogan');
  input(f.render()).onSubmitEditing(); await tick();
  const cards = choices(f.render());
  assert.equal(cards.length, 1); cards[0]!.props!.onPress();
  assert.equal(f.selected[0]?.feedUrl, show.feedUrl);
});
