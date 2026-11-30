const { withProjectBuildGradle } = require('expo/config-plugins');

const start = '// BEGIN CADENCE AUDIO SOURCE GUARD';
const end = '// END CADENCE AUDIO SOURCE GUARD';
const block = `${start}
// Expo may otherwise use an unpatched Maven publication despite patched npm sources.
def cadenceAudioProject = findProject(":expo-audio")
def cadenceAudioSource = new File(rootDir, "../node_modules/expo-audio/android").canonicalFile
if (cadenceAudioProject == null || cadenceAudioProject.projectDir.canonicalFile != cadenceAudioSource) {
  throw new GradleException("Cadence requires the local expo-audio source project; keep its buildFromSource opt-out configured.")
}
providers.exec {
  workingDir(new File(rootDir, ".."))
  commandLine("node", new File(rootDir, "../scripts/audio-patch.mjs").absolutePath, "--check")
}.result.get()
${end}`;

module.exports = function withCadenceAudioSource(config) {
  return withProjectBuildGradle(config, config => {
    if (config.modResults.language !== 'groovy') throw new Error('Cadence audio guard requires the reviewed Groovy root Gradle template.');
    let source = config.modResults.contents;
    const from = source.indexOf(start);
    const through = source.indexOf(end);
    if ((from < 0) !== (through < 0) || (from >= 0 && through < from) ||
        source.indexOf(start, from + start.length) >= 0 || source.indexOf(end, through + end.length) >= 0) {
      throw new Error('Cadence audio source guard block is malformed; review before regenerating.');
    }
    if (from >= 0) source = source.slice(0, from) + source.slice(through + end.length);
    const anchor = /^apply plugin:\s*["'](?:expo-root-project|com\.facebook\.react\.rootproject)["']/m.exec(source);
    if (!anchor) throw new Error('Expected Expo/React root plugin anchor is absent.');
    config.modResults.contents = `${source.slice(0, anchor.index).trimEnd()}\n\n${block}\n\n${source.slice(anchor.index).trimEnd()}\n`;
    return config;
  });
};
