import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceFacts } from './source-facts';

test('audio details require a single available source or an exact requested asset', () => {
  const a = { id: 'a', available: true, format: 'flac', bitDepth: 24, sampleRateHz: 44100 };
  const b = { id: 'b', available: true, format: 'opus', sampleRateHz: 48000, bitrateKbps: 128 };
  const source = { trackId: 'track' };
  assert.deepEqual(sourceFacts(source, { id: 'track', assets: [a] }), ['FLAC', '24-bit', '44.1 kHz']);
  assert.deepEqual(sourceFacts(source, { id: 'track', assets: [a, b] }), []);
  assert.deepEqual(sourceFacts({ ...source, assetId: 'b' }, { id: 'track', assets: [a, b] }), ['OPUS', '48 kHz', '≈128 kbps']);
  assert.deepEqual(sourceFacts(source, { id: 'track', assets: [{ ...b, bitrateKbps: 0 }] }), ['OPUS', '48 kHz']);
  assert.deepEqual(sourceFacts(source, { id: 'other', assets: [a] }), []);
  assert.deepEqual(sourceFacts(source, { id: 'track', assets: [{...a, available: false}] }), []);
  assert.deepEqual(sourceFacts(source, { id: 'track', assets: [{available: true, format: '<bad>', bitDepth: -1, sampleRateHz: 0}] }), []);
});
