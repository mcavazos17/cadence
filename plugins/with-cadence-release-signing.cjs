const { withAppBuildGradle } = require('expo/config-plugins');

const start = '// BEGIN CADENCE PRIVATE RELEASE SIGNING';
const end = '// END CADENCE PRIVATE RELEASE SIGNING';
const block = `${start}
// Secrets are supplied only to this Gradle process; never written into generated source.
def cadenceReleaseSigning = android.signingConfigs.maybeCreate("cadenceRelease")
def cadenceReleaseRequested = gradle.startParameter.taskNames.any { it.toLowerCase().contains("release") }
if (cadenceReleaseRequested) {
    if (System.getenv("CADENCE_APP_VARIANT") != "production" || android.namespace != "com.cadence.mobile") {
        throw new GradleException("Generate the production Cadence variant before a release build.")
    }
    def cadenceSigningNames = ["CADENCE_RELEASE_KEYSTORE", "CADENCE_RELEASE_STORE_PASSWORD", "CADENCE_RELEASE_KEY_ALIAS", "CADENCE_RELEASE_KEY_PASSWORD"]
    if (cadenceSigningNames.any { !System.getenv(it) }) {
        throw new GradleException("Private release signing is required; use scripts/android-release.ps1. No debug signing fallback is permitted.")
    }
    def cadenceKeyFile = new File(System.getenv("CADENCE_RELEASE_KEYSTORE")).canonicalFile
    if (!cadenceKeyFile.isFile() || cadenceKeyFile.toPath().startsWith(rootDir.parentFile.canonicalFile.toPath()) || cadenceKeyFile.name == "debug.keystore") {
        throw new GradleException("Release signing requires a private keystore outside this repository.")
    }
    if (System.getenv("CADENCE_RELEASE_KEY_ALIAS") == "androiddebugkey" || System.getenv("CADENCE_RELEASE_STORE_PASSWORD").length() < 16) {
        throw new GradleException("Public debug signing credentials are not permitted for Cadence releases.")
    }
    cadenceReleaseSigning.storeFile = cadenceKeyFile
    cadenceReleaseSigning.storeType = "PKCS12"
    cadenceReleaseSigning.storePassword = System.getenv("CADENCE_RELEASE_STORE_PASSWORD")
    cadenceReleaseSigning.keyAlias = System.getenv("CADENCE_RELEASE_KEY_ALIAS")
    cadenceReleaseSigning.keyPassword = System.getenv("CADENCE_RELEASE_KEY_PASSWORD")
    cadenceReleaseSigning.enableV2Signing = true
    cadenceReleaseSigning.enableV3Signing = true
}
android.buildTypes.release.signingConfig = cadenceReleaseSigning
android.buildTypes.release.debuggable = false
${end}`;

function injectReleaseSigning(source) {
  const from = source.indexOf(start);
  const through = source.indexOf(end);
  if ((from < 0) !== (through < 0) || (from >= 0 && through < from) ||
      source.indexOf(start, from + start.length) >= 0 || source.indexOf(end, through + end.length) >= 0) {
    throw new Error('Cadence release signing block is malformed.');
  }
  if (from >= 0) source = source.slice(0, from) + source.slice(through + end.length);
  // Override after the template DSL, replacing its public-debug-key release default.
  // The build fails closed for release tasks when private credentials are absent.
  return `${source.trimEnd()}\n\n${block}\n`;
}

module.exports = function withCadenceReleaseSigning(config) {
  return withAppBuildGradle(config, config => {
    if (config.modResults.language !== 'groovy') throw new Error('Cadence signing requires the reviewed Groovy Gradle template.');
    config.modResults.contents = injectReleaseSigning(config.modResults.contents);
    return config;
  });
};
module.exports.injectReleaseSigning = injectReleaseSigning;
