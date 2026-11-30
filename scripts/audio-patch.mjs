import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const sha256 = value => createHash('sha256').update(value).digest('hex');

export function assertAudioBuildPolicy(manifest) {
  const sourceModules = manifest.expo?.autolinking?.android?.buildFromSource;
  if (!Array.isArray(sourceModules) || !sourceModules.includes('expo-audio')) {
    throw new Error('Cadence requires expo.autolinking.android.buildFromSource to explicitly include expo-audio; a precompiled module bypasses this patch.');
  }
}

export function applyReplacements(source, entries) {
  let result = source;
  for (const { before, after, count = 1 } of entries) {
    const occurrences = result.split(before).length - 1;
    if (occurrences !== count) throw new Error('Audio patch source context changed; review the dependency before building.');
    result = result.split(before).join(after);
  }
  return result;
}

export async function patchAudio(packageRoot, specPath, checkOnly = false) {
  const spec = JSON.parse(await readFile(specPath, 'utf8'));
  const pkg = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'));
  if (pkg.name !== 'expo-audio' || pkg.version !== spec.version) {
    throw new Error(`Audio patch requires expo-audio ${spec.version}; verify new release source before changing the pin.`);
  }
  const pending = [];
  for (const file of spec.files) {
    const target = resolve(packageRoot, file.path);
    if (!target.startsWith(resolve(packageRoot) + '/') && !target.startsWith(resolve(packageRoot) + '\\')) {
      throw new Error('Audio patch target escapes package directory.');
    }
    if (file.sourcePath) {
      const projectRoot = resolve(dirname(specPath), '..');
      const canonical = resolve(dirname(specPath), file.sourcePath);
      if (!canonical.startsWith(projectRoot + '/') && !canonical.startsWith(projectRoot + '\\')) {
        throw new Error('Native session source escapes the project directory.');
      }
      const content = await readFile(canonical, 'utf8');
      if (sha256(content) !== file.patchedSha256) throw new Error('Native session source changed; regenerate the reviewed patch before building.');
      const installed = await readFile(target, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (installed !== null && sha256(installed) === file.patchedSha256) continue;
      if (checkOnly) throw new Error(`Required native session source is absent or stale: ${file.path}`);
      if (installed !== null && !file.predecessorSha256?.includes(sha256(installed))) {
        throw new Error(`Unexpected native session source in ${file.path}; refusing replacement.`);
      }
      pending.push({ target, patched: content });
      continue;
    }
    const original = await readFile(target, 'utf8');
    const hash = sha256(original);
    if (hash === file.patchedSha256) continue;
    const predecessor = file.predecessors?.find(previous => previous.sha256 === hash);
    if (hash !== file.originalSha256 && !predecessor) throw new Error(`Unexpected expo-audio source in ${file.path}; refusing patch.`);
    if (checkOnly) throw new Error(`Required authenticated playback patch is absent: ${file.path}`);
    const patched = applyReplacements(original, predecessor?.replacements ?? file.replacements);
    if (sha256(patched) !== file.patchedSha256) throw new Error('Audio patch output checksum mismatch.');
    pending.push({ target, patched });
  }
  // Validate every source before writing any file; reapplying is safe after interrupted installation.
  for (const { target, patched } of pending) {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, patched);
  }
  return pending.length;
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === thisFile) {
  const projectRoot = resolve(dirname(thisFile), '..');
  try {
    assertAudioBuildPolicy(JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8')));
    const changed = await patchAudio(resolve(projectRoot, 'node_modules/expo-audio'),
      resolve(projectRoot, 'patches/expo-audio-58.0.12.json'), process.argv.includes('--check'));
    process.stdout.write(`Cadence audio patch verified (${changed} files updated).\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Audio patch failed.'}\n`);
    process.exitCode = 1;
  }
}
