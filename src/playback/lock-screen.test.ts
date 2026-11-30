/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AudioLockScreenOptions, AudioMetadata, AudioPlaylist } from 'expo-audio';
import type { MediaQueueItem, QueueItem } from '../contracts/playback';
import { createLockScreenMetadataSync } from './lock-screen';

const item = (index: number): QueueItem => ({
  id: String(index), title: `Track ${index + 1}`, artist: 'Fixture artist', mediaKind: 'music',
});

class LockScreenFake implements Pick<AudioPlaylist, 'setActiveForLockScreen' | 'updateLockScreenMetadata'> {
  activations = 0;
  metadata: AudioMetadata | undefined;
  options: AudioLockScreenOptions | undefined;
  updates: AudioMetadata[] = [];
  failActivation = false;
  failUpdate = false;
  setActiveForLockScreen(active: boolean, metadata?: AudioMetadata, options?: AudioLockScreenOptions) {
    assert.equal(active, true);
    if (this.failActivation) throw new Error('Activation failed');
    // Models the regression: activating again recreates the native media session.
    assert.equal(++this.activations, 1, 'An active playlist must retain its media session');
    this.metadata = metadata;
    this.options = options;
  }
  updateLockScreenMetadata(metadata: AudioMetadata) {
    assert.equal(this.activations, 1);
    if (this.failUpdate) throw new Error('Metadata update failed');
    this.metadata = metadata;
    this.updates.push(metadata);
  }
}

test('automatic track changes, repeated status and OS previous/next preserve one activation', () => {
  const native = new LockScreenFake();
  const sync = createLockScreenMetadataSync(native);
  for (const index of [0, 0, 0, 1, 1, 2, 2, 1, 2, 2]) sync(index, item(index));
  assert.equal(native.activations, 1);
  assert.deepEqual(native.updates.map(metadata => metadata.title), ['Track 2', 'Track 3', 'Track 2', 'Track 3']);
  assert.equal(native.metadata?.title, 'Track 3');
});

test('a replacement native playlist receives fresh activation without metadata credentials', () => {
  const first = new LockScreenFake();
  createLockScreenMetadataSync(first)(0, item(0));
  const second = new LockScreenFake();
  const command: MediaQueueItem = { ...item(0), source: {
    uri: 'https://fixture.invalid/audio', headers: { Authorization: 'Bearer private' },
  } };
  createLockScreenMetadataSync(second)(0, command);
  assert.equal(first.activations, 1);
  assert.equal(second.activations, 1);
  assert.deepEqual(second.metadata, {
    title: 'Track 1', artist: 'Fixture artist', albumTitle: undefined, artworkUrl: undefined,
  });
});

test('a failed native metadata operation does not mark the index as synchronized', () => {
  const native = new LockScreenFake();
  const sync = createLockScreenMetadataSync(native);
  native.failActivation = true;
  assert.throws(() => sync(0, item(0)), /Activation failed/);
  native.failActivation = false;
  sync(0, item(0));
  native.failUpdate = true;
  assert.throws(() => sync(1, item(1)), /Metadata update failed/);
  native.failUpdate = false;
  sync(1, item(1));
  assert.equal(native.activations, 1);
  assert.equal(native.metadata?.title, 'Track 2');
});

test('spoken items start with bounded seek buttons without reactivating on chapter progress', () => {
  const native = new LockScreenFake(); const sync = createLockScreenMetadataSync(native, { skipBackwardSeconds: 10, skipForwardSeconds: 45 });
  sync(0, { ...item(0), mediaKind: 'audiobook' });
  sync(0, { ...item(0), mediaKind: 'audiobook' });
  assert.equal(native.activations, 1);
  assert.deepEqual(native.options, { showNextTrack: false, showPreviousTrack: false,
    showSeekBackward: true, showSeekForward: true, seekBackwardIntervalSeconds: 10, seekForwardIntervalSeconds: 45 });
});
