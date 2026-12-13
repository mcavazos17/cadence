import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { youtubeVideoId, youtubeWatchUrl } from '../music-requests/youtube';
import type {
  RecordingReview,
  RecordingReviewApi,
  RecordingReviewStatus,
} from '../session/liked-review';
import * as historyLabels from './spotify-history-label';
import { originalReviewCover, spotifyImageUrl } from './spotify-review-artwork';

type Element = { type: string; props: Record<string, any> };
function walk(node: any): Element[] {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!node?.props) return [];
  return [
    node,
    ...walk(node.props.children),
    ...walk(node.props.ListHeaderComponent),
    ...walk(node.props.ListFooterComponent),
  ];
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function hasText(element: Element, value: string) {
  return walk(element).some((node) => {
    const children = node.props.children;
    return (
      children === value ||
      (Array.isArray(children) && children.includes(value))
    );
  });
}
function renderModule(
  name:
    | 'SpotifyLikesReview'
    | 'SpotifyReviewPicker'
    | 'ReviewVideo'
    | 'RediscoveryMix',
  props: Record<string, unknown>,
  width = 344,
) {
  const slots: any[] = [],
    effects: Array<() => void> = [],
    timers = new Map<number, () => void>();
  let cursor = 0,
    timer = 0;
  const same = (a: unknown[] | undefined, b: unknown[] | undefined) =>
    !!a &&
    !!b &&
    a.length === b.length &&
    a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useState(initial: any) {
      const i = cursor++;
      if (!(i in slots))
        slots[i] = typeof initial === 'function' ? initial() : initial;
      return [
        slots[i],
        (v: any) => {
          slots[i] = typeof v === 'function' ? v(slots[i]) : v;
        },
      ];
    },
    useRef(initial: any) {
      const i = cursor++;
      return (slots[i] ??= { current: initial });
    },
    useCallback(fn: Function, deps: unknown[]) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps };
      return slots[i].fn;
    },
    useEffect(fn: () => void | (() => void), deps?: unknown[]) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) {
        slots[i]?.cleanup?.();
        slots[i] = { deps };
        effects.push(() => {
          slots[i].cleanup = fn();
        });
      }
    },
  };
  const jsx = (type: string, properties: Record<string, any>) => ({
    type,
    props: properties,
  });
  const components = (names: string) =>
    Object.fromEntries(names.split(' ').map((n) => [n, n]));
  const imports: Record<string, unknown> = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': {
      ...components(
        'View Text FlatList ActivityIndicator Pressable ScrollView TextInput Image',
      ),
      useWindowDimensions: () => ({ width, height: 820, fontScale: 1 }),
      BackHandler: { addEventListener: () => ({ remove() {} }) },
      StyleSheet: { create: (x: unknown) => x, hairlineWidth: 1 },
      Clipboard: { getString: async () => 'https://youtu.be/01234567890' },
      Keyboard: { dismiss() {} },
      Linking: { openURL: async () => {} },
    },
    './components': {
      ...components(
        'ActionButton Label IconButton Notice Title CollectionLink Artwork',
      ),
      durationLabel: (s: number) => String(s),
    },
    './Motion': components('MotionPressable'),
    './spotify-history-label': historyLabels,
    './CadenceIntelligence': components('RecordingComparison'),
    './LoadingSkeleton': components('SkeletonBlock SkeletonGroup'),
    './SpotifyReviewMedia': components(
      'SpotifyReviewCover ReviewVideo CandidateImage',
    ),
    './SpotifyReviewPicker': components('SpotifyReviewPicker'),
    './YouTubePreview': components('YouTubePreview'),
    './spotify-review-artwork': { originalReviewCover },
    './Icons': components('Icon'),
    './theme': { useCadenceTheme: () => ({ colors: {} }) },
    '../music-requests/youtube': { youtubeWatchUrl, youtubeVideoId },
  };
  const module = {
    exports: {} as Record<string, (p: typeof props) => Element>,
  };
  const script = ts.transpileModule(
    readFileSync(
      new URL(
        './' + (name === 'ReviewVideo' ? 'SpotifyReviewMedia' : name) + '.tsx',
        import.meta.url,
      ),
      'utf8',
    ),
    {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText;
  runInNewContext(script, {
    module,
    exports: module.exports,
    require: (id: string) => {
    if (id.endsWith('/DockScroll')) return { ...(imports['react-native'] as object), useDockClearance: () => 0 };
      assert.ok(id in imports, id);
      return imports[id];
    },
    setTimeout: (fn: () => void) => {
      timers.set(++timer, fn);
      return timer;
    },
    clearTimeout: (id: number) => timers.delete(id),
  });
  function render() {
    cursor = 0;
    const tree = module.exports[name]!(name === 'SpotifyLikesReview' ? { gallery:{heading:null,header:null,bodyStyle:{}}, ...props } : props);
    effects.splice(0).forEach((f) => f());
    return tree;
  }
  return {
    render,
    flushTimers() {
      for (const [id, fn] of timers) {
        timers.delete(id);
        fn();
      }
    },
    node(predicate: (p: Record<string, any>, n: Element) => boolean) {
      const found = walk(render()).find((n) => predicate(n.props, n));
      assert.ok(found, 'expected control');
      return found.props;
    },
    button(label: string) {
      return this.node(
        (p) =>
          p.label === label ||
          p.accessibilityLabel === label ||
          (p.children === label && !!p.onPress),
      );
    },
    unmount() {
      slots.forEach((s) => s?.cleanup?.());
    },
  };
}
const song = (rank: number): RecordingReview => ({
  id: String(rank).padStart(22, '0'),
  rank,
  title: 'Track ' + rank,
  artist: 'The band',
  album: 'Release',
  durationMs: 120000,
  dateLabel: 'Nov 7, 2026',
  status: 'pending',
  revision: 1,
  candidate: {
    videoId: '12345678901',
    title: 'Track ' + rank,
    channel: 'The band',
    durationSeconds: 120,
  },
});
function backend(rows: RecordingReview[], grant = true) {
  const changes: string[] = [];
  const api: RecordingReviewApi = {
    async list(filter = 'pending', after = 0, take = 45) {
      const matching = rows.filter(
        (r) => r.rank > after && (filter === 'all' || r.status === filter),
      );
      const selected = matching.slice(0, take);
      const counts = {
        pending: 0,
        failed: 0,
        imported: 0,
        importing: 0,
        declined: 0,
      };
      rows.forEach((r) => counts[r.status]++);
      return {
        items: selected.map((r) => ({ ...r })),
        nextAfter: matching.length > take ? selected.at(-1)!.rank : null,
        counts,
        canApprove: grant,
      };
    },
    async get(id) {
      return { ...rows.find((r) => r.id === id)! };
    },
    async search() {
      return [];
    },
    async replace(id, revision, url) {
      const r = rows.find((r) => r.id === id)!;
      assert.equal(r.revision, revision);
      changes.push('replace');
      r.revision++;
      r.status = 'pending';
      r.candidate = { videoId: youtubeVideoId(url)! };
      return { ...r };
    },
    async approve(id, revision) {
      return mutate(id, revision, 'imported');
    },
    async decline(id, revision) {
      return mutate(id, revision, 'declined');
    },
  };
  function mutate(id: string, revision: number, status: RecordingReviewStatus) {
    const r = rows.find((r) => r.id === id)!;
    assert.equal(r.revision, revision);
    changes.push(status);
    r.revision++;
    r.status = status;
    return { ...r };
  }
  return { api, changes };
}
test('opening a missing song, previewing and choosing a replacement never approve it; one explicit approval advances', async () => {
  const rows = [song(1), song(2)];
  const { api, changes } = backend(rows);
  const intelligence = { review: () => assert.fail('Opening a review should not request a comparison') };
  const gallery = {heading:{type:'Heading',props:{children:'Liked Songs'}},header:{type:'Filters',props:{children:'1,177 liked songs'}},bodyStyle:{padding:20}};
  const ui = renderModule('SpotifyLikesReview', { api: { ...api, intelligence }, gallery, onBack() {} });
  ui.render();
  await tick();
  const queue = ui.render();
  assert.ok(hasText(queue, 'Liked Songs') && hasText(queue, '1,177 liked songs'));
  assert.equal(walk(queue).find(n => n.type === 'FlatList')!.props.contentContainerStyle, gallery.bodyStyle);
  ui.button('Review next match').onPress();
  await tick();
  assert.equal(hasText(ui.render(), '1,177 liked songs'), false);
  const candidate = ui.node((_p, n) => n.type === 'ReviewVideo');
  assert.equal(candidate.candidate.videoId, '12345678901');
  const comparison = () => ui.node((_p, n) => n.type === 'RecordingComparison');
  assert.equal(comparison().id, rows[0]!.id);
  assert.equal(comparison().revision, 1);
  ui.node(
    (p) =>
      p.onPress &&
      walk({ type: 'x', props: p }).some(
        (n) => n.props.children === 'Choose another video',
      ),
  ).onPress();
  const choose = ui.render();
  assert.equal(choose.type, 'SpotifyReviewPicker');
  assert.deepEqual(changes, []);
  choose.props.onUse('01234567890');
  await tick();
  assert.deepEqual(changes, ['replace']);
  assert.equal(comparison().revision, 2);
  assert.equal(
    ui.node((_p, n) => n.type === 'ReviewVideo').candidate.videoId,
    '01234567890',
  );
  const button = ui.button('Approve & import');
  button.onPress();
  button.onPress();
  await tick();
  assert.deepEqual(changes, ['replace', 'imported']);
  assert.equal(
    ui.node((_p, n) => n.type === 'SpotifyReviewCover').row.id,
    rows[1]!.id,
  );
  ui.unmount();
});
test('read-only sessions can preview, and all mutation callbacks independently enforce permissions', async () => {
  const { api, changes } = backend([song(1)], false);
  const ui = renderModule('SpotifyLikesReview', { api, onBack() {} }, 740);
  ui.render();
  await tick();
  ui.button('Review next match').onPress();
  await tick();
  assert.ok(ui.node((_p, n) => n.type === 'ReviewVideo'));
  const approve = ui.button('Approve & import');
  assert.equal(approve.disabled, true);
  approve.onPress();
  const decline = ui.node(
    (p) =>
      p.onPress &&
      walk({ type: 'x', props: p }).some(
        (n) => n.props.children === 'Decline this video',
      ),
  );
  assert.equal(decline.disabled, true);
  decline.onPress();
  ui.node(
    (p) =>
      p.onPress &&
      walk({ type: 'x', props: p }).some(
        (n) => n.props.children === 'Browse other videos',
      ),
  ).onPress();
  const picker = ui.render();
  assert.equal(picker.props.canEdit, false);
  picker.props.onUse('01234567890');
  await tick();
  assert.deepEqual(changes, []);
  ui.unmount();
});
test('lost approval response refreshes exact recording without another import', async () => {
  const row = song(1);
  const { api, changes } = backend([row]);
  let attempts = 0;
  api.approve = async () => {
    attempts++;
    row.revision++;
    row.status = 'imported';
    throw new Error('response lost');
  };
  const ui = renderModule('SpotifyLikesReview', { api, onBack() {} });
  ui.render();
  await tick();
  ui.button('Review next match').onPress();
  await tick();
  ui.button('Approve & import').onPress();
  await tick();
  assert.equal(attempts, 1);
  assert.equal(
    ui.node((_p, n) => n.type === 'SpotifyReviewCover').row.status,
    'imported',
  );
  assert.deepEqual(changes, []);
  assert.equal(
    walk(ui.render()).some((n) => n.props.label === 'Approve & import'),
    false,
  );
  ui.unmount();
});
test('chooser validates pasted links and discards stale search responses before saving the selected video', async () => {
  const row = song(1),
    { api } = backend([row]);
  const picked: string[] = [];
  const pending = new Map<string, (v: any) => void>();
  api.search = (_id, q) => new Promise((res) => pending.set(q!, res));
  const ui = renderModule('SpotifyReviewPicker', {
    row,
    api,
    onBack() {},
    onUse: (id: string) => picked.push(id),
    saving: false,
    canEdit: true,
  });
  ui.render();
  ui.flushTimers();
  ui.button('Search YouTube videos').onChangeText('new');
  ui.render();
  ui.flushTimers();
  pending.get('new')!([
    { videoId: 'ABCDEFGHIJK', title: 'New result', channel: 'Band' },
  ]);
  await tick();
  pending.get('The band Track 1')!([
    { videoId: '11111111111', title: 'Old result' },
  ]);
  await tick();
  assert.equal(
    walk(ui.render()).filter((n) => n.props.accessibilityRole === 'radio')
      .length,
    1,
  );
  ui.button('New result, Band').onPress();
  assert.deepEqual(picked, []);
  ui.button('Use this video').onPress();
  assert.deepEqual(picked, ['ABCDEFGHIJK']);
  ui.button('YouTube video link').onChangeText('https://other.example/track');
  assert.equal(ui.button('Use this video').disabled, true);
  await ui.button('Paste').onPress();
  await tick();
  ui.button('Use this video').onPress();
  assert.deepEqual(picked, ['ABCDEFGHIJK', '01234567890']);
  ui.unmount();
});
test('Spotify cover resolver restricts public artwork hosts and deduplicates identical track requests', async () => {
  assert.equal(
    spotifyImageUrl('https://i.scdn.co.untrusted.test/image/' + 'a'.repeat(40)),
    undefined,
  );
  const uri = 'https://i.scdn.co/image/' + 'b'.repeat(40),
    prior = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async (input, init) => {
    requests++;
    assert.ok(String(input).startsWith('https://open.spotify.com/oembed?url='));
    assert.equal(init?.credentials, 'omit');
    return Response.json({ thumbnail_url: uri });
  };
  try {
    const [a, b] = await Promise.all([
      originalReviewCover('F'.repeat(22)),
      originalReviewCover('F'.repeat(22)),
    ]);
    assert.equal(a, uri);
    assert.equal(b, uri);
    assert.equal(requests, 1);
    assert.equal(await originalReviewCover('private/link'), undefined);
  } finally {
    globalThis.fetch = prior;
  }
});

test('a video preview mounts the existing official player only after an explicit press', () => {
  const candidate = song(1).candidate!;
  const ui = renderModule('ReviewVideo', { candidate, onSource() {} });
  assert.equal(
    walk(ui.render()).some((n) => n.type === 'YouTubePreview'),
    false,
  );
  ui.button('Preview ' + candidate.title).onPress();
  const embed = ui.render();
  assert.equal(embed.type, 'YouTubePreview');
  assert.equal(embed.props.videoId, candidate.videoId);
  ui.unmount();
});

test('failed and declined rows remain reachable; published audio can recover its receipt without a replacement', async () => {
  const failed = { ...song(1), status: 'failed' as const },
    declined = { ...song(2), status: 'declined' as const };
  const { api, changes } = backend([failed, declined]);
  api.replace = async (id, revision, url) => {
    if (id === failed.id)
      throw Object.assign(new Error('already saved'), {
        code: 'review_import_published',
      });
    assert.equal(id, declined.id);
    assert.equal(revision, 1);
    changes.push('replace');
    return {
      ...declined,
      revision: 2,
      status: 'pending',
      candidate: { videoId: youtubeVideoId(url)! },
    };
  };
  const ui = renderModule('SpotifyLikesReview', { api, onBack() {} });
  ui.render();
  await tick();
  function statusButton(label: string) {
    return ui.node(
      (p, n) =>
        p.onPress && p.accessibilityRole === 'button' && hasText(n, label),
    );
  }
  async function openStatus(label: string) {
    statusButton(label).onPress();
    ui.render();
    await tick();
    const list = walk(ui.render()).find(n => n.type === 'FlatList')!;
    const li = list.props.renderItem({ item: list.props.data[0], index: 0 });
    walk(li)
      .find((n) => n.props.accessibilityRole === 'button')!
      .props.onPress();
    await tick();
  }
  await openStatus('Failed');
  assert.equal(ui.button('Retry import').disabled, false);
  statusButton('Choose another video').onPress();
  ui.render().props.onUse('ABCDE012345');
  await tick();
  assert.ok(
    walk(ui.render()).some(
      (n) =>
        typeof n.props.children === 'string' &&
        n.props.children.includes('audio was saved'),
    ),
  );
  assert.equal(
    ui.node((_p, n) => n.type === 'ReviewVideo').candidate.videoId,
    failed.candidate!.videoId,
  );
  assert.equal(ui.button('Retry import').disabled, false);
  ui.button('Back to missing songs').onPress();
  ui.render();
  await tick();
  await openStatus('Declined');
  assert.equal(
    walk(ui.render()).some((n) => n.props.label === 'Approve & import'),
    false,
  );
  statusButton('Choose another video').onPress();
  ui.render().props.onUse('ABCDE012345');
  await tick();
  assert.deepEqual(changes, ['replace']);
  assert.equal(ui.button('Approve & import').disabled, false);
  ui.unmount();
});

test('rank cursor loads later rows once and keeps date sections across pages', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({
    ...song(i + 1),
    dateLabel: i < 47 ? 'Nov 7, 2026' : 'October 2, 2026',
  }));
  const { api } = backend(rows),
    pages: (number | undefined)[] = [];
  const list = api.list;
  api.list = (f, after, take) => {
    pages.push(after);
    return list(f, after, take);
  };
  const ui = renderModule('SpotifyLikesReview', { api, onBack() {} });
  ui.render();
  await tick();
  const first = walk(ui.render()).find(n => n.type === 'FlatList')!;
  assert.equal(first.props.data.length, 45);
  first.props.onEndReached();
  first.props.onEndReached();
  await tick();
  assert.deepEqual(pages, [undefined, 45]);
  const more = walk(ui.render()).find(n => n.type === 'FlatList')!;
  assert.equal(more.props.data.length, 60);
  assert.ok(
    !hasText(
      more.props.renderItem({ index: 45, item: rows[45] }),
      'November 2026',
    ),
  );
  assert.ok(
    hasText(
      more.props.renderItem({ index: 47, item: rows[47] }),
      'October 2026',
    ),
  );
  ui.unmount();
});

