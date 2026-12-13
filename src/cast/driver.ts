import type { MediaQueueItem, RepeatMode, SavedQueueControls } from '../contracts/playback';
import { PlaybackCommandError, type NativePlaybackDriver, type NativePlaybackStatus } from '../playback/controller';
import { DEFAULT_CONTROLS } from '../playback/controls';
import type { DownloadSources } from './download-sources';

export interface ReceiverQueue { id: string; items: { url: string; contentType: string }[] }
export interface ReceiverTrack { url: string; contentType: string; title: string; artist: string; album: string }
export interface CastBridge {
  initialize(): Promise<void>;
  end(): Promise<void>;
  load(id: string, tracks: ReceiverTrack[], index: number, pos: number, playing: boolean): Promise<void>;
  command(id: string, command: string, argument: number): Promise<void>;
  addListener(name: 'route', callback: (event: { connected: boolean; name?: string; resumeQueue?: string }) => void): unknown;
  addListener(name: 'playback', callback: (event: NativePlaybackStatus & { id: string; failed?: boolean }) => void): unknown;
}
interface GrantIssuer { createCastQueue(sources: readonly string[]): Promise<ReceiverQueue>; stopCastQueue(id: string): Promise<void> }

// Cast represents shuffle as a repeat mode. Repeat-one takes precedence when
// handing off a phone queue that had both shuffle and repeat-one enabled.
function receiverMode(repeat: RepeatMode, shuffle: boolean) {
  if (repeat === 'one') return 2;
  if (shuffle) return 3;
  return repeat === 'all' ? 1 : 0;
}

