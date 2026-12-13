import type {
  MediaQueueItem,
  PlaybackController,
  PlaybackSnapshot,
  QueueItem,
  PlaybackControls,
  SavedQueueControls,
  RepeatMode,
  SleepTimerRequest,
} from '../contracts/playback';
import { controlsFromNative, DEFAULT_CONTROLS, equalControls, validRate, validSkip, validSleep } from './controls';
import { MAX_POSITION_SECONDS } from '../listening/position';

export interface NativePlaybackStatus {
  index: number;
  positionSeconds: number;
  durationSeconds: number;
  playing: boolean;
  buffering: boolean;
  loaded: boolean;
  controls?: PlaybackControls;
  error?: { httpStatus?: number };
}

/** Implementations own exactly one player; credentials never enter observer state. */
export interface NativePlaybackDriver {
  /** True only when the driver obtains current authorization natively for every network open. */
  readonly renewsSourceAuthorization?: boolean;
  initialize(): Promise<void>;
  setQueue(items: readonly MediaQueueItem[], index: number, startSeconds?: number, restoredControls?: SavedQueueControls): void | Promise<void>;
  confirmRestoredQueue?(): void;
  subscribe(listener: (status: NativePlaybackStatus) => void): () => void;
  play(): void;
  pause(): void;
  seek(seconds: number): Promise<void>;
  skipTo(index: number): void | Promise<void>;
  next(): void;
  previous(): void;
  setRate(rate: number): void | Promise<void>;
  setSkipIntervals(backward: number, forward: number): void | Promise<void>;
  skip(forward: boolean): void;
  setRepeat(mode: RepeatMode): void | Promise<void>;
  setShuffle(enabled: boolean): void | Promise<void>;
  setSleepTimer(timer: SleepTimerRequest): void;
  stop(): void;
}

export const MAX_PROOF_QUEUE_ITEMS = 100;
const RESTORE_READY_TIMEOUT_MS = 30_000;
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const musicStreamPath = new RegExp(`^/api/mobile/v1/tracks/${UUID}/stream$`);
const podcastStreamPath = new RegExp(`^/api/mobile/v1/podcasts/episodes/${UUID}/stream$`);
const assetId = new RegExp(`^${UUID}$`);
const EMPTY: PlaybackSnapshot = Object.freeze({
  queue: Object.freeze([]), index: 0, status: 'idle', positionSeconds: 0, durationSeconds: 0,
  controls: DEFAULT_CONTROLS,
});
const messages: Record<string, string> = {
  invalid_source: 'This item does not have a supported, secure playback source.',
  queue_limit: 'Queues can contain up to 100 tracks.',
  reauth_required: 'This playback session expired. Reconnect before listening again.',
  access_denied: 'This device no longer has permission to play this item.',
  redirect_rejected: 'The server redirected the audio request. Check its direct HTTPS address.',
  native_error: 'Audio could not be played. Check the connection and try the item again.',
  platform_unverified: 'Authenticated playback on this platform awaits native security verification.',
  invalid_control: 'Choose a supported playback setting.',
  controls_unavailable: 'Update this app build to use these playback controls.',
  preferences_storage: 'Playback settings could not be read or saved. Try again.',
};

export class PlaybackCommandError extends Error {
  constructor(readonly code: string) {
    super(messages[code] ?? messages.native_error);
    this.name = 'PlaybackCommandError';
  }
}

function displayItem(item: MediaQueueItem): QueueItem {
  // Explicit allowlist: spreading the command would expose bearer headers to the UI.
  const url = item.mediaKind === 'music' && item.source.kind !== 'offline' ? new URL(item.source.uri) : undefined;
  const local = item.source.kind === 'offline' && item.mediaKind === 'music' && item.catalogSource;
  const catalogSource = url && musicStreamPath.test(url.pathname)
    ? { trackId: url.pathname.split('/').at(-2)!, assetId: url.searchParams.get('asset') ?? undefined }
    : local && local.trackId === item.id && local.assetId && assetId.test(local.assetId)
      ? { trackId: item.id, assetId: local.assetId } : undefined;
  return Object.freeze({ id: item.id, title: item.title, artist: item.artist,
    ...(item.source.kind === 'offline' ? { downloadId: new URL(item.source.uri).pathname.slice('/media/'.length) } : {}),
    ...(item.bookTiming ? { bookTiming: Object.freeze({ firstChapter: item.bookTiming.firstChapter, starts: Object.freeze([...item.bookTiming.starts]),
      totalChapters: item.bookTiming.totalChapters, offset: item.bookTiming.offset, duration: item.bookTiming.duration }) } : {}),
    ...(catalogSource ? { catalogSource: Object.freeze(catalogSource) } : {}),
    ...(catalogSource && item.artworkAlbumId ? { artworkAlbumId: item.artworkAlbumId } : {}),
    albumTitle: item.albumTitle, durationSeconds: item.durationSeconds, durationKind: item.durationKind,
    artworkUri: item.artworkUri, artworkTrackId: item.artworkTrackId,
    artworkRef: item.artworkRef && Object.freeze({ kind: item.artworkRef.kind, id: item.artworkRef.id }), mediaKind: item.mediaKind });
}