test('skipping a pending song with no candidate advances without importing', async () => {
  const first = { ...song(1), candidate: null };
  const second = song(2);
  const { api, changes } = backend([first, second]);
  const ui = renderModule('SpotifyLikesReview', { api, onBack() {} });
  ui.render();
  await tick();
  ui.button('Review next match').onPress();
  await tick();
  assert.equal(
    walk(ui.render()).some((n) => n.props.label === 'Approve & import'),
    false,
  );
  const skip = ui.node((p, n) => !!p.onPress && hasText(n, 'Skip this song'));
  assert.equal(skip.disabled, false);
  skip.onPress();
  await tick();
  assert.deepEqual(changes, ['declined']);
  assert.equal(
    ui.node((_p, n) => n.type === 'SpotifyReviewCover').row.id,
    second.id,
  );
  ui.unmount();
});

test('a pending-only scope reports its full count including zero, and status selectors avoid a duplicate', async () => {
  for (const [pending, imported, expected] of [
    [422, 0, '422 songs to review'],
    [1, 0, '1 song to review'],
    [0, 0, '0 songs to review'],
    [421, 1, undefined],
  ] as const) {
    const { api } = backend([song(1)]);
    const list = api.list;
    api.list = async (...args) => {
      const page = await list(...args);
      return {
        ...page,
        counts: { ...page.counts, pending, imported },
        items: pending ? page.items : [],
      };
    };
    const ui = renderModule('SpotifyLikesReview', {
      api,
      onBack() {},
      supportsHistory: true,
      rediscovery: true,
    });
    ui.render();
    await tick();
    const labels = walk(ui.render())
      .map((n) => n.props.children)
      .filter(
        (v) => typeof v === 'string' && /^\d[\d,]* songs? to review$/.test(v),
      );
    assert.deepEqual(labels, expected ? [expected] : []);
    ui.unmount();
  }
});

