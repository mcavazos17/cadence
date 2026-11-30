const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const { mkdir, readFile, writeFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { X509Certificate } = require('node:crypto');

const releasePolicy = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
</network-security-config>
`;

// Android overlays this resource for debug only. API/media still reject HTTP in code.
// USB devices use adb reverse to localhost; emulator Metro uses 10.0.2.2.
function debugPolicy(fixtureHost) {
  const metroHosts = ['localhost', '127.0.0.1', '10.0.2.2'].filter(host => host !== fixtureHost);
  return `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
${metroHosts.map(host => `    <domain includeSubdomains="false">${host}</domain>`).join('\n')}
  </domain-config>
${fixtureHost ? `  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">${fixtureHost}</domain>
    <trust-anchors>
      <certificates src="system" />
      <certificates src="@raw/cadence_proof_ca" />
    </trust-anchors>
  </domain-config>
` : ''}
</network-security-config>
`;
}

module.exports = function withCadenceNetworkSecurity(config) {
  config = withAndroidManifest(config, config => {
    const app = config.modResults.manifest.application?.[0];
    if (!app) throw new Error('Cadence network policy requires an Android application manifest.');
    const resource = '@xml/cadence_network_security';
    if (app.$['android:networkSecurityConfig'] && app.$['android:networkSecurityConfig'] !== resource) {
      throw new Error('Another network security policy is configured; review before replacing it.');
    }
    app.$['android:networkSecurityConfig'] = resource;
    app.$['android:usesCleartextTraffic'] = 'false';
    return config;
  });
  return withDangerousMod(config, ['android', async config => {
    const certificatePath = process.env.CADENCE_PROOF_CA_PATH;
    const fixtureHost = process.env.CADENCE_PROOF_HOST;
    if (!!certificatePath !== !!fixtureHost || (fixtureHost && !['localhost', '127.0.0.1'].includes(fixtureHost))) {
      throw new Error('Proof TLS requires both CADENCE_PROOF_CA_PATH and CADENCE_PROOF_HOST=localhost (or 127.0.0.1).');
    }
    const rawDirectory = join(config.modRequest.platformProjectRoot, 'app', 'src', 'debug', 'res', 'raw');
    const caDestination = join(rawDirectory, 'cadence_proof_ca.pem');
    if (certificatePath) {
      const pem = await readFile(certificatePath, 'utf8');
      if (!/^\s*-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*$/.test(pem)) {
        throw new Error('Proof CA must contain exactly one public PEM certificate and no private key.');
      }
      const certificate = new X509Certificate(pem);
      if (!certificate.ca) throw new Error('Proof CA must be a certificate-authority certificate.');
      await mkdir(rawDirectory, { recursive: true });
      await writeFile(caDestination, certificate.toString());
    } else {
      // Only this owned single generated public certificate; never touch key material.
      await rm(caDestination, { force: true });
    }
    for (const [variant, policy] of [['main', releasePolicy], ['debug', debugPolicy(fixtureHost)]]) {
      const destination = join(config.modRequest.platformProjectRoot, 'app', 'src', variant, 'res', 'xml');
      await mkdir(destination, { recursive: true });
      await writeFile(join(destination, 'cadence_network_security.xml'), policy);
    }
    return config;
  }]);
};
