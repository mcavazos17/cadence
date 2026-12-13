import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylist, type AudioPlaylistStatus } from 'expo-audio';
import { Platform } from 'react-native';
import type { MediaQueueItem, RepeatMode, SleepTimerRequest } from '../contracts/playback';
import { PlaybackCommandError, type NativePlaybackDriver, type NativePlaybackStatus } from './controller';
import { createLockScreenMetadataSync } from './lock-screen';
import { nativeSessionAuthority } from '../session/android-authority';
import { controlsFromNative } from './controls';
import { queueJournalAttach, queueJournalDetach } from '../offline/queue-journal';
import { playbackPreferences } from './preferences-native';
import { DEFAULT_PREFERENCES, type PlaybackPreferences } from './preferences';

type ControlledPlaylist = AudioPlaylist & {
  cadenceSetRate(rate: number): void;
  cadenceSetSkips(backward: number, forward: number): void;
  cadenceSkip(forward: boolean): void;
  cadenceSetRepeat(mode: RepeatMode): void;
  cadenceSetShuffle(enabled: boolean): void;
  cadenceSetSleep(mode: string, seconds: number | null, endSeconds: number | null): void;
  cadenceSetMediaKinds(kinds: string[]): void;
  cadenceSetSources(sources: { uri: string; headers: Record<string, string>; name: string }[], index: number, startMs: number): void;
  cadenceControlStatus(): unknown;
  cadenceSetPreferences(musicRate: number, spokenRate: number, backward: number, forward: number, repeat: string, shuffle: boolean): void;
};