test('most-played review advances with the original saved rank and preserves the rediscovery filter', async () => {
  const first = { ...song(90), historyPlays: 300, historyMinutes: 983.4 },
    second = { ...song(3), historyPlays: 50, historyMinutes: 141.8 };
  const { api, changes } = backend([first, second]);
  const calls: Array<{ after?: number; order?: unknown }> = [];
  const list = api.list;
  api.list = async (status, after, take, order) => {
    calls.push({ after, order });
    const page = await list(status, undefined, 100);
    const sorted = page.items.sort(
      (a, b) => (b.historyPlays ?? 0) - (a.historyPlays ?? 0),
    );
    return {
      ...page,
      items: sorted.filter((r) => r.rank !== after).slice(0, take),
      nextAfter: null,
    };
  };
  const ui = renderModule('SpotifyLikesReview', {
    api,
    onBack() {},
    supportsHistory: true,
    rediscovery: true,
  });
  ui.render();
  await tick();
  const listNode = walk(ui.render()).find(n => n.type === 'FlatList')!;
  assert.equal(listNode.props.data[0].rank, 90);
  assert.ok(
    hasText(
      listNode.props.renderItem({ item: first, index: 0 }),
      '300 plays · 983.4 min',
    ),
  );
  ui.button('Review next match').onPress();
  await tick();
  const decline = ui.node(
    (p, n) => p.onPress && hasText(n, 'Decline this video'),
  );
  decline.onPress();
  await tick();
  assert.deepEqual(changes, ['declined']);
  assert.equal(calls.at(-1)?.after, 90);
  assert.equal(
    JSON.stringify(calls.at(-1)?.order),
    JSON.stringify({ sort: 'plays', filter: 'rediscovery' }),
  );
  assert.equal(ui.node((_p, n) => n.type === 'SpotifyReviewCover').row.rank, 3);
  ui.unmount();
});
test('rediscovery play, shuffle and track selection use the supplied playback controller; review navigation never sends a decision', async () => {
  const rows = [1, 2, 3].map((n) => ({
    trackId: 'track-' + n,
    assetId: 'asset-' + n,
    title: 'Track ' + n,
    artist: 'Band',
    lastPlayedAt: '2018-05-07T12:10:00Z',
    historyPlays: 3,
    historyMinutes: 10,
    reason: 'Old favorite',
  }));
  let reviewed = 0;
  const plays: Array<[string[], number, boolean]> = [];
  const ui = renderModule('RediscoveryMix', {
    api: {
      discoveryRediscovery: async () => ({
        items: rows,
        eligible: 3,
        cutoffDate: '2023-01-01',
        coverageEnd: '2025-01-01T00:00:00Z',
      }),
    },
    onReview() {
      reviewed++;
    },
    onBack() {},
    play: async (queue: { items: typeof rows; index: number }, active: () => boolean, shuffle: boolean) => {
      assert.equal(active(), true);
      plays.push([queue.items.map((i) => i.assetId), queue.index, shuffle]);
    },
  });
  ui.render();
  await tick();
  ui.node((p) => p.title === 'Review missing rediscoveries').onPress();
  assert.equal(reviewed, 1);
  assert.equal(plays.length, 0);
  ui.button('Play mix').onPress();
  await tick();
  ui.button('Shuffle mix').onPress();
  await tick();
  const view = ui.render();
  view.props.renderItem({ item: rows[1], index: 1 }).props.onPress();
  await tick();
  assert.deepEqual(plays, [
    [['asset-1', 'asset-2', 'asset-3'], 0, false],
    [['asset-1', 'asset-2', 'asset-3'], 0, true],
    [['asset-1', 'asset-2', 'asset-3'], 1, false],
  ]);
  ui.unmount();
});
