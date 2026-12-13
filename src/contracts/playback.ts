/** Credentials enter commands only; observable state contains display metadata. */
export interface QueueItem {
  id: string;
  title: string;
  artist?: string;
  albumTitle?: string;
  durationSeconds?: number;
  /** Publisher RSS estimates are display metadata, never an authoritative playback bound. */
  durationKind?: 'exact' | 'estimate';
  /** Local file only. Protected remote artwork is fetched by the session layer. */
  artworkUri?: string;
  /** Catalog track whose protected cover belongs to this exact imported audio asset. */
  artworkTrackId?: string;
  /** Exact catalog album fallback for a music track. */
  artworkAlbumId?: string;
  /** Credential-free identifiers of the exact remote audio request, for catalog format details. */
  catalogSource?: { trackId: string; assetId?: string };
  /** Protected same-server cover identity. Publisher URLs never enter the queue. */
  artworkRef?: { kind: 'tracks' | 'albums' | 'books' | 'podcast-feeds' | 'podcast-episodes'; id: string };
  /** Opaque local download key, never a file or stream URL. */
  downloadId?: string;
  bookTiming?: { firstChapter: number; starts: readonly number[]; totalChapters: number; offset?: number; duration?: number };
  mediaKind: 'music' | 'podcast' | 'audiobook';
}

export interface PlaybackSource {
  /** Offline is restricted to Cadence's private completed-file content provider on Android. */
  kind?: 'remote' | 'offline';
  uri: string;
  headers: Record<string, string>;
  expiresAt?: string;
}

export interface MediaQueueItem extends QueueItem { source: PlaybackSource }

export type RepeatMode = 'off' | 'one' | 'all';
export type SleepTimerRequest = { mode: 'off' } | { mode: 'after'; seconds: number }
  | { mode: 'chapter'; endSeconds?: number };
export interface PlaybackControls {
  rate: number;
  skipBackwardSeconds: number;
  skipForwardSeconds: number;
  repeat: RepeatMode;
  shuffle: boolean;
  sleep: { mode: 'off' | 'after' | 'chapter'; remainingSeconds?: number; targetIndex?: number; chapterEndSeconds?: number };
}
/** A new playlist starts paused with sleep disabled; only durable controls are restored. */
export type SavedQueueControls = Omit<PlaybackControls, 'sleep'>;

export interface PlaybackSnapshot {
  queue: readonly QueueItem[];
  index: number;
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';
  positionSeconds: number;
  durationSeconds: number;
  controls?: PlaybackControls;
  error?: { code: string; message: string };
}

export interface PlaybackController {
  getSnapshot(): PlaybackSnapshot;
  subscribe(listener: () => void): () => void;
  setQueue(items: readonly MediaQueueItem[], index?: number, startSeconds?: number, resumePreparedBook?: boolean, restoredControls?: SavedQueueControls): Promise<void>;
  restoreQueue(items: readonly MediaQueueItem[], index: number, position: number, controls: SavedQueueControls, stillCurrent: () => boolean): Promise<boolean>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(seconds: number): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  selectQueueItem(index: number, expectedId: string, play?: boolean, startSeconds?: number): Promise<void>;
  setRate(rate: number): Promise<void>;
  setSkipIntervals(backwardSeconds: number, forwardSeconds: number): Promise<void>;
  skipBackward(): Promise<void>;
  skipForward(): Promise<void>;
  setRepeat(mode: RepeatMode): Promise<void>;
  setShuffle(enabled: boolean): Promise<void>;
  setSleepTimer(timer: SleepTimerRequest): Promise<void>;
  stop(): Promise<void>;
}
