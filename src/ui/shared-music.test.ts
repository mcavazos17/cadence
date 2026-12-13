import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as links from '../music-requests/youtube';

const settle = () => new Promise((resolve) => setImmediate(resolve));
function review(resolveSharedMusic: () => Promise<unknown>) {
  const slots: any[] = [],
    effects: (() => void)[] = [],
    imports: any[] = [],
    navigation: unknown[][] = [];
  let index = 0,
    refreshes = 0;
  const react = {
    useState(initial: unknown) {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [
        slots[i],
        (v: any) => {
          slots[i] = typeof v === 'function' ? v(slots[i]) : v;
        },
      ];
    },
    useRef(initial: unknown) {
      const i = index++;
      return (slots[i] ??= { current: initial });
    },
    useEffect(effect: () => void) {
      const i = index++;
      if (!slots[i]) {
        slots[i] = true;
        effects.push(effect);
      }
    },
  };
  const jsx = (type: any, props: any) => ({ type, props });
  const modules: Record<string, unknown> = {
    './GlassSheet': { GlassSheet: 'GlassSheet', SheetScrollView: 'ScrollView' },
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'react-native': {
      StyleSheet: { create: (x: any) => x },
      Platform: { OS: 'android' },
      useWindowDimensions: () => ({ width: 400, height: 800 }),
      Keyboard: { dismiss() {} },
      Pressable: 'button',
      TextInput: 'input',
      Text: 'text',
    },
    'react-native-safe-area-context': {},
    expo: { uuid: { v5: (name: string, namespace: string) => namespace + name } },
    './Icons': {},
    './YouTubePreview': {},
    '../music-requests/youtube': links,
    '../music-requests/catalog-review': { recordingChoiceLabel: (x: any) => x.title },
    '../library/native': {
      libraryImportCompleted: () => {
        refreshes++;
      },
    },
    '../session/native': {
      session: {
        resolveSharedMusic,
        importYouTubeAudio: async (input: any) => {
          imports.push(input);
          if (imports.length === 1) throw Error('connection interrupted');
          return { trackId: 't', assetId: 'a' };
        },
      },
    },
  };
  const source = readFileSync(new URL('./YouTubeImport.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports: Record<string, any> = {};
  runInNewContext(compiled, { exports, require: (id: string) => modules[id], Error });
  function render() {
    index = 0;
    const nodes: any[] = [];
    function walk(n: any) {
      if (Array.isArray(n)) {
        n.forEach(walk);
        return;
      }
      if (n?.props) {
        nodes.push(n);
        walk(typeof n.type === 'function' ? n.type(n.props) : n.props.children);
      }
    }
    walk(
      exports.YouTubeImport({
        videoId: 'M7lc1UVf-VE',
        dismiss: () => navigation.push(['dismiss']),
        refresh: () => {
          refreshes++;
        },
        onPlayImported: async (...ids: string[]) => {
          navigation.push(['play', ...ids]);
        },
        onViewImported: async (id: string) => {
          navigation.push(['view', id]);
        },
      }),
    );
    effects.splice(0).forEach((fn) => fn());
    return (label: string) =>
      (
        nodes.find((n) => n.props.accessibilityLabel === label) ??
        nodes.find((n) => n.props.children === label)
      )?.props;
  }
  return { render, imports, navigation, refreshes: () => refreshes };
}

test('import continues without catalog, reviews editable tags, retries the same operation, and plays the receipted asset', async () => {
  const app = review(async () => {
    throw Error('catalog unavailable');
  });
  app.render();
  await settle();
  let find = app.render();
  assert.equal(app.imports.length, 0);
  find('Catalog request options').onPress();
  find = app.render();
  assert.equal(find('Request catalog recording').disabled, true);
  find('Import audio').onPress();
  find = app.render();
  assert.equal(find('Title').multiline, true);
  assert.equal(find('Title').scrollEnabled, false);
  find('Title').onChangeText('Edited\ntitle');
  find('Artist').onChangeText('Edited artist');
  find('Version').onChangeText('Unreleased');
  find('Album (optional)').onChangeText('Edited album');
  find = app.render();
  find('Import this YouTube audio').onPress();
  find('Import this YouTube audio').onPress();
  await settle();
  assert.equal(app.imports.length, 1);
  find = app.render();
  assert.ok(find('connection interrupted'));
  find('Import this YouTube audio').onPress();
  await settle();
  assert.equal(app.imports.length, 2);
  assert.deepEqual(app.imports[0], app.imports[1]);
  assert.deepEqual(JSON.parse(JSON.stringify(app.imports[0])), {
    operationId: app.imports[0].operationId,
    url: links.youtubeWatchUrl('M7lc1UVf-VE'),
    title: 'Edited title (Unreleased)',
    artist: 'Edited artist',
    album: 'Edited album',
  });
  assert.equal(app.refreshes(), 2);
  find = app.render();
  assert.ok(find('Added to your library'));
  const artwork = 'YouTube thumbnail for Edited title';
  assert.ok(find(artwork).source.uri.endsWith('/M7lc1UVf-VE/maxresdefault.jpg'));
  find(artwork).onError();
  find = app.render();
  assert.ok(find(artwork).source.uri.endsWith('/M7lc1UVf-VE/hqdefault.jpg'));
  find(artwork).onError();
  find = app.render();
  assert.equal(find(artwork), undefined);
  assert.ok(find('View in library'));
  find('Play song').onPress();
  await settle();
  assert.deepEqual(app.navigation, [['play', 't', 'a'], ['dismiss']]);
});
test('hardware Back returns from details to preview and dismissing the sheet exits the import', async () => {
  const app = review(async () => ({ items: [] }));
  app.render()('Edit details').onPress();
  app.render()('Dismiss YouTube import').onBack();
  assert.ok(app.render()('Edit details'));
  assert.deepEqual(app.navigation, []);
  app.render()('Edit details').onPress();
  app.render()('Dismiss YouTube import').onRequestClose();
  assert.deepEqual(app.navigation, [['dismiss']]);
  await settle();
});

test('metadata received after manual edits keeps the entered title and version and never reinstates stale candidates', async () => {
  let deliver!: (v: unknown) => void;
  const app = review(
    () =>
      new Promise((resolve) => {
        deliver = resolve;
      }),
  );
  app.render()('Edit details').onPress();
  let find = app.render();
  find('Title').onChangeText('Manual title');
  find('Version').onChangeText('Demo');
  deliver({
    title: 'Provider title (Live)',
    artist: 'Provider artist',
    version: 'Live',
    status: 'identified',
    items: [{ candidateId: 'wrong', kind: 'track', title: 'Earlier edition' }],
  });
  await settle();
  find = app.render();
  assert.equal(find('Title').value, 'Manual title');
  assert.equal(find('Artist').value, 'Provider artist');
  assert.equal(find('Version').value, 'Demo');
  find('Back to preview').onPress();
  app.render()('Catalog request options').onPress();
  find = app.render();
  assert.equal(find('Request catalog recording').disabled, true);
  assert.equal(find('Earlier edition'), undefined);
});
