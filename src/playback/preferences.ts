import type { RepeatMode } from '../contracts/playback';
import type { ListeningScope } from '../listening/types';
import { validRate, validSkip } from './controls';

export interface PlaybackPreferences {
  musicRate: number;
  spokenRate: number;
  skipBackwardSeconds: number;
  skipForwardSeconds: number;
  musicRepeat: RepeatMode;
  musicShuffle: boolean;
}
export const DEFAULT_PREFERENCES: PlaybackPreferences = Object.freeze({ musicRate: 1, spokenRate: 1,
  skipBackwardSeconds: 15, skipForwardSeconds: 30, musicRepeat: 'off', musicShuffle: false });
interface PreferenceStore { read(): Promise<string | null>; write(value: string): Promise<void>; clear(): Promise<void> }
export class PlaybackPreferenceError extends Error { constructor() { super('Playback preferences could not be saved.'); } }
function identity(scope: ListeningScope | undefined): string | undefined {
  return scope && JSON.stringify([scope.origin, scope.serverId, scope.principalId, scope.libraryId, scope.deviceSessionId]);
}
function parse(value: unknown): PlaybackPreferences | undefined {
  if (!value || typeof value !== 'object') return;
  const v = value as PlaybackPreferences;
  if (!validRate(v.musicRate) || !validRate(v.spokenRate) || !validSkip(v.skipBackwardSeconds) || !validSkip(v.skipForwardSeconds)
      || !['off', 'one', 'all'].includes(v.musicRepeat) || typeof v.musicShuffle !== 'boolean') return;
  return { musicRate: v.musicRate, spokenRate: v.spokenRate, skipBackwardSeconds: v.skipBackwardSeconds,
    skipForwardSeconds: v.skipForwardSeconds, musicRepeat: v.musicRepeat, musicShuffle: v.musicShuffle };
}

/** Single durable writer; scope checks prevent an old read/write from applying to
 * a replacement listener. Explicit clear is serialized after pending writes. */
export class PlaybackPreferenceStore {
  private cached?: { scope: string; value: PlaybackPreferences };
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private readonly scope: () => ListeningScope | undefined | Promise<ListeningScope | undefined>, private readonly store: PreferenceStore) {}
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work); this.tail = result.catch(() => {}); return result;
  }
  private async capture() { return identity(await this.scope()); }
  private async check(captured: string | undefined) { if (captured !== await this.capture()) throw new PlaybackPreferenceError(); }
  private async read(captured: string): Promise<PlaybackPreferences> {
    if (this.cached?.scope === captured) return this.cached.value;
    const raw = await this.store.read();
    await this.check(captured);
    let preferences = DEFAULT_PREFERENCES;
    if (raw && raw.length <= 16384) {
      try {
        const value = JSON.parse(raw) as { version?: number; scope?: string; preferences?: unknown };
        if (value.version === 1 && value.scope === captured) preferences = parse(value.preferences) ?? DEFAULT_PREFERENCES;
      } catch { /* Use defaults for unreadable stored preferences. */ }
    }
    this.cached = { scope: captured, value: Object.freeze(preferences) };
    return this.cached.value;
  }
  load(): Promise<PlaybackPreferences> {
    const captured = this.capture(); void captured.catch(() => undefined);
    return this.enqueue(async () => { const scope = await captured; await this.check(scope); return scope ? this.read(scope) : DEFAULT_PREFERENCES; });
  }
  update(patch: Partial<PlaybackPreferences>): Promise<PlaybackPreferences> {
    const capturedScope = this.capture(); void capturedScope.catch(() => undefined);
    return this.enqueue(async () => {
      const captured = await capturedScope;
      await this.check(captured); if (!captured) throw new PlaybackPreferenceError();
      const next = parse({ ...await this.read(captured), ...patch }); if (!next) throw new PlaybackPreferenceError();
      await this.check(captured);
      this.cached = undefined;
      await this.store.write(JSON.stringify({ version: 1, scope: captured, preferences: next }));
      await this.check(captured);
      this.cached = { scope: captured, value: Object.freeze(next) };
      return this.cached.value;
    }).catch(() => { throw new PlaybackPreferenceError(); });
  }
  clear(): Promise<void> {
    return this.enqueue(() => {
      this.cached = undefined;
      return this.store.clear();
    });
  }
}
