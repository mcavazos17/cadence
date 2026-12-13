import { MAX_PROOF_QUEUE_ITEMS } from '../playback/controller';
import type { Track } from '../session/client';

export type TimedTrack = Track & { durationMs: number };
export const MAX_MIX_MINUTES = 120;
export const MINUTE_MS = 60_000;

export function timedLibrary(tracks: readonly Track[]): TimedTrack[] {
  const ids = new Set<string>();
  const eligible: TimedTrack[] = [];
  for (const track of tracks) {
    const durationMs = Math.ceil(track.durationMs ?? 0);
    if (!track.available || !Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs > MAX_MIX_MINUTES * MINUTE_MS) continue;
    const key = track.id.trim().toLowerCase();
    if (!key || ids.has(key)) continue;
    ids.add(key);
    eligible.push(track.durationMs === durationMs ? track as TimedTrack : { ...track, durationMs });
  }
  return eligible;
}

export function budgetError(input: string, closer?: TimedTrack) {
  const minutes = Number(input);
  if (!/^\d+$/.test(input.trim()) || minutes < 1 || minutes > MAX_MIX_MINUTES) return 'Choose 1 to 120 whole minutes.';
  if (closer && minutes * MINUTE_MS < closer.durationMs) {
    return 'Your closing song needs at least ' + Math.ceil(closer.durationMs / MINUTE_MS) + ' minutes. Unpin it to choose less time.';
  }
}

// Each trial visits the catalog once. A seeded shuffle allows repeatable previews without
// a duration-sized search table or an unbounded subset search on a large library.
export function buildTimedMix(library: readonly TimedTrack[], minutes: number, seed: number, closer?: TimedTrack): TimedTrack[] {
  if (budgetError(String(minutes), closer)) return [];
  const budget = minutes * MINUTE_MS - (closer?.durationMs ?? 0);
  const slots = MAX_PROOF_QUEUE_ITEMS - (closer ? 1 : 0);
  const choices = library.filter(track => track.id !== closer?.id && track.durationMs <= budget);
  let state = (seed >>> 0) || 0x79ae23bd;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
  let best: TimedTrack[] = [];
  let bestRemaining = budget;
  for (let trial = 0; trial < 3 && bestRemaining > 0 && choices.length; trial++) {
    const picks: TimedTrack[] = [];
    let remaining = budget;
    for (let index = 0; index < choices.length && remaining && picks.length < slots; index++) {
      const swap = index + Math.floor(next() * (choices.length - index));
      const track = choices[swap]!;
      choices[swap] = choices[index]!;
      choices[index] = track;
      if (track.durationMs <= remaining) {
        picks.push(track);
        remaining -= track.durationMs;
      }
    }
    if (remaining < bestRemaining) {
      best = picks;
      bestRemaining = remaining;
    }
  }
  return closer ? [...best, closer] : best;
}

export const mixDuration = (tracks: readonly TimedTrack[]) => tracks.reduce((total, track) => total + track.durationMs, 0);

export function pinTimedCloser(library: readonly TimedTrack[], preview: readonly TimedTrack[], track: TimedTrack, minutes: number, seed: number) {
  return preview.some(song => song.id === track.id)
    ? [...preview.filter(song => song.id !== track.id), track]
    : buildTimedMix(library, minutes, seed, track);
}
