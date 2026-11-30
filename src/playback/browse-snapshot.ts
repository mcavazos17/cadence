import type { PlaybackSnapshot } from '../contracts/playback';

/** Music browsing needs transitions and the first advancing position for listening history.
 * Player controls read the live clock directly. Spoken progress needs every position. */
export function browseSnapshotReader(read: () => PlaybackSnapshot) {
  let last: PlaybackSnapshot | undefined;
  return () => {
    const next = read();
    if (next === last) return last;
    if (last && next.status === 'playing' && next.queue[next.index]?.mediaKind === 'music'
      && last.queue === next.queue && last.index === next.index && last.status === next.status
      && last.controls === next.controls && last.durationSeconds === next.durationSeconds
      && last.error === next.error && last.positionSeconds > 0 && next.positionSeconds > 0) return last;
    last = next;
    return next;
  };
}
