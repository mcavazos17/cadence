import type { AudioPlaylist } from 'expo-audio';
import type { QueueItem } from '../contracts/playback';

type LockScreenPlaylist = Pick<AudioPlaylist, 'setActiveForLockScreen' | 'updateLockScreenMetadata'>;

/** One coordinator per native playlist; progress events must not recreate its media session. */
export function createLockScreenMetadataSync(playlist: LockScreenPlaylist,
  skips = { skipBackwardSeconds: 15, skipForwardSeconds: 30 }) {
  let metadataIndex: number | undefined;

  return (index: number, item: QueueItem) => {
    if (index === metadataIndex) return;
    const metadata = {
      title: item.title, artist: item.artist, albumTitle: item.albumTitle, artworkUrl: item.artworkUri,
    };
    if (metadataIndex === undefined) {
      const spoken = item.mediaKind !== 'music';
      playlist.setActiveForLockScreen(true, metadata, {
        showNextTrack: !spoken, showPreviousTrack: !spoken,
        showSeekBackward: spoken, showSeekForward: spoken,
        seekBackwardIntervalSeconds: skips.skipBackwardSeconds, seekForwardIntervalSeconds: skips.skipForwardSeconds,
      });
    } else {
      // Expo 58.0.12 setActiveForLockScreen recreates even the same playable's
      // MediaSession. A background track transition must only update metadata.
      playlist.updateLockScreenMetadata(metadata);
    }
    metadataIndex = index;
  };
}