// The phone and speaker share one observable playback controller. Only the selected
// transport publishes status, and the receiver only sees project-issued asset URLs.
export function routePlayback(local: NativePlaybackDriver, cast: CastBridge, issuer: GrantIssuer, warn: (message: string) => void,
  getDownloads?: () => Promise<DownloadSources>): NativePlaybackDriver {
  let tracks: readonly MediaQueueItem[] = [];
  let state: NativePlaybackStatus = { index: 0, positionSeconds: 0, durationSeconds: 0, playing: false, loaded: false, buffering: false };
  let wanted = false;
  let connected = false;
  let grant: string | undefined;
  let remoteToLocal: number[] = [];
  let issuance = Promise.resolve();
  let generation = 0;
  let returnedQueue: string | undefined;
  let transition: Promise<void> | undefined;
  let controls = DEFAULT_CONTROLS;
  const listeners = new Set<(value: NativePlaybackStatus) => void>();
  function publish(value: NativePlaybackStatus) {
    state = value;
    for (const listener of listeners) listener(value);
  }
  local.subscribe(value => { if (!grant) publish(value); });
  cast.addListener('playback', ({ id, failed, ...next }) => {
    if (id !== grant) return;
    const localIndex = remoteToLocal[next.index];
    if (localIndex === undefined) return;
    publish({ ...next, index: localIndex, controls, error: failed ? {} : undefined });
  });
  function release(id: string) { void issuer.stopCastQueue(id).catch(() => {}); }
  function remote(command: string, argument = 0) {
    return grant ? cast.command(grant, command, argument) : Promise.resolve();
  }
  function reportCommand(error: unknown) {
    if (error) warn('The speaker did not complete that control.');
  }
  function run(command: string, argument: number, onPhone: () => void) {
    const version = generation;
    const apply = () => {
      if (generation !== version) return;
      if (grant) {
        if (command === 'previous' && remoteToLocal.indexOf(state.index) === 0 && controls.repeat !== 'all') return;
        return remote(command, argument);
      }
      onPhone();
    };
    if (transition) void transition.then(apply).catch(reportCommand);
    else { const result = apply(); if (result) void result.catch(reportCommand); }
  }
  async function transfer(index: number, pos: number, restoredControls?: SavedQueueControls) {
    const version = generation;
    const selected = tracks;
    if (!selected.length) return;
    let lease: ReceiverQueue | undefined;
    try {
      const downloads = selected.some(item => item.source.kind === 'offline') ? await getDownloads?.() : undefined;
      const urls = selected.map(item => {
        const url = new URL(item.source.uri);
        if (item.source.kind === 'offline') return downloads?.byId.get(url.pathname.slice('/media/'.length));
        return url.pathname.startsWith('/api/mobile/v1/tracks/') ? item.source.uri : undefined;
      });
      const indices = urls.flatMap((url, i) => url ? [i] : []);
      if (!indices.includes(index)) throw Error('Selected item is available only on the phone');
      const playable = indices.map(i => selected[i]!);
      // A late POST for a superseded selection must not invalidate the newer receiver queue.
      const issue = issuance.then(() => {
        if (generation !== version || !connected) return;
        if (downloads && !downloads.current()) throw Error('Download account changed');
        return issuer.createCastQueue(indices.map(i => urls[i]!));
      });
      issuance = issue.then(() => {}, () => {});
      lease = await issue;
      if (!lease) return;
      if (generation !== version || !connected) { release(lease.id); return; }
      index = state.index;
      pos = state.positionSeconds;
      const receiverIndex = indices.indexOf(index);
      if (receiverIndex < 0) throw Error('Selected item is available only on the phone');
      const media = lease.items.map((item, i) => ({ ...item, title: playable[i]!.title,
        artist: playable[i]!.artist ?? '', album: playable[i]!.albumTitle ?? '' }));
      // Keep the local queue ready until the receiver acknowledges its paused load.
      grant = lease.id;
      remoteToLocal = indices;
      local.pause();
      await cast.load(lease.id, media, receiverIndex, pos, false);
      if (generation !== version || grant !== lease.id) return;
      const mode = playable[receiverIndex]?.mediaKind === 'music' ? receiverMode(controls.repeat, controls.shuffle) : 0;
      if (mode) await remote('repeat', mode);
      if (generation !== version || grant !== lease.id) return;
      if (restoredControls && restoredControls.rate !== 1) {
        await remote('rate', restoredControls.rate);
        if (generation !== version || grant !== lease.id) return;
      }
      controls = { ...controls, repeat: mode === 2 ? 'one' : mode ? 'all' : 'off', shuffle: mode === 3 };
      local.stop();
      if (wanted) await remote('play');
    } catch {
      if (generation !== version) return;
      grant = undefined;
      if (lease) release(lease.id);
      connected = false;
      await cast.end().catch(() => {});
      if (generation !== version) return;
      local.stop();
      await local.setQueue(selected, index, pos, restoredControls);
      if (generation === version && wanted) local.play();
      warn('Could not transfer this queue. Cast needs online catalog audio, a compatible Cadence server, and a speaker that can reach it.');
    }
  }
  function trackTransition(promise: Promise<void>) {
    transition = promise;
    void promise.finally(() => { if (transition === promise) transition = undefined; }).catch(() => {});
    return promise;
  }
  cast.addListener('route', event => {
    if (!connected && event.resumeQueue && event.resumeQueue === returnedQueue) {
      returnedQueue = undefined;
      wanted = true;
      run('play', 0, () => local.play());
      return;
    }
    if (connected === event.connected) return;
    connected = event.connected;
    const version = ++generation;
    if (connected) {
      wanted = state.playing || (state.buffering && wanted);
      controls = { ...DEFAULT_CONTROLS, repeat: state.controls?.repeat ?? 'off', shuffle: state.controls?.shuffle ?? false,
        skipBackwardSeconds: state.controls?.skipBackwardSeconds ?? DEFAULT_CONTROLS.skipBackwardSeconds,
        skipForwardSeconds: state.controls?.skipForwardSeconds ?? DEFAULT_CONTROLS.skipForwardSeconds };
      void trackTransition(transfer(state.index, state.positionSeconds)).catch(reportCommand);
    } else if (grant) {
      const id = grant;
      returnedQueue = id;
      const { index, positionSeconds } = state;
      grant = undefined;
      release(id);
      // A lost wireless connection can leave a speaker playing buffered audio.
      // Prepare the same position on the phone and let the listener choose Play.
      wanted = false;
      local.stop();
      if (tracks.length) {
        const prepare = Promise.resolve(local.setQueue(tracks, index, positionSeconds)).then(() => {
          if (version === generation) local.pause();
        });
        void trackTransition(prepare).catch(reportCommand);
      }
    }
  });
  return {
    ...local,
    async initialize() {
      await local.initialize();
      await cast.initialize().catch(() => {});
    },
    async setQueue(queue, index, pos = 0, restoredControls) {
      tracks = queue;
      if (restoredControls) {
        wanted = false;
        controls = { ...restoredControls, sleep: { mode: 'off' } };
      }
      state = { ...state, index, positionSeconds: pos, durationSeconds: queue[index]?.durationSeconds ?? 0, playing: false };
      if (connected) await trackTransition(transfer(index, pos, restoredControls));
      else await local.setQueue(queue, index, pos, restoredControls);
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    play() { wanted = true; run('play', 0, () => local.play()); },
    pause() { wanted = false; run('pause', 0, () => local.pause()); },
    async seek(seconds) { await transition; if (grant) await remote('seek', seconds); else await local.seek(seconds); },
    async skipTo(index) {
      const version = generation;
      if (transition) await transition;
      if (version !== generation) throw new PlaybackCommandError('invalid_control');
      if (!grant) return local.skipTo(index);
      const receiverIndex = remoteToLocal.indexOf(index);
      if (receiverIndex < 0) throw new PlaybackCommandError('invalid_control');
      const selected = grant;
      try { await remote('index', receiverIndex); }
      catch { throw new PlaybackCommandError('invalid_control'); }
      if (version !== generation || grant !== selected) throw new PlaybackCommandError('invalid_control');
    },
    next() { run('next', 0, () => local.next()); },
    previous() { run('previous', 0, () => local.previous()); },
    skip(forward) {
      if (!grant) { local.skip(forward); return; }
      const seconds = state.positionSeconds + (forward ? controls.skipForwardSeconds : -controls.skipBackwardSeconds);
      void remote('seek', Math.max(0, seconds)).catch(reportCommand);
    },
    async setRate(rate) {
      if (!grant) return local.setRate(rate);
      await remote('rate', rate); controls = { ...controls, rate }; publish({ ...state, controls });
    },
    async setRepeat(repeat) {
      const version = generation;
      await transition;
      if (version !== generation) return;
      if (!grant) return local.setRepeat(repeat);
      const selected = grant;
      await remote('repeat', receiverMode(repeat, false));
      if (selected !== grant || version !== generation) return;
      controls = { ...controls, repeat, shuffle: false }; publish({ ...state, controls });
    },
    async setShuffle(shuffle) {
      const version = generation;
      await transition;
      if (version !== generation) return;
      if (!grant) return local.setShuffle(shuffle);
      const selected = grant;
      await remote('repeat', shuffle ? 3 : 0);
      if (selected !== grant || version !== generation) return;
      controls = { ...controls, shuffle, repeat: shuffle ? 'all' : 'off' }; publish({ ...state, controls });
    },
    setSkipIntervals(backward, forward) {
      if (!grant) return local.setSkipIntervals(backward, forward);
      controls = { ...controls, skipBackwardSeconds: backward, skipForwardSeconds: forward }; publish({ ...state, controls });
    },
    setSleepTimer(timer) {
      if (grant) throw new PlaybackCommandError('controls_unavailable');
      local.setSleepTimer(timer);
    },
    stop() {
      generation++;
      returnedQueue = undefined;
      transition = undefined;
      wanted = false;
      tracks = [];
      if (grant) {
        const id = grant;
        grant = undefined;
        void cast.command(id, 'stop', 0).catch(() => {});
        release(id);
      }
      local.stop();
    },
  };
}
