import * as SecureStore from 'expo-secure-store';
import { readQueueScope } from '../offline/queue-journal';
import { PlaybackPreferenceStore } from './preferences';

const key = 'cadence.playback-preferences.v1';
const options: SecureStore.SecureStoreOptions = {
  keychainService: 'com.cadence.mobile.playback.v1',
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
export const playbackPreferences = new PlaybackPreferenceStore(readQueueScope, {
  read: () => SecureStore.getItemAsync(key, options),
  write: value => SecureStore.setItemAsync(key, value, options),
  clear: () => SecureStore.deleteItemAsync(key, options),
});
/** Explicit sign-out/account replacement only; ordinary player stop retains settings. */
export const clearPlaybackPreferences = () => playbackPreferences.clear();
