import { fetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { File, Paths } from 'expo-file-system';
import { SessionClient, type SavedSession, type FetchTransport } from './client';
import { nativeSessionAuthority } from './android-authority';
import { rememberBook } from '../listening/book-cache-native';

const key = 'cadence.device-session.v1';
const options: SecureStore.SecureStoreOptions = {
  keychainService: 'com.cadence.mobile.dev.sessions',
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
let installationReady: Promise<void> | undefined;
function ensureInstallation(): Promise<void> {
  return installationReady ??= (async () => {
    const marker = new File(Paths.document, 'cadence-install-v1');
    if (!marker.exists) {
      // iOS Keychain may outlive the app's sandbox. Never silently adopt that grant.
      await SecureStore.deleteItemAsync(key, options);
      marker.create({ overwrite: false });
      marker.write('1');
    }
  })();
}

export const session = new SessionClient(fetch as unknown as FetchTransport, {
  async read() {
    await ensureInstallation();
    const raw = await SecureStore.getItemAsync(key, options);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as SavedSession;
      if (!value.origin || !value.refreshToken || !value.serverId || !value.libraryId || !value.sessionId) throw 0;
      return value;
    } catch { await SecureStore.deleteItemAsync(key, options); return null; }
  },
  async write(value) { await ensureInstallation(); await SecureStore.setItemAsync(key, JSON.stringify(value), options); },
  async clear() { await ensureInstallation(); await SecureStore.deleteItemAsync(key, options); },
}, nativeSessionAuthority, rememberBook);
