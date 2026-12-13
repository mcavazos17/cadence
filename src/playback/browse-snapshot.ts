import type { PlaybackSnapshot } from '../contracts/playback';

/** The shell observes transport changes and the first advancing position for history.
 * Player controls and the listening recorder subscribe directly to the live clock. */
export function browseSnapshotReader(read: () => PlaybackSnapshot) {
  let last: PlaybackSnapshot | undefined;
  return () => {
    const next = read();
    if (next === last) return last;
    if (last && next.status === 'playing'
      && last.queue === next.queue && last.index === next.index && last.status === next.status
      && last.controls === next.controls && last.durationSeconds === next.durationSeconds
      && last.error === next.error && last.positionSeconds > 0 && next.positionSeconds > 0) return last;
    last = next;
    return next;
  };
}
