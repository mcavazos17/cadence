const { withProjectBuildGradle } = require('expo/config-plugins');

const start = '// BEGIN CADENCE WINDOWS CMAKE PATHS';
const end = '// END CADENCE WINDOWS CMAKE PATHS';
const block = `${start}
// Use an SDK CMake with long-path-capable Ninja, without registry changes.
// CMake hashes long object paths when they exceed this explicit limit.
if (System.getProperty("os.name").toLowerCase(java.util.Locale.ROOT).contains("windows")) {
  subprojects { nativeProject ->
    ["com.android.application", "com.android.library"].each { androidPlugin ->
      nativeProject.pluginManager.withPlugin(androidPlugin) {
        nativeProject.extensions.getByName("androidComponents").finalizeDsl { androidDsl ->
          androidDsl.externalNativeBuild.cmake.version = "3.31.6"
          def cmakeArguments = androidDsl.defaultConfig.externalNativeBuild.cmake.arguments
          cmakeArguments.removeAll { argument -> argument.startsWith("-DCMAKE_OBJECT_PATH_MAX=") }
          cmakeArguments.add("-DCMAKE_OBJECT_PATH_MAX=240")
        }
      }
    }
  }
}
${end}`;

module.exports = function withWindowsCmakePaths(config) {
  return withProjectBuildGradle(config, config => {
    if (config.modResults.language !== 'groovy') {
      throw new Error('Cadence Windows CMake plugin requires the reviewed Groovy project build.gradle template.');
    }
    let source = config.modResults.contents;
    const from = source.indexOf(start);
    const through = source.indexOf(end);
    if ((from < 0) !== (through < 0) || (from >= 0 && through < from) ||
        source.indexOf(start, from + start.length) >= 0 || source.indexOf(end, through + end.length) >= 0) {
      throw new Error('Cadence Windows CMake generated block is malformed; review before regenerating.');
    }
    if (from >= 0) source = source.slice(0, from) + source.slice(through + end.length);
    // The root React/Expo plugins can eagerly evaluate Android subprojects.
    // Register finalizeDsl before either root plugin gets the chance to finalize them.
    const rootPlugin = /^apply plugin:\s*["'](?:expo-root-project|com\.facebook\.react\.rootproject)["']/m.exec(source);
    if (!rootPlugin) throw new Error('Expected Expo/React root plugin anchor is absent; review the native template.');
    config.modResults.contents = `${source.slice(0, rootPlugin.index).trimEnd()}\n\n${block}\n\n${source.slice(rootPlugin.index).trimEnd()}\n`;
    return config;
  });
};
