import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { feedAddress } from './spoken-presentation';
type Node = { type?: unknown; props?: Record<string, any> };
function walk(node: any): Node[] { return !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(walk) : [node, ...walk(node.props?.children)]; }
function find(tree: Node, predicate: (props: Record<string, any>) => boolean): Node { const found = walk(tree).find(node => predicate(node.props || {})); assert.ok(found); return found; }
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function fixture(subscribeFeed: (url: string) => Promise<void | string>, options: Record<string, unknown> = {}) {
  const slots: any[] = [], cleanup: (() => void)[] = []; let cursor = 0, changed = 0;
  const hooks = {
    useState(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (v: any) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useRef(initial: any) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useEffect(fn: () => () => void) { const i = cursor++; if (!(i in slots)) { slots[i] = true; cleanup.push(fn()); } },
  };
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const imports: Record<string, unknown> = { react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './SheetConfirmation': { SheetConfirmation: 'SheetConfirmation' },
    'react-native': { StyleSheet: { create: (v: any) => v }, TextInput: 'TextInput', View: 'View' },
    '../session/native': { session: { subscribeFeed, unsubscribeFeed: subscribeFeed } }, './components': { ActionButton: 'ActionButton', Label: 'Label', Notice: 'Notice', Title: 'Title' },
    './spoken-presentation': { feedAddress }, './theme': { useCadenceTheme: () => ({ colors: {} }) },
  };
  const module = { exports: {} as { FeedSubscription: (props: any) => Node } };
  const code = ts.transpileModule(readFileSync(new URL('./FeedSubscription.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(code, { module, exports: module.exports, require: (name: string) => { assert.ok(name in imports, name); return imports[name]; } });
  return { render: () => { cursor = 0; return module.exports.FeedSubscription({ initiallyOpen: true, onChange: () => { changed++; }, ...options }); }, unmount: () => cleanup.forEach(fn => fn()), changes: () => changed };
}
test('selected directory feed only seeds the form; explicit submit returns the canonical show ID', async () => {
  const calls: string[] = [], ids: string[] = [];
  const f = fixture(async url => { calls.push(url); return 'canonical-show-id'; }, { initialUrl: 'https://publisher.example/original.xml', initialTitle: 'Selected show', onSubscribed: (id: string) => ids.push(id) });
  let screen = f.render(); assert.equal(calls.length, 0);
  assert.equal(find(screen, p => p.accessibilityLabel === 'Podcast RSS feed address').props!.value, 'https://publisher.example/original.xml');
  find(screen, p => p.accessibilityLabel === 'Podcast RSS feed address').props!.onChangeText('https://publisher.example/edited.xml');
  screen = f.render(); find(screen, p => p.label === 'Subscribe').props!.onPress(); await tick();
  assert.deepEqual(calls, ['https://publisher.example/edited.xml']); assert.deepEqual(ids, ['canonical-show-id']); assert.equal(f.changes(), 1);
});
test('cancelling unsubscribe leaves the feed intact and explicit confirmation removes only the selected feed', async () => {
  const calls: string[] = [];
  const f = fixture(async id => { calls.push(id); }, { feed: 'selected-feed' });
  const open = () => find(f.render(), p => p.label === 'Unsubscribe from show').props!.onPress();
  const sheet = () => find(f.render(), p => p.title === 'Unsubscribe from this show?').props!;
  open();
  assert.equal(sheet().visible, true);
  sheet().onCancel();
  assert.equal(sheet().visible, false);
  assert.deepEqual(calls, []);
  open();
  sheet().onConfirm();
  await tick();
  assert.deepEqual(calls, ['selected-feed']);
  assert.equal(sheet().visible, false);
});

test('actual subscribe form validates input without submitting and retains a failed address for correction', async () => {
  const calls: string[] = [];
  const f = fixture(async url => { calls.push(url); throw Error('Offline'); });
  let form = f.render(); assert.notEqual(find(form, p => p.accessibilityLabel === 'Podcast RSS feed address').props!.autoFocus, true); find(form, p => p.accessibilityLabel === 'Podcast RSS feed address').props!.onChangeText('https://user:secret@publisher.example/rss');
  form = f.render(); find(form, p => p.label === 'Subscribe').props!.onPress(); await tick();
  assert.equal(calls.length, 0); assert.match(find(f.render(), p => p.error === true).props!.message, /public HTTPS RSS/);
  find(f.render(), p => p.accessibilityLabel === 'Podcast RSS feed address').props!.onChangeText('https://publisher.example/rss');
  find(f.render(), p => p.label === 'Subscribe').props!.onPress(); await tick();
  assert.equal(calls.length, 1); assert.equal(find(f.render(), p => p.accessibilityLabel === 'Podcast RSS feed address').props!.value, calls[0]);
  assert.equal(f.changes(), 0);
});
test('actual subscribe form suppresses double submissions and refreshes only after success', async () => {
  let resolve!: () => void, calls = 0;
  const f = fixture(async () => { calls++; await new Promise<void>(done => { resolve = done; }); });
  find(f.render(), p => p.accessibilityLabel === 'Podcast RSS feed address').props!.onChangeText(' https://publisher.example/rss ');
  const button = find(f.render(), p => p.label === 'Subscribe'); button.props!.onPress(); button.props!.onPress();
  assert.equal(calls, 1); assert.equal(f.changes(), 0); resolve(); await tick(); assert.equal(f.changes(), 1);
});
test('actual subscribe form does not refresh a departed screen after a late response', async () => {
  let resolve!: () => void;
  const f = fixture(async () => { await new Promise<void>(done => { resolve = done; }); });
  find(f.render(), p => p.accessibilityLabel === 'Podcast RSS feed address').props!.onChangeText('https://publisher.example/rss');
  find(f.render(), p => p.label === 'Subscribe').props!.onPress(); f.unmount(); resolve(); await tick();
  assert.equal(f.changes(), 0);
});
