import type { SampleTrack } from './previews';
import type { PlaybackController } from '../contracts/playback';

function trackNumber(track: SampleTrack): number {
  if (!Number.isSafeInteger(track.id) || track.id <= 0) throw new Error('Invalid Deezer track.');
  return track.id;
}

export const deezerTrackUrl = (track: SampleTrack) => 'https://www.deezer.com/track/' + trackNumber(track);

export function previewEmbedUrl(track: SampleTrack, appearance: 'light' | 'dark') {
  return 'https://widget.deezer.com/widget/' + appearance + '/track/' + trackNumber(track);
}

/** Retain the catalog queue; yield immediately if the user resumes it through a media control. */
export function preparePreviewAudio(player: Pick<PlaybackController, 'getSnapshot' | 'subscribe' | 'pause'>, onResume: () => void) {
  const previous = player.getSnapshot();
  let pausedObserved = previous.status === 'idle' || previous.status === 'paused';
  const unsubscribe = player.subscribe(() => {
    const next = player.getSnapshot().status;
    if (pausedObserved && next === 'playing') onResume();
    if (next === 'paused' || next === 'idle') pausedObserved = true;
  });
  const ready = previous.queue.length && ['playing', 'loading', 'buffering'].includes(previous.status)
    ? player.pause() : Promise.resolve();
  return { ready, unsubscribe };
}