function finiteTime(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(value, MAX_POSITION_SECONDS)) : 0;
}

function copyAndValidate(items: readonly MediaQueueItem[], now: number): MediaQueueItem[] {
  if (items.length > MAX_PROOF_QUEUE_ITEMS) throw new PlaybackCommandError('queue_limit');
  let origin: string | undefined;
  return items.map(item => {
    try {
      const url = new URL(item.source.uri);
      if (item.artworkAlbumId && !assetId.test(item.artworkAlbumId)) throw new PlaybackCommandError('invalid_source');
      if (item.artworkRef && (!['tracks', 'albums', 'books', 'podcast-feeds', 'podcast-episodes'].includes(item.artworkRef.kind) ||
        !assetId.test(item.artworkRef.id))) throw new PlaybackCommandError('invalid_source');
      if (!item.id || !item.title || !['music', 'podcast', 'audiobook'].includes(item.mediaKind) ||
        item.durationKind !== undefined && !['exact', 'estimate'].includes(item.durationKind)) {
        throw new PlaybackCommandError('invalid_source');
      }
      if (item.source.kind === 'offline') {
        if (url.protocol !== 'content:' || !/^[a-zA-Z0-9_.]+\.offline$/.test(url.hostname) ||
          !/^\/media\/[0-9a-f]{64}$/.test(url.pathname) || url.username || url.password || url.search || url.hash ||
          Object.keys(item.source.headers).length !== 0 || item.artworkUri) {
          throw new PlaybackCommandError('invalid_source');
        }
        // Native code additionally requires the exact current application ID and account scope.
        return { ...displayItem(item), source: { kind: 'offline', uri: url.toString(), headers: {} } };
      }
      if (item.source.kind && item.source.kind !== 'remote') throw new PlaybackCommandError('invalid_source');
      if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
          (origin && origin !== url.origin) ||
          (!musicStreamPath.test(url.pathname) && !(item.mediaKind === 'podcast' && podcastStreamPath.test(url.pathname)))) {
        throw new PlaybackCommandError('invalid_source');
      }
      const query = [...url.searchParams.entries()];
      if ((podcastStreamPath.test(url.pathname) && query.length > 0) || query.length > 1 || query.some(([key, value]) => key !== 'asset' || !assetId.test(value))) {
        throw new PlaybackCommandError('invalid_source');
      }
      origin = url.origin;
      const entries = Object.entries(item.source.headers);
      if (entries.filter(([key]) => key.toLowerCase() === 'authorization').length !== 1 ||
          !entries.some(([key, value]) => key.toLowerCase() === 'authorization' && /^Bearer \S+$/.test(value)) ||
          entries.some(([key, value]) => !['authorization', 'accept'].includes(key.toLowerCase()) || /[\r\n]/.test(value))) {
        throw new PlaybackCommandError('invalid_source');
      }
      if (item.artworkUri) {
        const art = new URL(item.artworkUri);
        if (art.protocol !== 'file:' || art.hostname || art.search || art.hash) {
          throw new PlaybackCommandError('invalid_source');
        }
      }
      if (!item.source.expiresAt || !Number.isFinite(Date.parse(item.source.expiresAt))) {
        throw new PlaybackCommandError('invalid_source');
      }
      if (Date.parse(item.source.expiresAt) <= now) throw new PlaybackCommandError('reauth_required');
      return { ...displayItem(podcastStreamPath.test(url.pathname) ? { ...item, durationKind: 'estimate' } : item), source: { ...item.source, headers: { ...item.source.headers } } };
    } catch (error) {
      if (error instanceof PlaybackCommandError) throw error;
      throw new PlaybackCommandError('invalid_source');
    }
  });
}

