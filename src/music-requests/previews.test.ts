import assert from 'node:assert/strict';
import test from 'node:test';
import { openingSample, previewMetadataCache, previewSearchTerm, type PreviewEdition, type PreviewListing } from './previews';
import { preparePreviewAudio } from './preview-player';
import type { PlaybackSnapshot } from '../contracts/playback';

const selection = { kind:'album' as const, artist:'Orchard', title:'Open Skies', year:2022 };
const edition: PreviewEdition = { id:73, kind:'album', album:'Open Skies' };
const list: PreviewListing = { album:'Open Skies', tracks:[
  {id:91,title:'First Light',artist:'Orchard'}, {id:92,title:'Open Skies',artist:'Orchard'}
] };

test('album previews prefer the selected track, then the title song, then the first available sample', () => {
  assert.equal(openingSample(list,'Open Skies - Single')?.id,92);
  assert.equal(openingSample(list,'Open Skies','First Light')?.id,91);
  assert.equal(openingSample(list,'Another name')?.id,91);
  assert.equal(previewSearchTerm({...selection,title:'https://private.example/feed'}),undefined);
});

test('a preview pauses active Cadence playback, preserves its queue and yields to a new native play', async () => {
  const snapshot: PlaybackSnapshot = { status: 'playing', index: 0, positionSeconds: 42, durationSeconds: 125,
    queue: [{ id: 'fixture', title: 'Current track', mediaKind: 'music' }] };
  let listener: (() => void) | undefined, paused = 0, resumed = 0;
  const player = {
    getSnapshot: () => snapshot, subscribe(fn: () => void) { listener = fn; return () => { listener = undefined; }; },
    async pause() { paused++; snapshot.status = 'paused'; listener?.(); },
  };
  const { ready, unsubscribe } = preparePreviewAudio(player, () => resumed++);
  await ready; assert.equal(paused, 1); assert.equal(snapshot.positionSeconds, 42); assert.equal(snapshot.queue[0]?.id, 'fixture');
  snapshot.status = 'playing'; listener?.(); assert.equal(resumed, 1);
  unsubscribe(); assert.equal(listener, undefined);
  snapshot.status = 'paused';
  const next = preparePreviewAudio(player, () => resumed++); await next.ready;
  assert.equal(paused, 1); next.unsubscribe();
});

test('successful preview metadata is bounded, keyed to edition criteria and expires; empty listings are retried', async () => {
  let time = 0;
  const cache = previewMetadataCache(() => time);
  const choices = [edition];
  cache.remember(selection, choices, choices[0]!, { ...list, tracks: [] });
  assert.equal(cache.read(selection), undefined);
  cache.remember(selection, choices, choices[0]!, list);
  assert.equal(cache.read(selection)?.listing.tracks[0]?.id, 91);
  assert.equal(cache.read({ ...selection, year: 2021 }), undefined);
  time += 300001;
  assert.equal(cache.read(selection), undefined);
  for (let i = 0; i < 33; i++) cache.remember({ ...selection, artist: 'artist' + i }, choices, choices[0]!, list);
  assert.equal(cache.read({ ...selection, artist: 'artist0' }), undefined);
  assert.ok(cache.read({ ...selection, artist: 'artist1' }));
});
