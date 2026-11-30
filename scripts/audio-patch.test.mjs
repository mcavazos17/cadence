import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertAudioBuildPolicy, patchAudio, sha256 } from './audio-patch.mjs';

test('patch verification refuses a manifest that can select precompiled audio', () => {
  for (const manifest of [{}, { expo: { autolinking: { android: { buildFromSource: [] } } } },
    { expo: { autolinking: { ios: { buildFromSource: ['expo-audio'] } } } }]) {
    assert.throws(() => assertAudioBuildPolicy(manifest), /precompiled module bypasses this patch/);
  }
  assert.doesNotThrow(() => assertAudioBuildPolicy({ expo: { autolinking: { android: { buildFromSource: ['expo-audio'] } } } }));
});

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'cadence-audio-patch-test-'));
  try {
    await mkdir(join(root, 'android'));
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'expo-audio', version: '58.0.12' }));
    await writeFile(join(root, 'android/player.kt'), 'bare item');
    const spec = join(root, 'spec.json');
    await writeFile(spec, JSON.stringify({ version: '58.0.12', files: [{ path: 'android/player.kt',
      originalSha256: sha256('bare item'), patchedSha256: sha256('authorized source'),
      replacements: [{ before: 'bare item', after: 'authorized source' }] }] }));
    await run(root, spec);
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('patch is enforced before build and application is idempotent', () => fixture(async (root, spec) => {
  await assert.rejects(patchAudio(root, spec, true), /patch is absent/);
  assert.equal(await patchAudio(root, spec), 1);
  assert.equal(await patchAudio(root, spec), 0);
  assert.equal(await patchAudio(root, spec, true), 0);
  assert.equal(await readFile(join(root, 'android/player.kt'), 'utf8'), 'authorized source');
}));

test('different dependency version and unexpected source fail closed', () => fixture(async (root, spec) => {
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'expo-audio', version: '58.0.13' }));
  await assert.rejects(patchAudio(root, spec), /requires expo-audio/);
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'expo-audio', version: '58.0.12' }));
  await writeFile(join(root, 'android/player.kt'), 'unexpected upstream source');
  await assert.rejects(patchAudio(root, spec), /Unexpected expo-audio source/);
  assert.equal(await readFile(join(root, 'android/player.kt'), 'utf8'), 'unexpected upstream source');
}));

test('an explicitly reviewed previous patch can upgrade without accepting unrelated installed sources', () => fixture(async (root, spec) => {
  const manifest = JSON.parse(await readFile(spec, 'utf8'));
  manifest.files[0].predecessors = [{ sha256: sha256('earlier authorized source'),
    replacements: [{ before: 'earlier authorized source', after: 'authorized source' }] }];
  await writeFile(spec, JSON.stringify(manifest));
  await writeFile(join(root, 'android/player.kt'), 'earlier authorized source');
  assert.equal(await patchAudio(root, spec), 1);
  assert.equal(await patchAudio(root, spec, true), 0);
  assert.equal(await readFile(join(root, 'android/player.kt'), 'utf8'), 'authorized source');
}));

test('app-owned native session sources are hash guarded, copied and verified after installation', () => fixture(async (root, spec) => {
  const content = 'class SecureSessionBroker';
  await writeFile(join(root, 'native.kt'), content);
  const manifest = JSON.parse(await readFile(spec, 'utf8'));
  manifest.files.push({ path: 'android/native.kt', sourcePath: 'native.kt', patchedSha256: sha256(content) });
  await writeFile(spec, JSON.stringify(manifest));
  await assert.rejects(patchAudio(root, spec, true), /patch is absent/);
  assert.equal(await patchAudio(root, spec), 2);
  assert.equal(await readFile(join(root, 'android/native.kt'), 'utf8'), content);
  assert.equal(await patchAudio(root, spec, true), 0);
  await writeFile(join(root, 'native.kt'), 'unreviewed broker');
  await assert.rejects(patchAudio(root, spec, true), /Native session source changed/);
  await writeFile(join(root, 'native.kt'), content);
  await writeFile(join(root, 'android/native.kt'), 'unexpected installed broker');
  await assert.rejects(patchAudio(root, spec), /Unexpected native session source/);
}));
