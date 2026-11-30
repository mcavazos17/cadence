import type { PlaybackControls, SleepTimerRequest } from '../contracts/playback';

export const DEFAULT_CONTROLS: PlaybackControls = Object.freeze({ rate: 1, skipBackwardSeconds: 15,
  skipForwardSeconds: 30, repeat: 'off', shuffle: false, sleep: Object.freeze({ mode: 'off' }) });

export const validRate = (value: number) => Number.isFinite(value) && value >= 0.5 && value <= 2;
export function equalControls(a: PlaybackControls, b: PlaybackControls): boolean {
  return a === b || (a.rate === b.rate && a.skipBackwardSeconds === b.skipBackwardSeconds
    && a.skipForwardSeconds === b.skipForwardSeconds && a.repeat === b.repeat && a.shuffle === b.shuffle
    && a.sleep.mode === b.sleep.mode && a.sleep.remainingSeconds === b.sleep.remainingSeconds
    && a.sleep.targetIndex === b.sleep.targetIndex && a.sleep.chapterEndSeconds === b.sleep.chapterEndSeconds);
}
export const validSkip = (value: number) => Number.isInteger(value) && value >= 5 && value <= 120;
export function validSleep(timer: SleepTimerRequest): boolean {
  if (!timer || typeof timer !== 'object') return false;
  if (timer.mode === 'off') return true;
  if (timer.mode === 'after') return Number.isFinite(timer.seconds) && timer.seconds >= 1 && timer.seconds <= 43_200;
  return timer.mode === 'chapter' && (timer.endSeconds === undefined || Number.isFinite(timer.endSeconds) && timer.endSeconds > 0 && timer.endSeconds <= 604_800);
}

/** Native status is an allowlist boundary, just like display metadata. */
export function controlsFromNative(value: unknown): PlaybackControls | undefined {
  if (!value || typeof value !== 'object') return;
  const raw = value as Record<string, unknown>;
  if (typeof raw.rate !== 'number' || !validRate(raw.rate) || typeof raw.skipBackwardSeconds !== 'number' || !validSkip(raw.skipBackwardSeconds)
      || typeof raw.skipForwardSeconds !== 'number' || !validSkip(raw.skipForwardSeconds)
      || !['off', 'one', 'all'].includes(String(raw.repeat)) || typeof raw.shuffle !== 'boolean'
      || !raw.sleep || typeof raw.sleep !== 'object') return;
  const sleep = raw.sleep as Record<string, unknown>;
  if (!['off', 'after', 'chapter'].includes(String(sleep.mode))) return;
  const finite = (number: unknown) => typeof number === 'number' && Number.isFinite(number) && number >= 0 ? number : undefined;
  return Object.freeze({ rate: raw.rate, skipBackwardSeconds: raw.skipBackwardSeconds, skipForwardSeconds: raw.skipForwardSeconds,
    repeat: raw.repeat as PlaybackControls['repeat'], shuffle: raw.shuffle,
    sleep: Object.freeze({ mode: sleep.mode as PlaybackControls['sleep']['mode'], remainingSeconds: finite(sleep.remainingSeconds),
      targetIndex: Number.isInteger(sleep.targetIndex) ? finite(sleep.targetIndex) : undefined, chapterEndSeconds: finite(sleep.chapterEndSeconds) }) });
}
