export const MAX_POSITION_SECONDS = 31_536_000;
const MAX_POSITION_MS = MAX_POSITION_SECONDS * 1000;
/** Imported catalog duration is authoritative; publisher RSS duration is only an estimate. */
export function catalogDurationMs(seconds: number | undefined): number | undefined {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return;
  const value = Math.round(seconds * 1000);
  return Number.isSafeInteger(value) ? value : undefined;
}
export function boundedPositionMs(seconds: number, durationSeconds?: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('invalid_position');
  const value = Math.round(seconds * 1000);
  if (!Number.isSafeInteger(value)) throw new Error('invalid_position');
  return Math.min(value, catalogDurationMs(durationSeconds) ?? value, MAX_POSITION_MS);
}
/** Compatibility for a previously persisted decoder EOF overshoot, not a changed edition. */
export function resumePositionMs(positionMs: number, durationSeconds?: number): number {
  if (!Number.isSafeInteger(positionMs) || positionMs < 0 || positionMs > MAX_POSITION_MS) throw new Error('invalid_position');
  const duration = catalogDurationMs(durationSeconds);
  if (duration !== undefined && positionMs > duration + 250) throw new Error('Saved position is outside this part');
  return Math.min(positionMs, duration ?? positionMs);
}
