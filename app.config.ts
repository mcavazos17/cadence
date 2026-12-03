import type { ExpoConfig } from 'expo/config';

const variant = process.env.CADENCE_APP_VARIANT ?? 'development';
if (!['development', 'production', 'fixture'].includes(variant)) throw new Error('Unknown Cadence app variant.');
const production = variant === 'production';
const fixture = variant === 'fixture';
const applicationId = production ? 'com.cadence.mobile' : fixture ? 'com.cadence.mobile.dev.fixture' : 'com.cadence.mobile.dev';

const config: ExpoConfig = {
  name: production ? 'Cadence' : fixture ? 'Cadence Fixture' : 'Cadence Dev',
  slug: fixture ? 'cadence-mobile-fixture' : 'cadence-mobile',
  version: '0.1.0',
  icon: './assets/launcher.png',
  scheme: production ? 'cadence' : fixture ? 'cadence-fixture' : 'cadence-dev',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: applicationId,
    supportsTablet: true,
    infoPlist: { NSAppTransportSecurity: { NSAllowsArbitraryLoads: false } },
  },
  android: {
    adaptiveIcon: { foregroundImage: './assets/launcher-foreground.png', monochromeImage: './assets/launcher-mono.png', backgroundColor: '#FFAB78' },
    package: applicationId,
    versionCode: 60,
    intentFilters: ['text/plain', 'audio/*', 'video/*'].map(mimeType => ({
      action: 'SEND', category: ['DEFAULT'], data: { mimeType },
    })),
    blockedPermissions: ['android.permission.RECORD_AUDIO'],
  },
  plugins: [
    'expo-router',
    ['expo-splash-screen', { image: './assets/launch-mark.png', imageWidth: 46, backgroundColor: '#050408' }],
    ['expo-secure-store', { configureAndroidBackup: true }],
    ['expo-audio', {
      enableBackgroundPlayback: true,
      enableBackgroundRecording: false,
      microphonePermission: false,
      recordAudioAndroid: false,
    }],
    './plugins/with-cadence-network-security.cjs',
    './plugins/with-glass-dialogs.cjs',
    './plugins/with-launcher-icons.cjs',
    './plugins/with-windows-cmake-paths.cjs',
    './plugins/with-cadence-audio-source.cjs',
    './plugins/with-cadence-release-signing.cjs',
  ],
};

export default config;