/** Pure coordinator with injected native driver for meaningful lifecycle/security tests. */
export function createPlaybackController(
  driver: NativePlaybackDriver,
  now: () => number = Date.now,
): PlaybackController & { removeServerTrack(id: string, kind?: 'music' | 'audiobook', partIds?: readonly string[]): Promise<boolean> } {
  let snapshot = EMPTY;
  let privateQueue: MediaQueueItem[] = [];
  let initialized: Promise<void> | undefined;
  let revision = 0;
  let commandTail = Promise.resolve();
  let terminal = false;
  const listeners = new Set<() => void>();

  const publish = (next: PlaybackSnapshot) => {
    snapshot = Object.freeze(next);
    for (const listener of listeners) listener();
  };
  const fail = (code: string) => {
    terminal = true;
    privateQueue = [];
    // Release sources and OS controls on auth/native error. No automatic retry loop.
    try { driver.stop(); } catch { /* Report only the original sanitized error. */ }
    publish({ ...snapshot, status: 'error', error: { code, message: messages[code] ?? messages.native_error! } });
  };
  const ensureValid = (index = snapshot.index) => {
    if (terminal) throw new PlaybackCommandError(snapshot.error?.code ?? 'native_error');
    const source = privateQueue[index]?.source;
    if (source && source.kind !== 'offline' && !driver.renewsSourceAuthorization && Date.parse(source.expiresAt!) <= now()) {
      throw new PlaybackCommandError('reauth_required');
    }
  };
  const execute = (action: () => Promise<void> | void) => {
    const commandRevision = revision;
    const result = commandTail.then(() => {
      if (commandRevision !== revision) return;
      return action();
    }).catch(error => {
      // A late native rejection after logout or replacement cannot poison the new state.
      if (commandRevision !== revision) return;
      const code = error instanceof PlaybackCommandError ? error.code : 'native_error';
      if (code === 'invalid_control' || code === 'controls_unavailable' || code === 'preferences_storage') throw new PlaybackCommandError(code);
      fail(code);
      throw new PlaybackCommandError(code);
    });
    commandTail = result.catch(() => {});
    return result;
  };

  driver.subscribe(status => {
    if (terminal || privateQueue.length === 0) return;
    const index = Number.isInteger(status.index) && status.index >= 0 && status.index < privateQueue.length
      ? status.index : snapshot.index;
    try { ensureValid(index); } catch { fail('reauth_required'); return; }
    if (status.error) {
      const code = status.error.httpStatus === 401 ? 'reauth_required'
        : status.error.httpStatus === 403 ? 'access_denied'
        : status.error.httpStatus && status.error.httpStatus >= 300 && status.error.httpStatus < 400
          ? 'redirect_rejected' : 'native_error';
      fail(code);
      return;
    }
    const nextStatus = status.buffering ? 'buffering' : status.playing ? 'playing' : status.loaded ? 'paused' : 'loading';
    const positionSeconds = finiteTime(status.positionSeconds);
    const durationSeconds = finiteTime(status.durationSeconds > 0 ? status.durationSeconds
      : privateQueue[index]?.durationKind === 'estimate' ? 0 : privateQueue[index]?.durationSeconds || 0);
    const previous = snapshot.controls ?? DEFAULT_CONTROLS;
    const incoming = controlsFromNative(status.controls);
    const controls = incoming && !equalControls(incoming, previous) ? incoming : previous;
    if (snapshot.index === index && snapshot.status === nextStatus && snapshot.positionSeconds === positionSeconds &&
      snapshot.durationSeconds === durationSeconds && controls === snapshot.controls) return;
    publish({ queue: snapshot.queue, index, status: nextStatus, positionSeconds, durationSeconds, controls });
  });

  return {
    getSnapshot: () => snapshot,
    async removeServerTrack(id: string, kind: 'music' | 'audiobook' = 'music', partIds: readonly string[] = []) {
      const matches = (item: QueueItem) => item.mediaKind === kind && !item.downloadId && (kind === 'music'
        ? (item.catalogSource?.trackId ?? item.id).toLowerCase() === id.toLowerCase()
        : item.artworkRef?.kind === 'books' ? item.artworkRef.id.toLowerCase() === id.toLowerCase() : partIds.includes(item.id));
      if (!snapshot.queue.some(matches)) return false;
      const kept = privateQueue.filter((_, index) => !matches(snapshot.queue[index]!));
      if (!kept.length) { await this.stop(); return true; }
      const index = Math.min(kept.length - 1, snapshot.queue.slice(0, snapshot.index).filter(item => !matches(item)).length);
      const start = matches(snapshot.queue[snapshot.index]!) ? 0 : snapshot.positionSeconds;
      const playing = snapshot.status === 'playing';
      const replacement = this.setQueue(kept, index, start);
      // Queue resume now so a later pause or replacement still wins.
      if (playing) await Promise.all([replacement, this.play()]);
      else await replacement;
      return false;
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async restoreQueue(items, index, position, controls, stillCurrent) {
      if (!stillCurrent() || snapshot.queue.length) return false;
      const installed = this.setQueue(items, index, position, false, controls);
      const requestedRevision = revision;
      const owns = () => requestedRevision === revision && stillCurrent();
      try {
        await installed;
        if (!owns()) return false;
        // ExoPlayer.prepare() returns before the decoder opens the source. Wait
        // outside the command lane so a new queue can supersede a slow startup.
        const ready = await new Promise<boolean>((resolve, reject) => {
          const finish = (error?: PlaybackCommandError) => {
            clearTimeout(timeout);
            listeners.delete(inspect);
            if (!owns()) resolve(false);
            else if (error) reject(error);
            else resolve(true);
          };
          const inspect = () => {
            if (!owns()) finish();
            else if (snapshot.status === 'error') finish(new PlaybackCommandError(snapshot.error?.code ?? 'native_error'));
            else if (snapshot.status === 'paused' || snapshot.status === 'playing') finish();
          };
          const timeout = setTimeout(() => finish(new PlaybackCommandError('native_error')), RESTORE_READY_TIMEOUT_MS);
          listeners.add(inspect);
          inspect();
        });
        if (!ready || !owns()) return false;
        // RSS duration starts as a publisher estimate. Clamp only after a real
        // decoder duration is available for the same selected item.
        if (snapshot.index === index && items[index]?.durationKind === 'estimate' &&
            snapshot.durationSeconds > 0 && position > snapshot.durationSeconds) await this.seek(snapshot.durationSeconds);
        if (!owns()) return false;
        if (snapshot.status === 'error') throw new PlaybackCommandError(snapshot.error?.code ?? 'native_error');
        driver.confirmRestoredQueue?.();
        return true;
      } catch (error) {
        if (!owns()) return false;
        await this.stop();
        throw error;
      }
    },
    setQueue(items, index = 0, startSeconds = 0, resumePreparedBook = false, restoredControls) {
      const requestedRevision = ++revision;
      return execute(async () => {
        if (requestedRevision !== revision) return;
        const copied = copyAndValidate(items, now());
        const controls = restoredControls ? controlsFromNative({ ...restoredControls, sleep: { mode: 'off' } }) : DEFAULT_CONTROLS;
        if (!controls) throw new PlaybackCommandError('invalid_control');
        if (!Number.isInteger(index) || index < 0 || (copied.length > 0 && index >= copied.length) ||
          !Number.isFinite(startSeconds) || startSeconds < 0 || startSeconds > MAX_POSITION_SECONDS) {
          throw new PlaybackCommandError('invalid_source');
        }
        // A restored single-file book may have just parsed a multi-megabyte MP4 sample table.
        // Keep that native player only when the requested part and its authorization match.
        const selected = copied[0];
        const previous = privateQueue[0];
        if (resumePreparedBook && !terminal && copied.length === 1 && privateQueue.length === 1 &&
          selected?.mediaKind === 'audiobook' && previous?.mediaKind === 'audiobook' &&
          previous.id === selected.id && previous.source.uri === selected.source.uri &&
          selected.source.kind !== 'offline' && previous.source.expiresAt === selected.source.expiresAt &&
          JSON.stringify(previous.source.headers) === JSON.stringify(selected.source.headers) &&
          snapshot.status !== 'error') {
          if (Math.abs(snapshot.positionSeconds - startSeconds) > 0.5) await driver.seek(startSeconds);
          if (requestedRevision !== revision) return;
          privateQueue = copied;
          publish({ ...snapshot, queue: Object.freeze(copied.map(displayItem)) });
          return;
        }
        terminal = true;
        driver.stop();
        privateQueue = [];
        if (!copied.length) { terminal = false; publish(EMPTY); return; }
        initialized ??= driver.initialize().catch(error => { initialized = undefined; throw error; });
        await initialized;
        // Logout/stop or a newer selection during asynchronous setup wins.
        if (requestedRevision !== revision) return;
        privateQueue = copied;
        terminal = false;
        publish({ queue: Object.freeze(copied.map(displayItem)), index, status: 'loading', positionSeconds: startSeconds,
          durationSeconds: copied[index]!.durationKind === 'estimate' ? 0 : copied[index]!.durationSeconds ?? 0, controls });
        await driver.setQueue(copied, index, startSeconds, restoredControls);
      });
    },
    play: () => execute(() => { ensureValid(); if (privateQueue.length) driver.play(); }),
    selectQueueItem: (index, expectedId, play = true, startSeconds) => execute(async () => {
      if (!Number.isInteger(index) || !privateQueue[index] || privateQueue[index]!.id !== expectedId) {
        throw new PlaybackCommandError('invalid_control');
      }
      ensureValid(index);
      if (startSeconds !== undefined && (!Number.isFinite(startSeconds) || startSeconds < 0 || startSeconds > MAX_POSITION_SECONDS)) {
        throw new PlaybackCommandError('invalid_control');
      }
      const requestedRevision = revision;
      if (!play) driver.pause();
      if (index !== snapshot.index) await driver.skipTo(index);
      if (requestedRevision !== revision) return;
      if (startSeconds !== undefined) await driver.seek(startSeconds);
      if (play && requestedRevision === revision) driver.play();
    }),
    pause: () => execute(() => { if (privateQueue.length) driver.pause(); }),
    seek: seconds => execute(async () => {
      ensureValid();
      if (!Number.isFinite(seconds)) throw new PlaybackCommandError('invalid_source');
      if (!privateQueue.length) return;
      const target = Math.max(0, Math.min(seconds, snapshot.durationSeconds > 0 ? snapshot.durationSeconds : MAX_POSITION_SECONDS));
      await driver.seek(target);
    }),
    next: () => execute(() => {
      ensureValid();
      if (!driver.renewsSourceAuthorization) privateQueue.forEach((_, index) => ensureValid(index));
      if (privateQueue.length) driver.next();
    }),
    previous: () => execute(() => {
      ensureValid();
      if (!driver.renewsSourceAuthorization) privateQueue.forEach((_, index) => ensureValid(index));
      if (privateQueue.length) driver.previous();
    }),
    setRate: value => execute(() => {
      if (!validRate(value)) throw new PlaybackCommandError('invalid_control');
      ensureValid(); if (privateQueue.length) return driver.setRate(value);
    }),
    setSkipIntervals: (backward, forward) => execute(() => {
      if (!validSkip(backward) || !validSkip(forward)) throw new PlaybackCommandError('invalid_control');
      ensureValid(); if (privateQueue.length) return driver.setSkipIntervals(backward, forward);
    }),
    skipBackward: () => execute(() => { ensureValid(); if (privateQueue.length) driver.skip(false); }),
    skipForward: () => execute(() => { ensureValid(); if (privateQueue.length) driver.skip(true); }),
    setRepeat: mode => execute(() => {
      if (!['off', 'one', 'all'].includes(mode)) throw new PlaybackCommandError('invalid_control');
      ensureValid(); if (privateQueue.length) return driver.setRepeat(mode);
    }),
    setShuffle: enabled => execute(() => {
      if (typeof enabled !== 'boolean') throw new PlaybackCommandError('invalid_control');
      ensureValid(); if (privateQueue.length) return driver.setShuffle(enabled);
    }),
    setSleepTimer: timer => execute(() => {
      if (!validSleep(timer) || timer.mode === 'chapter' && timer.endSeconds !== undefined
          && (timer.endSeconds <= snapshot.positionSeconds || snapshot.durationSeconds > 0 && timer.endSeconds > snapshot.durationSeconds)) {
        throw new PlaybackCommandError('invalid_control');
      }
      ensureValid(); if (privateQueue.length) driver.setSleepTimer(timer);
    }),
    stop() {
      // Invalidate pending setQueue before it can revive credentials after logout.
      revision++;
      terminal = true;
      privateQueue = [];
      try { driver.stop(); } catch { /* Credentials are cleared even if native cleanup fails. */ }
      terminal = false;
      publish(EMPTY);
      return Promise.resolve();
    },
  };
}