/** The singleton service holds this driver; React components never create native players. */
export function createExpoPlaybackDriver(): NativePlaybackDriver {
  let playlist: AudioPlaylist | undefined;
  let provisional: AudioPlaylist | undefined;
  let items: readonly MediaQueueItem[] = [];
  let syncMetadata: ReturnType<typeof createLockScreenMetadataSync> | undefined;
  const listeners = new Set<(status: NativePlaybackStatus) => void>();
  let removeStatus: (() => void) | undefined;
  let revision = 0;
  function controls(): ControlledPlaylist {
    if (!playlist || typeof (playlist as ControlledPlaylist).cadenceControlStatus !== 'function'
      || typeof (playlist as ControlledPlaylist).cadenceSetPreferences !== 'function') throw new PlaybackCommandError('controls_unavailable');
    return playlist as ControlledPlaylist;
  }
  async function updatePreferences(patch: Partial<PlaybackPreferences>) {
    const player = controls(); const captured = revision;
    let value: PlaybackPreferences;
    try { value = await playbackPreferences.update(patch); }
    catch { throw new PlaybackCommandError('preferences_storage'); }
    if (captured === revision && playlist === player) {
      // Apply both rates, so a native item transition during persistence cannot
      // accidentally apply the captured book speed to the next music item.
      player.cadenceSetPreferences(value.musicRate, value.spokenRate, value.skipBackwardSeconds,
        value.skipForwardSeconds, value.musicRepeat, value.musicShuffle);
    }
  }

  function updateMetadata(index: number) {
    const item = items[index];
    if (!playlist || !item) return;
    syncMetadata?.(index, item);
  }

  return {
    renewsSourceAuthorization: !!nativeSessionAuthority,
    async initialize() {
      // iOS AVURLAsset does not expose redirect fencing through this SDK API.
      // Keep credentials out of that unverified transport until a native adapter is proven.
      if (Platform.OS !== 'android') throw new PlaybackCommandError('platform_unverified');
      // Long-form playback owns media focus. Omitting an earpiece preference leaves
      // the selected speaker, wired, Bluetooth or projected output to Android.
      await setAudioModeAsync({ shouldPlayInBackground: true, playsInSilentMode: true,
        interruptionMode: 'doNotMixPersistent', allowsBackgroundRecording: false });
    },
    async setQueue(queue, index, startSeconds = 0, restoredControls) {
      const captured = ++revision;
      let preferences: PlaybackPreferences;
      try { preferences = await playbackPreferences.load(); }
      catch { preferences = DEFAULT_PREFERENCES; }
      if (captured !== revision) return;
      // Populate the new native playlist at the saved settings before the journal
      // attaches. Restoring a checkpoint never needs to write user preferences.
      if (restoredControls) {
        preferences = { ...preferences, skipBackwardSeconds: restoredControls.skipBackwardSeconds,
          skipForwardSeconds: restoredControls.skipForwardSeconds,
          ...(queue[index]?.mediaKind === 'music' ? { musicRate: restoredControls.rate, musicRepeat: restoredControls.repeat,
            musicShuffle: restoredControls.shuffle } : { spokenRate: restoredControls.rate }) };
      }
      items = queue;
      const created = createAudioPlaylist({ sources: [], loop: 'none', updateInterval: 500 });
      let populated = false;
      playlist = created;
      syncMetadata = createLockScreenMetadataSync(created, preferences);
      const subscription = created.addListener('playlistStatusUpdate', (value: AudioPlaylistStatus) => {
        if (playlist !== created) return;
        const status = value as AudioPlaylistStatus & { error?: { httpStatus?: number }; cadenceControls?: unknown };
        if (!populated && !status.error) return;
        // Do not forward arbitrary native error strings, source URIs or headers to UI/logs.
        const safe: NativePlaybackStatus = { index: status.currentIndex,
          positionSeconds: status.currentTime, durationSeconds: status.duration,
          playing: status.playing, buffering: status.isBuffering, loaded: status.isLoaded,
          error: status.error ? { httpStatus: status.error.httpStatus } : undefined,
          controls: controlsFromNative(status.cadenceControls) };
        if (populated) updateMetadata(safe.index);
        for (const listener of listeners) listener(safe);
      });
      removeStatus = () => subscription.remove();
      // Old development binaries can still play music; control calls fail clearly.
      const controlled = created as Partial<ControlledPlaylist>;
      controlled.cadenceSetMediaKinds?.(queue.map(item => item.mediaKind));
      controlled.cadenceSetPreferences?.(preferences.musicRate, preferences.spokenRate,
        preferences.skipBackwardSeconds, preferences.skipForwardSeconds, preferences.musicRepeat, preferences.musicShuffle);
      // Subscribe before any network load, so even an immediate denial is observed.
      const sources = queue.map(item => ({ uri: item.source.uri, headers: { ...item.source.headers }, name: item.title }));
      if (controlled.cadenceSetSources) {
        controlled.cadenceSetSources(sources, index, Math.round(startSeconds * 1000));
      } else {
        for (const source of sources) {
          if (playlist !== created) return;
          created.add(source);
        }
        if (playlist !== created) return;
        if (index !== 0) created.skipTo(index);
        if (startSeconds > 0) await created.seekTo(startSeconds);
      }
      if (playlist !== created) return;
      populated = true;
      if (restoredControls) provisional = created;
      else queueJournalAttach(created, queue);
      updateMetadata(index);
    },
    confirmRestoredQueue() {
      if (playlist && provisional === playlist) {
        provisional = undefined;
        queueJournalAttach(playlist, items);
      }
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    play() { playlist?.play(); },
    pause() { playlist?.pause(); },
    async seek(seconds) { await playlist?.seekTo(seconds); },
    skipTo(index) { playlist?.skipTo(index); updateMetadata(index); },
    next() { playlist?.next(); if (playlist) updateMetadata(playlist.currentIndex); },
    previous() { playlist?.previous(); if (playlist) updateMetadata(playlist.currentIndex); },
    setRate(rate) {
      const kind = items[playlist?.currentIndex ?? 0]?.mediaKind;
      return updatePreferences(kind === 'music' ? { musicRate: rate } : { spokenRate: rate });
    },
    setSkipIntervals(backward, forward) {
      return updatePreferences({ skipBackwardSeconds: backward, skipForwardSeconds: forward });
    },
    skip(forward) { controls().cadenceSkip(forward); },
    setRepeat(mode) {
      if (items[playlist?.currentIndex ?? 0]?.mediaKind !== 'music') {
        if (mode !== 'off') throw new PlaybackCommandError('invalid_control');
        return;
      }
      return updatePreferences({ musicRepeat: mode });
    },
    setShuffle(enabled) {
      if (items[playlist?.currentIndex ?? 0]?.mediaKind !== 'music') {
        if (enabled) throw new PlaybackCommandError('invalid_control');
        return;
      }
      return updatePreferences({ musicShuffle: enabled });
    },
    setSleepTimer(timer: SleepTimerRequest) {
      controls().cadenceSetSleep(timer.mode, timer.mode === 'after' ? timer.seconds : null, timer.mode === 'chapter' ? timer.endSeconds ?? null : null);
    },
    stop() {
      revision++;
      removeStatus?.(); removeStatus = undefined;
      const previous = playlist;
      playlist = undefined; provisional = undefined; items = []; syncMetadata = undefined;
      if (previous) {
        try {
          queueJournalDetach(previous);
          previous.pause(); previous.clearLockScreenControls(); previous.clear();
        } finally {
          // Expo's destroy unregisters the playlist. Releasing its shared object also tears down the native player.
          try { previous.destroy(); } finally { previous.release(); }
        }
      }
    },
  };
}
