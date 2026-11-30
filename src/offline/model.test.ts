/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadDescriptor, formatBytes, importedDownloadDescriptor, resolveAssetIdentity } from './model';

const trackId = '00000000-0000-0000-0000-000000000001';
const assetId = '00000000-0000-0000-0000-000000000002';
const fixture = () => ({ id: trackId, title: 'Original track', artist: 'Artist', available: true, durationMs: 120000,
  assets: [{ id: assetId, available: true, format: 'FLAC', sizeBytes: 10000000 }] });
test('download selection uses an exact available file and omits server URLs and credentials', () => {
  const value = { ...fixture(), artworkUrl: 'https://other.invalid', token: 'secret', path: '/private/music.flac' };
  assert.deepEqual(downloadDescriptor(value, trackId), {
    trackId, assetId, title: 'Original track', artist: 'Artist', album: undefined, durationSeconds: 120, resourceKind: 'track', mediaKind: 'music',
  });
});
test('unavailable or unsupported assets and mismatched track identities cannot be queued', () => {
  for (const value of [
    { ...fixture(), id: assetId }, { ...fixture(), available: false }, { ...fixture(), assets: [] },
    { ...fixture(), assets: [{ ...fixture().assets[0], available: false }] },
    { ...fixture(), assets: [{ ...fixture().assets[0], id: '../other' }] },
    { ...fixture(), assets: [{ ...fixture().assets[0], format: 'exe' }] },
    { ...fixture(), assets: [{ ...fixture().assets[0], sizeBytes: 9 * 1024 ** 3 }] },
  ]) assert.throws(() => downloadDescriptor(value, trackId), { code: 'invalid_source' });
});
test('metadata and storage labels handle missing durations without inventing values', () => {
  const value = { ...fixture(), durationMs: null };
  assert.equal(downloadDescriptor(value, trackId).durationSeconds, undefined);
  assert.equal(formatBytes(1024 ** 3), '1.0 GB');
  assert.equal(formatBytes(Number.NaN), '—');
});
test('imported spoken part download binds its exact asset and cannot substitute a duplicate', () => {
  const otherAsset = '00000000-0000-0000-0000-000000000003';
  const track = { ...fixture(), assets: [{ ...fixture().assets[0], id: otherAsset }, ...fixture().assets] };
  const part = { id: assetId, title: 'Chapter one', author: 'Author', collectionTitle: 'Book', mediaKind: 'audiobook' as const };
  assert.equal(resolveAssetIdentity({ trackId, assetId }, assetId), trackId);
  const value = importedDownloadDescriptor(track, trackId, part);
  assert.equal(value.assetId, assetId); assert.equal(value.title, part.title); assert.equal(value.mediaKind, 'audiobook');
  assert.throws(() => resolveAssetIdentity({ trackId, assetId: otherAsset }, assetId));
  assert.throws(() => importedDownloadDescriptor({ ...track, assets: [track.assets[0]] }, trackId, part));
});
