import { readVideoPage, videoQuery, type VideoMode } from '../discovery/music-sources';
import type { MediaQueueItem, QueueItem } from '../contracts/playback';
import { bookTimings } from '../listening/book-timeline';
import type { NativeSessionAuthority } from './authority';
import { youtubeVideoId } from '../music-requests/youtube';
import { recordingReviews, RECORDING_REVIEW_CAPABILITY, RECORDING_REVIEW_PATH } from './liked-review';
import { intelligence, INTELLIGENCE_CAPABILITY, type IntelligenceApi } from './intelligence';
import { discoveryRediscovery, HISTORY_PROFILE_CAPABILITY } from './discovery-wire';
import { SpokenPartUnavailable, type SpokenSelection } from './spoken';
import { readArtworkCredit, type ArtworkCredit } from '../artwork/credit';
import { DISCOVERY_CAPABILITY, DISCOVERY_PAGE_SIZE, MAX_DISCOVERY_PAGE_SIZE, MOOD_CAPABILITY, discoveryAcquisition, discoveryMood, discoveryPage, discoveryPlaylist, discoverySlot, discoverySuggestions, discoverySummary, discoveryWeek, moodIds, savedTracksId, validPlaylistId, type MixMood, type PlayableDiscoveryTrack } from './discovery-wire';
import { parseAlbumReview, parseRequestOptions, parseCandidatePage, parseCandidateItems, parseRequestPage, parseMusicRequest, validProvider, validKind } from '../music-requests/wire';
import { AudiobookRequestsClient } from '../audiobook-requests/client';
import { admissionProblem } from '../music-requests/submission';
import { albumReviewActions, ALBUM_REVIEW_CAPABILITY, validReviewTracks, type AlbumReviewAction, type CandidatePage, type MusicRequest, type RequestKind, type RequestOptions, type RequestPage, type RequestProvider } from '../music-requests/types';
import { uuid, label, count, parsePage, parseId, parseSummary, parsePlaylist, validPlaylistEdit, parseHistory,
  parseBookmark, validBookmarkEdit, parseDownload, type Page, type Playlist, type PlaylistSummary,
  type PlaylistEdit, type MusicHistory, type Bookmark, type BookmarkEdit, type DownloadIdentity } from './collection-wire';
import { listeningScopeKey, progressPoint, validEntity, validWrite, type ListeningScope, type ProgressEntity, type ProgressPoint,
  type ProgressResult, type ProgressWrite } from '../listening/types';

export interface Capabilities { apiVersion: number; serverId: string; name: string; capabilities: string[]; mediaTypes: string[] }
export interface TokenEnvelope {
  tokenType: 'Bearer'; accessToken: string; accessExpiresUtc: string;
  refreshToken: string; refreshExpiresUtc: string; sessionId: string;
  principalId: string; serverId: string; libraryId: string;
}
export type SavedSession = Omit<TokenEnvelope, 'tokenType' | 'accessToken' | 'accessExpiresUtc'> & { origin: string };
export interface CredentialVault { read(): Promise<SavedSession | null>; write(value: SavedSession): Promise<void>; clear(): Promise<void> }
export interface Track { id: string; title: string; artist?: string; album?: string; albumId?: string; durationMs?: number; available: boolean }
export interface TrackPage { items: Track[]; total: number; nextCursor?: string }
export type MusicDeletionEligibility = 'deletable' | 'seeding' | 'read-only' | 'unavailable';
export type FetchTransport = (url: string, init: RequestInit) => Promise<Response>;
type ArtworkResponse = { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; credit?: ArtworkCredit };
interface RequestContext { origin?: string; generation: number }

const messages: Record<string, string> = {
  music_deletion_denied: 'Enable music deletion for this device in Cadence Server administration.',
  torrent_seeding: 'A torrent is using the audio for seeding. Deletion is blocked.',
  book_not_deletable: 'The server could not safely delete every file in this audiobook.',
  track_not_deletable: 'The server could not safely delete this song. Check that its files are unchanged, writable, and used only by this song.',
  deletion_unavailable: 'The server could not finish deleting this item. Check your library before trying again.',
  deletion_uncertain: 'Cadence lost contact with the server. Refresh your library to check whether the item was deleted.',
  deletion_refresh_failed: 'The item is gone from the server. Refresh your library to update this device.',
  invalid_origin: 'Enter the HTTPS address of your Cadence Server without a path.',
  network: 'Cadence could not reach this server securely. Check its address and connection.',
  incompatible: 'This server does not support Cadence mobile connections yet.',
  invalid_response: 'The server returned an unexpected response.',
  identity_changed: 'This server’s identity changed. Reconnect and approve this device again.',
  approval_required: 'Approve this device again using a new code from your server.',
  access_denied: 'This device does not have permission to access that content.',
  rate_limited: 'Too many attempts. Wait a moment before trying again.',
  review_unsupported: 'Update Cadence Server to review missing Liked Songs.',
  review_not_found: 'This recording is no longer in the review queue.',
  review_conflict: 'This review changed. Check its latest status before deciding.',
  review_import_published: 'The audio is already saved. Retry approval of the original video to finish adding it to your library.',
  review_search_unavailable: 'YouTube search is unavailable. Try again or paste a video link.',
  review_rejected: 'The server could not apply that review decision.',
  shared_import_insufficient_space: 'The server needs more free space to import this file.',
  shared_youtube_unavailable: 'YouTube couldn’t provide the audio for this video. It may be private, restricted, or unavailable.',
  shared_import_tool_unavailable: 'The audio import tool is unavailable on your Cadence Server.',
  shared_import_destination_unavailable: 'The music folder on your server is unavailable. Try again when it is online.',
  shared_file_too_large: 'This video’s audio exceeds the server’s import size limit.',
  shared_audio_codec_unsupported: 'Cadence cannot import the audio format in this video.',
  shared_single_audio_stream_required: 'Cadence needs one audio stream to import this video.',
  shared_invalid_audio: 'The server could not read a playable audio track from this video.',
  shared_metadata_too_large: 'This video contains more embedded metadata than the server can import.',
  shared_import_busy: 'The server is busy importing audio. Try again in a moment.',
  shared_import_timeout: 'The audio import timed out. Tap Import audio again to retry.',
  shared_import_index_pending: 'The server saved the audio and is still indexing it. Tap Import audio again to check.',
  shared_operation_conflict: 'The server already used this import ID for different details. Check your library before trying again.',
  invalid_shared_link: 'Choose a valid YouTube video link.',
  invalid_shared_metadata: 'Use up to 200 characters per music tag and remove any line breaks.',
  youtube_import_unsupported: 'This server needs an update to import YouTube audio.',
  youtube_import_unconfirmed: 'Cadence couldn’t confirm the import. Tap Import audio again with the same details to check.',
  superseded: 'This connection is no longer active.',
  storage: 'The device could not save its secure connection. Please reconnect.',
  refresh_uncertain: 'Connection renewal was interrupted. Approve this device again to reconnect.',
  invalid_enrollment: 'That approval code was rejected or expired. Get a new code from your server.',
  progress_rejected: 'This listening update could not be accepted. Your local position is still saved.',
  collection_rejected: 'This library change could not be accepted. Refresh the list and try again.',
  collection_conflict: 'This library item changed on another device. Review the latest version before trying again.',
  library_sync_reset: 'The library changed. Cadence needs to rebuild its saved catalog.',
  request_candidate_expired: 'This music selection expired. Search again for current results.',
};
const youtubeProblems: Readonly<Record<string, number>> = {
  invalid_shared_link: 400, invalid_shared_metadata: 400, shared_import_timeout: 408, shared_operation_conflict: 409,
  shared_file_too_large: 413, shared_youtube_unavailable: 422, shared_audio_codec_unsupported: 422, shared_single_audio_stream_required: 422,
  shared_invalid_audio: 422, shared_metadata_too_large: 422,
  shared_import_busy: 429, shared_import_destination_unavailable: 503, shared_import_tool_unavailable: 503,
  shared_import_index_pending: 503, shared_import_insufficient_space: 507,
};
export class SessionError extends Error {
  constructor(readonly code: string) { super(messages[code] ?? 'The request could not be completed.'); this.name = 'SessionError'; }
}
export class CollectionConflictError extends SessionError {
  constructor(readonly current: Playlist | Bookmark | null, readonly reason: string) { super('collection_conflict'); }
}

export function normalizeOrigin(input: string): string {
  try {
    const u = new URL(input.trim());
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.pathname !== '/') throw 0;
    return u.origin;
  } catch { throw new SessionError('invalid_origin'); }
}
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SessionError('invalid_response');
  return value as Record<string, unknown>;
}
function envelope(value: unknown): TokenEnvelope {
  const v = object(value);
  for (const key of ['accessToken', 'refreshToken', 'sessionId', 'principalId', 'serverId', 'libraryId']) {
    if (typeof v[key] !== 'string' || !v[key] || (v[key] as string).length > 4096 || /[\r\n]/.test(v[key] as string)) throw new SessionError('invalid_response');
  }
  if (v.tokenType !== 'Bearer' || !Number.isFinite(Date.parse(String(v.accessExpiresUtc))) ||
      !Number.isFinite(Date.parse(String(v.refreshExpiresUtc))) || Date.parse(String(v.accessExpiresUtc)) <= Date.now()) throw new SessionError('invalid_response');
  return v as unknown as TokenEnvelope;
}
function save(origin: string, token: TokenEnvelope): SavedSession {
  return { origin, refreshToken: token.refreshToken, refreshExpiresUtc: token.refreshExpiresUtc,
    sessionId: token.sessionId, principalId: token.principalId, serverId: token.serverId, libraryId: token.libraryId };
}

/** One session and one rotation at a time. Never use global React Native fetch: the
 * injected production transport is expo/fetch, whose native redirect:error is enforced. */
export class SessionClient {
  private origin?: string;
  private server?: Capabilities;
  private saved?: SavedSession;
  private token?: TokenEnvelope;
  private reapproval?: ListeningScope;
  private reapprovalAttempt?: number;
  private readonly reapprovalListeners = new Set<() => void>();
  private generation = 0;
  private readonly pendingTrackDetails = new Map<string, Promise<unknown>>();
  private restoration?: { generation: number; promise: Promise<boolean> };
  private rotation?: Promise<TokenEnvelope>;
  private writes: Promise<void> = Promise.resolve();
  readonly recordingReviews = recordingReviews((path, init) => this.accountRequest(RECORDING_REVIEW_CAPABILITY, path, init));
  private scopedIntelligence?: { generation: number; api: IntelligenceApi };
  get intelligence(): IntelligenceApi {
    const generation = this.generation;
    if (this.scopedIntelligence?.generation !== generation) {
      // A retained button must never send a previous account's query to the next server.
      const api = intelligence((path, init) => {
        this.check(generation);
        return this.accountRequest(INTELLIGENCE_CAPABILITY, path, init);
      });
      this.scopedIntelligence = { generation, api };
    }
    return this.scopedIntelligence.api;
  }
  constructor(private readonly transport: FetchTransport, private readonly vault: CredentialVault,
    private readonly authority?: NativeSessionAuthority,
    private readonly rememberBook?: (scope: ListeningScope, id: string, raw: unknown) => Promise<void>) {}
  get serverOrigin() { return this.origin; }
  get reapprovalOrigin() { return this.reapproval?.origin; }
  readonly subscribeReapproval = (listener: () => void) => {
    this.reapprovalListeners.add(listener);
    return () => { this.reapprovalListeners.delete(listener); };
  };
  private setReapproval(scope?: ListeningScope) {
    if (listeningScopeKey(this.reapproval) === listeningScopeKey(scope)) return;
    this.reapproval = scope;
    for (const listener of this.reapprovalListeners) {
      try { listener(); } catch { /* An observer cannot roll back the session. */ }
    }
  }
  get serverName() { return this.server?.name; }
  get capabilities(): readonly string[] { return this.server?.capabilities.slice() ?? []; }
  get listeningIdentity(): ListeningScope | undefined {
    const value = this.saved;
    return value ? { origin: value.origin, serverId: value.serverId, libraryId: value.libraryId,
      principalId: value.principalId, deviceSessionId: value.sessionId } : undefined;
  }
  get isConnected() { return !!this.saved; }

  async artwork(kind: 'tracks' | 'albums' | 'artists' | 'books' | 'podcast-feeds' | 'podcast-episodes', id: string, size: 128 | 320 | 640): Promise<
    ArtworkResponse | null> {
    if (!['tracks', 'albums', 'artists', 'books', 'podcast-feeds', 'podcast-episodes'].includes(kind) || !idPattern.test(id) || ![128, 320, 640].includes(size)) {
      throw new SessionError('invalid_response');
    }
    const context = { origin: this.origin, generation: this.generation };
    const token = await this.access();
    this.check(context.generation);
    const request = async (access: string): Promise<ArtworkResponse | null> => {
      this.check(context.generation);
      if (!context.origin) throw new SessionError('approval_required');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const artworkPath = kind === 'podcast-feeds' ? 'podcasts/feeds' : kind === 'podcast-episodes' ? 'podcasts/episodes' : kind;
        const response = await this.transport(`${context.origin}/api/mobile/v1/${artworkPath}/${id}/artwork?size=${size}`, {
          method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store', signal: controller.signal,
          headers: { Accept: 'image/jpeg, image/png', Authorization: `Bearer ${access}` },
        });
        this.check(context.generation);
        if (response.redirected || (response.url && new URL(response.url).origin !== context.origin)) throw new SessionError('network');
        if (response.status === 401) throw new SessionError('approval_required');
        if (response.status === 403) throw new SessionError('access_denied');
        if (response.status === 404) { await response.body?.cancel(); return null; }
        if (!response.ok) throw new SessionError('network');
        const mime = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
        if ((mime !== 'image/jpeg' && mime !== 'image/png') ||
          Number(response.headers.get('content-length') ?? 0) > 512 * 1024 || !response.body) throw new SessionError('invalid_response');
        const reader = response.body.getReader();
        const parts: Uint8Array[] = [];
        let length = 0;
        try {
          for (;;) {
            const chunk = await reader.read();
            this.check(context.generation);
            if (chunk.done) break;
            length += chunk.value.byteLength;
            if (length > 512 * 1024) { await reader.cancel(); throw new SessionError('invalid_response'); }
            parts.push(chunk.value);
          }
        } finally { reader.releaseLock(); }
        if (!length) throw new SessionError('invalid_response');
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
        this.check(context.generation);
        return { bytes, mime, credit: readArtworkCredit(response.headers.get('Cadence-Artwork-Credit')) };
      } catch (error) { throw error instanceof SessionError ? error : new SessionError('network'); }
      finally { clearTimeout(timeout); controller.abort(); }
    };
    try { return await request(token.accessToken); }
    catch (error) {
      if (!(error instanceof SessionError) || error.code !== 'approval_required') throw error;
      this.check(context.generation);
      return request((await this.access(true, token.accessToken)).accessToken);
    }
  }

  private check(generation: number) { if (generation !== this.generation) throw new SessionError('superseded'); }
  private persist(action: () => Promise<void>): Promise<void> {
    const next = this.writes.catch(() => undefined).then(action);
    this.writes = next;
    return next;
  }
  private async request(path: string, init: RequestInit = {}, access?: string,
    context: RequestContext = { origin: this.origin, generation: this.generation }, conflict?: 'progress' | 'collection'): Promise<unknown> {
    this.check(context.generation);
    if (!context.origin) throw new SessionError('approval_required');
    const controller = new AbortController();
    const abort=()=>controller.abort();
    init.signal?.addEventListener('abort',abort);
    if (init.signal?.aborted) abort();
    // Adding a feed includes the server's first retrieval, with a 30 s publisher deadline.
    const youtubeImport = path === '/music-requests/shared/youtube';
    const deletingTrack = init.method === 'DELETE' && path.startsWith('/tracks/');
    const deletingBook = init.method === 'DELETE' && path.startsWith('/books/');
    const deletingMedia = deletingTrack || deletingBook;
    const refusedCode = deletingBook ? 'book_not_deletable' : 'track_not_deletable';
    const review = path.startsWith(RECORDING_REVIEW_PATH + '/') || path.startsWith(RECORDING_REVIEW_PATH + '?');
    const albumReview = /^\/music-requests\/[a-f0-9-]+\/review$/i.test(path);
    const approval = review && init.method === 'POST' && path.endsWith('/approve');
    const searching = review && /\/candidates(?:\?|$)/.test(path) || path.startsWith('/music-requests/shared/youtube-search?');
    // A whole book can require three 45-second torrent inventory reads during inspection.
    // Removal checks again around staging and unlinking, and hashes the book's audio files.
    const timeoutMs = deletingMedia ? 12 * 60_000 : path.endsWith('/deletion-eligibility') ? 5 * 60_000
      : youtubeImport || approval ? 13 * 60_000 : searching || path.startsWith('/intelligence/') ? 45_000 : path === '/music-requests/shared/download' ? 600000
      : path === '/podcasts/subscriptions' && init.method === 'POST' ? 45000 : 15000;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.transport(`${context.origin}/api/mobile/v1${path}`, {
        ...init, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(path.startsWith('/music-requests') ? { 'X-Cadence-Album-Provider': 'quarry', 'X-Cadence-Paged-Music': '1' } : {}),
          ...(access ? { Authorization: `Bearer ${access}` } : {}) },
      });
      this.check(context.generation);
      if (response.redirected || (response.url && new URL(response.url).origin !== context.origin)) throw new SessionError('network');
      if (response.status === 401) throw new SessionError('approval_required');
      if ((deletingMedia || path.endsWith('/deletion-eligibility')) && response.status === 403) throw new SessionError('music_deletion_denied');
      const refusedDeletion = deletingMedia && response.status === 409;
      if (refusedDeletion && !response.headers.get('content-type')?.includes('json')) throw new SessionError(refusedCode);
      if (deletingMedia && response.status === 503) throw new SessionError('deletion_unavailable');
      const missingTrack = deletingMedia && response.status === 404;
      if (missingTrack && !response.headers.get('content-type')?.includes('json')) throw new SessionError('deletion_unavailable');
      if (deletingMedia && response.ok && response.status !== 204) throw new SessionError('invalid_response');
      if (response.status === 403) throw new SessionError('access_denied');
      if ((albumReview || path.startsWith('/intelligence/reviews/')) && [404, 409].includes(response.status)) throw new SessionError('review_conflict');
      if (review && response.status === 404) throw new SessionError(path.startsWith(RECORDING_REVIEW_PATH + '?') ? 'review_unsupported' : 'review_not_found');
      const reviewConflict = review && response.status === 409;
      if (reviewConflict && !response.headers.get('content-type')?.includes('json')) throw new SessionError('review_conflict');
      if (review && (response.status === 400 || response.status === 422)) throw new SessionError('review_rejected');
      if (searching && response.status === 503) throw new SessionError('review_search_unavailable');
      if (response.status === 429 && !youtubeImport) throw new SessionError('rate_limited');
      if (response.status === 507 && (youtubeImport || approval || path === '/music-requests/shared/download')) throw new SessionError('shared_import_insufficient_space');
      if (youtubeImport && response.status === 404) throw new SessionError('youtube_import_unsupported');
      if (youtubeImport && response.status === 413) throw new SessionError('shared_file_too_large');
      if (response.status === 410 && /^\/library\/changes(?:\?|$)/.test(path)) throw new SessionError('library_sync_reset');
      if (response.status === 410 && path === '/music-requests' && init.method === 'POST') throw new SessionError('request_candidate_expired');
      // Older servers return 404 until the first saved track is imported into this virtual playlist.
      if (response.status === 404 && path.startsWith('/discovery/playlists/' + savedTracksId + '?') && !init.method) {
        await response.body?.cancel();
        return { items: [], nextOffset: null };
      }
      if (conflict && !missingTrack && [400, 404, 422].includes(response.status)) throw new SessionError(`${conflict}_rejected`);
      const checkAdmission = path === '/music-requests' && init.method === 'POST' && [404, 409, 503].includes(response.status);
      const checkYouTubeProblem = youtubeImport && !response.ok;
      if (!response.ok && !checkAdmission && !checkYouTubeProblem && !reviewConflict && !refusedDeletion && !missingTrack && !(conflict && response.status === 409)) throw new SessionError('network');
      if (response.status === 204) return null;
      if (conflict && response.status === 409 && !response.headers.get('content-type')?.includes('json')) {
        await response.body?.cancel(); return { errorCode: `${conflict}_conflict` };
      }
      if (checkYouTubeProblem && !response.headers.get('content-type')?.includes('json')) throw new SessionError('youtube_import_unconfirmed');
      const maxBytes = checkAdmission || checkYouTubeProblem || reviewConflict || missingTrack || refusedDeletion ? 4096 : 1024 * 1024;
      if (!response.headers.get('content-type')?.includes('json') || Number(response.headers.get('content-length') ?? 0) > maxBytes) throw new SessionError('invalid_response');
      if (!response.body) throw new SessionError('invalid_response');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = ''; let bytes = 0;
      try {
        for (;;) {
          const part = await reader.read();
          this.check(context.generation);
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > maxBytes) { await reader.cancel(); throw new SessionError('invalid_response'); }
          text += decoder.decode(part.value, { stream: true });
        }
        text += decoder.decode();
      } finally { reader.releaseLock(); }
      let value: unknown;
      try { value = JSON.parse(text); } catch { throw new SessionError('invalid_response'); }
      if (missingTrack) {
        const expected = deletingBook ? 'book_not_found' : 'track_not_found';
        throw new SessionError(object(value).errorCode === expected ? expected : 'deletion_unavailable');
      }
      if (refusedDeletion) throw new SessionError(object(value).errorCode === 'torrent_seeding' ? 'torrent_seeding' : refusedCode);
      if (reviewConflict) throw new SessionError(object(value).errorCode === 'recording_review_import_published' ? 'review_import_published' : 'review_conflict');
      if (checkAdmission) throw new SessionError(admissionProblem(response.status, value) ?? 'network');
      if (checkYouTubeProblem) {
        const code = object(value).errorCode;
        if (code === 'request_grant_required') throw new SessionError('access_denied');
        throw new SessionError(typeof code === 'string' && youtubeProblems[code] === response.status ? code : 'youtube_import_unconfirmed');
      }
      if (conflict && response.status === 409 && (!value || typeof value !== 'object' || !('errorCode' in value))) {
        return { errorCode: `${conflict}_conflict` };
      }
      return value;
    } catch (error) { throw error instanceof SessionError ? error : new SessionError(youtubeImport ? 'youtube_import_unconfirmed' : 'network'); }
    finally { init.signal?.removeEventListener('abort',abort); clearTimeout(timeout); controller.abort(); }
  }
  async connect(input: string): Promise<Capabilities> {
    if (this.saved || this.reapproval) throw new SessionError('superseded');
    const origin = normalizeOrigin(input);
    ++this.generation;
    this.origin = origin;
    this.token = undefined; this.server = undefined; this.rotation = undefined;
    return this.refreshCapabilities();
  }
  async refreshCapabilities(): Promise<Capabilities> {
    const generation = this.generation;
    const server = await this.readCapabilities({ origin: this.origin, generation });
    this.check(generation);
    if (this.saved && server.serverId !== this.saved.serverId) throw new SessionError('identity_changed');
    this.server = server;
    return server;
  }
  private async readCapabilities(context: RequestContext): Promise<Capabilities> {
    const raw = object(await this.request('/capabilities', {}, undefined, context));
    this.check(context.generation);
    if (raw.apiVersion !== 1 || typeof raw.serverId !== 'string' || typeof raw.name !== 'string' ||
      !Array.isArray(raw.capabilities) || !raw.capabilities.includes('device-sessions') || !Array.isArray(raw.mediaTypes)) throw new SessionError('incompatible');
    return raw as unknown as Capabilities;
  }
  async enroll(code: string, deviceName: string): Promise<void> {
    if (this.reapproval) throw new SessionError('refresh_uncertain');
    if (!this.server || !this.origin) throw new SessionError('approval_required');
    const generation = this.generation;
    const next = envelope(await this.request('/sessions/enroll', { method: 'POST', body: JSON.stringify({ code: code.trim(), deviceName: deviceName.trim() }) }));
    await this.accept(next, generation);
  }
  private async rememberUncertain(generation: number): Promise<void> {
    this.check(generation);
    let retained: ListeningScope | undefined;
    try { retained = await this.authority?.retainedScope?.(); }
    catch { this.check(generation); throw new SessionError('storage'); }
    this.check(generation);
    if (!retained) throw new SessionError('storage');
    const scope = { ...retained, origin: normalizeOrigin(retained.origin) };
    if (this.saved && listeningScopeKey(scope) !== listeningScopeKey(this.listeningIdentity)) throw new SessionError('identity_changed');
    this.origin = scope.origin;
    this.token = undefined;
    this.setReapproval(scope);
  }
  /** Replace an interrupted rotation only after explicit approval at the original server. */
  async reapprove(code: string, deviceName: string): Promise<void> {
    const retained = this.reapproval, authority = this.authority;
    if (!retained || !authority?.retainedScope || !authority.reapprove) throw new SessionError('approval_required');
    if (this.reapprovalAttempt === this.generation) throw new SessionError('superseded');
    if (!code.trim() || !deviceName.trim()) throw new SessionError('invalid_enrollment');
    const generation = ++this.generation, context = { origin: retained.origin, generation };
    this.reapprovalAttempt = generation;
    const checkOwner = async () => {
      this.check(generation);
      const scope = await authority.retainedScope!();
      this.check(generation);
      if (!scope) throw new SessionError('storage');
      if (listeningScopeKey(scope) !== listeningScopeKey(retained)) throw new SessionError('identity_changed');
    };
    try {
      const server = await this.readCapabilities(context);
      if (server.serverId !== retained.serverId) throw new SessionError('identity_changed');
      await checkOwner();
      const response = await this.request('/sessions/enroll', { method: 'POST', body: JSON.stringify({
        code: code.trim(), deviceName: deviceName.trim() }) }, undefined, context).catch(error => {
        if (error instanceof SessionError && error.code === 'approval_required') throw new SessionError('invalid_enrollment');
        throw error;
      });
      const next = envelope(response);
      if (next.serverId !== retained.serverId || next.libraryId !== retained.libraryId ||
        next.principalId !== retained.principalId || next.sessionId === retained.deviceSessionId)
        throw new SessionError('identity_changed');
      await this.persist(async () => {
        await checkOwner();
        await authority.reapprove!(retained, next);
      });
      this.check(generation);
      // An initialized Android authority owns the sole durable grant. The legacy
      // vault is never consulted for an interrupted rotation.
      this.saved = save(retained.origin, next);
      this.token = next;
      this.server = server;
      this.setReapproval(undefined);
    } catch (error) {
      this.check(generation);
      throw error instanceof SessionError ? error : new SessionError('storage');
    } finally {
      if (this.reapprovalAttempt === generation) this.reapprovalAttempt = undefined;
    }
  }
  private async accept(next: TokenEnvelope, generation: number, nativeCommitted = false) {
    this.check(generation);
    if (next.serverId !== this.server?.serverId || (this.saved &&
      (next.libraryId !== this.saved.libraryId || next.principalId !== this.saved.principalId || next.sessionId !== this.saved.sessionId))) {
      throw new SessionError('identity_changed');
    }
    const persisted = save(this.origin!, next);
    try {
      if (!nativeCommitted) await this.persist(async () => {
        this.check(generation);
        if (this.authority) {
          await this.authority.install(this.origin!, next);
          // The native initialized/tombstone marker permanently disables legacy fallback.
          await this.vault.clear();
        } else await this.vault.write(persisted);
      });
    }
    catch (error) { if (error instanceof SessionError) throw error; throw new SessionError('storage'); }
    this.check(generation);
    this.saved = persisted; this.token = next;
  }
  restore(): Promise<boolean> {
    if (this.reapproval) return Promise.reject(new SessionError('refresh_uncertain'));
    const generation = this.generation;
    if (this.restoration?.generation === generation) return this.restoration.promise;
    const promise = this.restoreSaved(generation);
    this.restoration = { generation, promise };
    void promise.finally(() => {
      if (this.restoration?.promise === promise) this.restoration = undefined;
    }).catch(() => undefined);
    return promise;
  }
  private async restoreSaved(generation: number): Promise<boolean> {
    let saved: SavedSession | null;
    let migrate = false;
    try {
      await this.writes.catch(() => undefined);
      this.check(generation);
      const native = await this.authority?.read();
      if (native?.initialized) {
        saved = native.session;
        await this.persist(async () => { this.check(generation); await this.vault.clear(); });
      } else {
        saved = await this.vault.read();
        migrate = !!saved && !!this.authority;
      }
    } catch (error) {
      if (error instanceof SessionError && error.code === 'refresh_uncertain') await this.rememberUncertain(generation);
      throw error instanceof SessionError ? error : new SessionError('storage');
    }
    this.check(generation);
    if (!saved) {
      if (this.saved) this.forgetSession();
      return false;
    }
    const origin = normalizeOrigin(saved.origin);
    const active = this.saved;
    if (active && (origin !== active.origin || saved.serverId !== active.serverId || saved.sessionId !== active.sessionId ||
      saved.libraryId !== active.libraryId || saved.principalId !== active.principalId)) {
      this.forgetSession();
      throw new SessionError('identity_changed');
    }
    // Android can recreate the root Activity while this client and native playback are still alive.
    // Verify the existing scope without starting a new connection generation.
    this.origin = origin;
    try {
      await this.refreshCapabilities();
      this.check(generation);
      if (this.server?.serverId !== saved.serverId) throw new SessionError('identity_changed');
    } catch (failure) {
      if (generation === this.generation && failure instanceof SessionError && failure.code === 'identity_changed') await this.logout(false);
      throw failure;
    }
    if (migrate) await this.persist(async () => {
      this.check(generation);
      await this.authority!.importSaved(saved!);
      await this.vault.clear();
    });
    this.check(generation);
    this.saved ??= saved;
    await this.refresh();
    this.check(generation);
    return true;
  }
  private refresh(rejectedAccessToken?: string): Promise<TokenEnvelope> {
    if (this.reapproval) return Promise.reject(new SessionError('refresh_uncertain'));
    if (this.rotation) {
      const pending = this.rotation;
      if (!rejectedAccessToken) return pending;
      return pending.then(token => {
        if (token.accessToken !== rejectedAccessToken) return token;
        if (this.rotation === pending) this.rotation = undefined;
        return this.refresh(rejectedAccessToken);
      });
    }
    if (!this.saved) return Promise.reject(new SessionError('approval_required'));
    const generation = this.generation;
    const refreshToken = this.saved.refreshToken;
    const pending = (async () => {
      try {
        const next = envelope(this.authority ? await this.authority.access(rejectedAccessToken)
          : await this.request('/sessions/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) }));
        await this.accept(next, generation, !!this.authority);
        return next;
      } catch (error) {
        if (error instanceof SessionError && error.code === 'refresh_uncertain') await this.rememberUncertain(generation);
        if (generation === this.generation && error instanceof SessionError && ['approval_required', 'identity_changed'].includes(error.code)) {
          this.saved = undefined; this.token = undefined;
          await this.persist(async () => {
            if (generation !== this.generation) return;
            await this.authority?.clear(); await this.vault.clear();
          });
        }
        throw error;
      }
    })();
    this.rotation = pending;
    void pending.finally(() => { if (this.rotation === pending) this.rotation = undefined; }).catch(() => undefined);
    return pending;
  }
  private async access(force = false, rejectedAccessToken?: string): Promise<TokenEnvelope> {
    // Native background renewal can make the JS copy stale at any time. Never rotate independently.
    if (this.authority) return this.refresh(force ? rejectedAccessToken : undefined);
    if (!force && this.token && Date.parse(this.token.accessExpiresUtc) > Date.now() + 60000) return this.token;
    return this.refresh();
  }
  /** GET-only catalog surface for typed browse/search consumers; never an arbitrary URL or mutation. */
  async requestCatalog(path: string): Promise<unknown> {
    if (!this.saved || !path.startsWith('/tracks/') || !idPattern.test(path.slice('/tracks/'.length))) return this.readCatalog(path);
    // Player facts, history, and queue restoration can need the same asset list in the same frame.
    // Keep only the in-flight request so a later read still sees grant or catalog changes.
    const key = JSON.stringify([this.generation, this.saved.sessionId, path.toLowerCase()]);
    const existing = this.pendingTrackDetails.get(key);
    if (existing) return existing;
    const pending = this.readCatalog(path);
    this.pendingTrackDetails.set(key, pending);
    try { return await pending; }
    finally { this.pendingTrackDetails.delete(key); }
  }
  async resolveTrackDetails(ids: readonly string[]): Promise<Map<string, Record<string, unknown>>> {
    this.requireCapability('track-batch-resolution');
    if (!ids.length || ids.length > 100 || !ids.every(uuid)) throw new SessionError('invalid_response');
    const wanted = new Set(ids.map(id => id.toLowerCase()));
    const raw = await this.requestCatalog('/tracks/resolve?' + [...wanted].map(id => 'id=' + id).join('&'));
    if (!Array.isArray(raw) || raw.length > wanted.size) throw new SessionError('invalid_response');
    const result = new Map<string, Record<string, unknown>>();
    for (const value of raw) {
      const row = object(value);
      if (!uuid(row.id)) throw new SessionError('invalid_response');
      const id = row.id.toLowerCase();
      if (!wanted.has(id) || result.has(id)) throw new SessionError('invalid_response');
      result.set(id, row);
    }
    return result;
  }
  private async readCatalog(path: string): Promise<unknown> {
    const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
    const typed = new RegExp(`^(?:/spoken/(?:books|shows)(?:/${uuid})?|/assets/${uuid}/identity|/tracks/${uuid}/assets/${uuid}/identity|/podcasts/(?:feeds(?:/${uuid}(?:/episodes)?)?|episodes/${uuid}))(?:\\?[^#\\r\\n]*)?$`);
    if ((!/^\/(tracks|albums|artists)(?:\/[A-Za-z0-9-]+){0,2}(?:\?[^#\r\n]*)?$/.test(path) && !typed.test(path) &&
      !/^\/library\/(?:changes|baseline)(?:\?[^#\r\n]*)?$/.test(path)) || path.length > 8192) {
      throw new SessionError('invalid_response');
    }
    const generation = this.generation;
    const context = { origin: this.origin, generation };
    const token = await this.access();
    this.check(generation);
    let result: unknown;
    try { result = await this.request(path, {}, token.accessToken, context); }
    catch (error) {
      if (!(error instanceof SessionError) || error.code !== 'approval_required') throw error;
      this.check(generation);
      result = await this.request(path, {}, (await this.access(true, token.accessToken)).accessToken, context);
    }
    this.check(generation);
    const bookId = path.startsWith('/spoken/books/') ? path.slice('/spoken/books/'.length) : undefined;
    const scope = this.listeningIdentity;
    if (this.rememberBook && bookId && idPattern.test(bookId) && scope) {
      await this.rememberBook(scope, bookId, result);
      this.check(generation);
    }
    return result;
  }
  async tracks(cursor = ''): Promise<TrackPage> {
    const generation = this.generation;
    const context = { origin: this.origin, generation };
    const path = `/tracks?cursor=${encodeURIComponent(cursor)}&take=100&available=true`;
    let raw: unknown;
    const token = await this.access();
    try { raw = await this.request(path, {}, token.accessToken, context); }
    catch (error) {
      if (!(error instanceof SessionError) || error.code !== 'approval_required') throw error;
      this.check(generation);
      raw = await this.request(path, {}, (await this.access(true, token.accessToken)).accessToken, context);
    }
    this.check(generation);
    const v = object(raw);
    if (!Array.isArray(v.items) || v.items.length > 200 || typeof v.total !== 'number' || !Number.isSafeInteger(v.total) || v.total < 0 ||
      (v.nextCursor !== undefined && (typeof v.nextCursor !== 'string' || v.nextCursor.length > 4096))) throw new SessionError('invalid_response');
    for (const item of v.items) {
      const t = object(item);
      if (typeof t.id !== 'string' || !idPattern.test(t.id) || typeof t.title !== 'string' || typeof t.available !== 'boolean') throw new SessionError('invalid_response');
      for (const key of ['artist', 'album']) if (t[key] != null && typeof t[key] !== 'string') throw new SessionError('invalid_response');
      if (t.durationMs != null && (typeof t.durationMs !== 'number' || !Number.isFinite(t.durationMs) || t.durationMs < 0)) throw new SessionError('invalid_response');
    }
    return v as unknown as TrackPage;
  }
  async queue(tracks: readonly QueueItem[]): Promise<MediaQueueItem[]> {
    const generation = this.generation;
    const token = await this.access();
    this.check(generation);
    return tracks.map(track => {
      const assetId = track.catalogSource?.assetId;
      if (!idPattern.test(track.id) || (track.catalogSource && track.catalogSource.trackId.toLowerCase() !== track.id.toLowerCase()) ||
        (assetId !== undefined && !idPattern.test(assetId))) throw new SessionError('invalid_response');
      const uri = `${this.origin}/api/mobile/v1/tracks/${track.id}/stream` + (assetId ? '?asset=' + assetId : '');
      return { ...track, source: { uri,
        headers: { Authorization: `Bearer ${token.accessToken}` }, expiresAt: token.accessExpiresUtc } };
    });
  }
  /** Resolve an imported spoken part to its exact original asset; do not substitute a duplicate. */
  async trackForAsset(assetId: string): Promise<string> {
    if (!idPattern.test(assetId)) throw new SessionError('invalid_response');
    const identity = object(await this.requestCatalog(`/assets/${assetId}/identity`));
    if (typeof identity.trackId !== 'string' || !idPattern.test(identity.trackId) || identity.assetId !== assetId) {
      throw new SessionError('invalid_response');
    }
    return identity.trackId;
  }
  async queueAsset(item: QueueItem, assetId: string, catalogTrack?: { id: string; assets: unknown }): Promise<MediaQueueItem> {
    const generation = this.generation;
    if (!idPattern.test(assetId)) throw new SessionError('invalid_response');
    // Track detail lists its exact available assets. Only older responses without
    // that list, or callers starting from an asset alone, need the identity lookup.
    let trackId: string;
    if (catalogTrack && Array.isArray(catalogTrack.assets)) {
      if (!idPattern.test(catalogTrack.id) || !catalogTrack.assets.some(asset => asset?.id === assetId && asset.available === true)) {
        throw new SessionError('invalid_response');
      }
      trackId = catalogTrack.id;
    } else {
      trackId = await this.trackForAsset(assetId);
      this.check(generation);
      if (catalogTrack && trackId !== catalogTrack.id) throw new SessionError('invalid_response');
    }
    const token = await this.access();
    this.check(generation);
    return this.exactAssetItem(item, trackId, assetId, token);
  }
  private exactAssetItem(item: QueueItem, trackId: string, assetId: string, token: TokenEnvelope): MediaQueueItem {
    return { ...item, artworkTrackId: trackId, source: { uri: `${this.origin}/api/mobile/v1/tracks/${trackId}/stream?asset=${assetId}`,
      headers: { Authorization: `Bearer ${token.accessToken}` }, expiresAt: token.accessExpiresUtc } };
  }
  async queueSpoken(selection: SpokenSelection, current: () => boolean): Promise<{ items: MediaQueueItem[]; notice?: string }> {
    const generation = this.generation;
    const { entry, mediaKind, collectionTitle, startSeconds } = selection;
    const entries = selection.parts ?? [entry];
    if (!Number.isFinite(startSeconds) || startSeconds < 0 || !entries.length || entries.length > 100 ||
      entries[0]?.id !== entry.id || entries.some(part => !idPattern.test(part.id) ||
        (part.kind !== 'part' && !(part.kind === 'episode' && !selection.parts && mediaKind === 'podcast')))) {
      throw new SessionError('invalid_response');
    }
    const gap = entries.findIndex(part => part.trackId === null);
    if (gap === 0) throw new SpokenPartUnavailable();
    const parts = gap < 0 ? entries : entries.slice(0, gap);
    const token = await this.access();
    const check = () => {
      this.check(generation);
      if (!current()) throw new SessionError('superseded');
    };
    check();
    const items: MediaQueueItem[] = [];
    const timings = bookTimings(selection);
    // Modern detail supplies every mapping in one catalog snapshot. Prior servers resolve four at a time.
    for (let offset = 0; offset < parts.length; offset += 4) {
      const batch = await Promise.all(parts.slice(offset, offset + 4).map(part => {
        const item: QueueItem = { id: part.id, title: part.title, artist: part.author || selection.collectionAuthor,
          albumTitle: collectionTitle, durationSeconds: part.durationSeconds, mediaKind, bookTiming: timings.get(part.id),
          ...(mediaKind === 'audiobook' && selection.entity?.kind === 'books' && idPattern.test(selection.entity.id)
            ? { artworkRef: { kind: 'books', id: selection.entity.id } as const } : {}) };
        if (part.kind === 'episode') return this.queuePodcastEpisode(item);
        if (part.trackId === undefined) return this.queueAsset(item, part.id);
        if (!part.trackId || !idPattern.test(part.trackId)) throw new SessionError('invalid_response');
        return this.exactAssetItem(item, part.trackId, part.id, token);
      }));
      check();
      items.push(...batch);
    }
    return { items, notice: gap < 0 ? undefined : `Playback stops before “${entries[gap]!.title}” because that part is unavailable.` };
  }
  async queuePodcastEpisode(item: QueueItem): Promise<MediaQueueItem> {
    if (item.mediaKind !== 'podcast' || !idPattern.test(item.id)) throw new SessionError('invalid_response');
    const generation = this.generation;
    const token = await this.access();
    this.check(generation);
    return { ...item, durationKind: 'estimate', artworkRef: { kind: 'podcast-episodes', id: item.id }, source: { uri: `${this.origin}/api/mobile/v1/podcasts/episodes/${item.id}/stream`,
      headers: { Authorization: `Bearer ${token.accessToken}` }, expiresAt: token.accessExpiresUtc } };
  }
  async getProgress(entity: ProgressEntity): Promise<ProgressPoint> {
    this.requireCapability('listening-progress');
    if (!validEntity(entity)) throw new SessionError('invalid_response');
    const value = await this.progressRequest(entity);
    try { return progressPoint(value); } catch { throw new SessionError('invalid_response'); }
  }
  async writeProgress(entity: ProgressEntity, write: ProgressWrite): Promise<ProgressResult> {
    this.requireCapability('listening-progress');
    if (!validEntity(entity) || !validWrite(write)) throw new SessionError('invalid_response');
    const value = object(await this.progressRequest(entity, write));
    try {
      if (value.errorCode === 'progress_conflict') return { kind: 'conflict', current: progressPoint(value.current) };
      if (value.errorCode) throw new SessionError('progress_rejected');
      return { kind: 'accepted', point: progressPoint(value) };
    } catch (error) { throw error instanceof SessionError ? error : new SessionError('invalid_response'); }
  }
  private async progressRequest(entity: ProgressEntity, write?: ProgressWrite): Promise<unknown> {
    const generation = this.generation;
    const context = { origin: this.origin, generation };
    const path = `/progress/${entity.kind}/${entity.id}`;
    const body = write ? { method: 'POST', body: JSON.stringify(write) } : {};
    const token = await this.access();
    this.check(generation);
    let value: unknown;
    try { value = await this.request(path, body, token.accessToken, context, 'progress'); }
    catch (error) {
      if (!(error instanceof SessionError) || error.code !== 'approval_required') throw error;
      this.check(generation);
      value = await this.request(path, body, (await this.access(true, token.accessToken)).accessToken, context, 'progress');
    }
    this.check(generation);
    return value;
  }
  private requireCapability(capability: string) {
    if (!this.server?.capabilities.includes(capability)) throw new SessionError('incompatible');
  }
  private parsed<T>(parser: (value: unknown) => T, value: unknown): T {
    try { return parser(value); } catch { throw new SessionError('invalid_response'); }
  }
  private async accountRequest(capability: string, path: string, init: RequestInit = {}): Promise<unknown> {
    this.requireCapability(capability);
    const context = { origin: this.origin, generation: this.generation };
    const token = await this.access();
    this.check(context.generation);
    let value: unknown;
    const conflict = capability === 'music-requests' || capability === RECORDING_REVIEW_CAPABILITY || capability === INTELLIGENCE_CAPABILITY ? undefined : 'collection';
    try { value = await this.request(path, init, token.accessToken, context, conflict); }
    catch (error) {
      if (!(error instanceof SessionError) || error.code !== 'approval_required') throw error;
      this.check(context.generation);
      value = await this.request(path, init, (await this.access(true, token.accessToken)).accessToken, context, conflict);
    }
    this.check(context.generation);
    return value;
  }
  async musicDeletionAllowed(): Promise<boolean> {
    const result = object(await this.accountRequest('music-deletion', '/music-deletion/permission'));
    if (typeof result.allowed !== 'boolean') throw new SessionError('invalid_response');
    return result.allowed;
  }
  deleteMusicTrack(id: string) { return this.deleteLibraryMedia('tracks', id); }
  deleteAudiobook(id: string) { return this.deleteLibraryMedia('books', id); }
  private async deleteLibraryMedia(kind: 'tracks' | 'books', id: string): Promise<'deleted' | 'absent'> {
    this.requireCapability('torrent-protected-deletion');
    if (!uuid(id)) throw new SessionError('invalid_response');
    this.requireCapability('music-deletion-eligibility');
    try { await this.accountRequest('music-deletion', '/' + kind + '/' + id, { method: 'DELETE' }); }
    catch (error) {
      if (error instanceof SessionError && error.code === (kind === 'books' ? 'book_not_found' : 'track_not_found')) return 'absent';
      if (error instanceof SessionError && error.code === 'network') throw new SessionError('deletion_uncertain');
      throw error;
    }
    return 'deleted';
  }
  musicDeletionEligibility(id: string) { return this.mediaDeletionEligibility('tracks', id); }
  bookDeletionEligibility(id: string) { return this.mediaDeletionEligibility('books', id); }
  private async mediaDeletionEligibility(kind: 'tracks' | 'books', id: string): Promise<MusicDeletionEligibility> {
    this.requireCapability('torrent-protected-deletion');
    this.requireCapability('music-deletion');
    if (!uuid(id)) throw new SessionError('invalid_response');
    const { status } = object(await this.accountRequest('music-deletion-eligibility', '/' + kind + '/' + id + '/deletion-eligibility'));
    if (status !== 'deletable' && status !== 'seeding' && status !== 'read-only' && status !== 'unavailable') throw new SessionError('invalid_response');
    return status;
  }
  async createCastQueue(sources: readonly string[]) {
    const origin = this.origin;
    if (!origin || sources.length < 1 || sources.length > 100) throw new SessionError('invalid_response');
    const items = sources.map(source => {
      const url = new URL(source);
      const path = url.pathname.match(/^\/api\/mobile\/v1\/tracks\/([^/]+)\/stream$/);
      const asset = url.searchParams.get('asset');
      if (url.origin !== origin || url.username || url.password || url.hash || !path || !uuid(path[1]) ||
        [...url.searchParams.keys()].some(key => key !== 'asset') || (asset !== null && !uuid(asset))) throw new SessionError('invalid_response');
      return path[1] + (asset ? '/' + asset : '');
    });
    const response = await this.accountRequest('cast-streams', '/cast/queues', { method: 'POST', body: JSON.stringify(items) });
    const result = response as { id?: unknown; items?: { ticket?: unknown; contentType?: unknown }[] } | null;
    if (!result || !uuid(result.id) || !Array.isArray(result.items) || result.items.length !== items.length)
      throw new SessionError('invalid_response');
    return { id: result.id, items: result.items.map(item => {
      if (typeof item?.ticket !== 'string' || !/^[a-f0-9]{64}$/.test(item.ticket) ||
        typeof item.contentType !== 'string' || !/^audio\/[a-z0-9.+-]+$/i.test(item.contentType)) throw new SessionError('invalid_response');
      return { url: origin + '/api/mobile/v1/cast/audio/' + item.ticket, contentType: item.contentType };
    }) };
  }
  async stopCastQueue(id: string) {
    if (!uuid(id)) throw new SessionError('invalid_response');
    await this.accountRequest('cast-streams', '/cast/queues/' + id, { method: 'DELETE' });
  }
  async resolveSharedMusic(url: string) {
    const v = await this.accountRequest('music-requests', '/music-requests/shared/resolve', { method: 'POST', body: JSON.stringify({ url }) });
    const raw = v as Record<string, unknown> | null;
    if (!raw || (raw.kind !== 'youtube' && raw.kind !== 'download') || typeof raw.title !== 'string') throw new SessionError('invalid_response');
    if (raw.kind === 'youtube' && raw.videoId != null && raw.videoId !== youtubeVideoId(url)) throw new SessionError('invalid_response');
    const status = raw.status === 'identified' || raw.status === 'ambiguous' || raw.status === 'no_match' || raw.status === 'catalog_unavailable' ? raw.status : undefined;
    return { kind: raw.kind, title: raw.title, artist: typeof raw.artist === 'string' ? raw.artist : '',
      version: typeof raw.version === 'string' ? raw.version : '', status,
      matchedCandidateId: status === 'identified' && uuid(raw.matchedCandidateId) ? raw.matchedCandidateId : undefined,
      items: this.parsed(parseCandidateItems, raw.items) };
  }
  private sharedReceipt(v: unknown) {
    const raw = v as Record<string, unknown> | null;
    if (!raw || !uuid(raw.trackId) || !uuid(raw.assetId)) throw new SessionError('invalid_response');
    return { trackId: raw.trackId, assetId: raw.assetId };
  }
  async importSharedDownload(input: { operationId: string; url: string; title: string; artist: string; album: string }) {
    const v = await this.accountRequest('music-requests', '/music-requests/shared/download', { method: 'POST', body: JSON.stringify(input) });
    return this.sharedReceipt(v);
  }
  async importYouTubeAudio(input: { operationId: string; url: string; title: string; artist: string; album: string; albumArtist?: string; trackNumber?: number }) {
    if (!uuid(input.operationId) || !youtubeVideoId(input.url)) throw new SessionError('invalid_shared_link');
    if ((input.trackNumber != null && (!Number.isInteger(input.trackNumber) || input.trackNumber < 1 || input.trackNumber > 65535)) || [input.title, input.artist, input.album, input.albumArtist ?? ''].some(value => value.length > 200 || /[\u0000-\u001f\u007f]/.test(value))) {
      throw new SessionError('invalid_shared_metadata');
    }
    const result = await this.accountRequest('music-requests', '/music-requests/shared/youtube', { method: 'POST', body: JSON.stringify(input) });
    return this.sharedReceipt(result);
  }
  async importSharedFile(input: {operationId: string; title: string; artist: string; album: string},
    send: (url: string, token: string) => Promise<{status: number; body: string}>) {
    this.requireCapability('music-requests');
    const origin = this.origin, generation = this.generation;
    if (!origin) throw new SessionError('approval_required');
    const url = origin + '/api/mobile/v1/music-requests/shared/file?' + new URLSearchParams(input).toString();
    let token = await this.access();
    this.check(generation);
    let r = await send(url, token.accessToken);
    this.check(generation);
    if (r.status === 401) {
      token = await this.access(true, token.accessToken);
      this.check(generation);
      r = await send(url, token.accessToken);
      this.check(generation);
    }
    if (r.status === 507) throw new SessionError('shared_import_insufficient_space');
    if (r.status === 413) throw new Error('This file is larger than the server upload limit.');
    if (r.status === 415 || r.status === 422) throw new Error('The server could not import an audio stream from this file.');
    if (r.status === 403) throw new SessionError('access_denied');
    if (r.status < 200 || r.status >= 300) throw new SessionError('network');
    return this.sharedReceipt(JSON.parse(r.body));
  }
  private after(after?: string): string {
    if (after !== undefined && !uuid(after)) throw new SessionError('invalid_response');
    return `?take=100${after ? `&after=${after}` : ''}`;
  }
  private conflict(value: unknown, parser?: (value: unknown) => Playlist | Bookmark): void {
    if (value && typeof value === 'object' && 'errorCode' in value) {
      const v = value as Record<string, unknown>;
      const current = v.current == null || !parser ? null : this.parsed(parser, v.current);
      throw new CollectionConflictError(current, typeof v.errorCode === 'string' ? v.errorCode : 'collection_conflict');
    }
  }
  async discoverySummary() { return this.parsed(discoverySummary, await this.accountRequest(DISCOVERY_CAPABILITY, '/discovery/summary')); }
  async discoveryRediscovery() { return this.parsed(discoveryRediscovery, await this.accountRequest(HISTORY_PROFILE_CAPABILITY, '/discovery/rediscovery')); }
  async discoveryWeek() { return this.parsed(discoveryWeek, await this.accountRequest(DISCOVERY_CAPABILITY, '/discovery/weekly')); }
  async discoveryMood(mood: MixMood) {
    if (!moodIds.includes(mood)) throw new Error('Unknown mood');
    return this.parsed(raw => discoveryMood(raw, mood), await this.accountRequest(MOOD_CAPABILITY, '/discovery/moods/' + mood));
  }
  async discoveryQueue(tracks: readonly PlayableDiscoveryTrack[]): Promise<MediaQueueItem[]> {
    this.requireCapability(DISCOVERY_CAPABILITY);
    if (!tracks.length || tracks.length > 100 || tracks.some(t => !uuid(t.trackId) || !uuid(t.assetId))) throw new SessionError('invalid_response');
    // The discovery response already identifies each exact local original. The stream endpoint checks the pair at play time.
    const items = await this.queue(tracks.map(t => ({ id: t.trackId, title: t.title, artist: t.artist, albumTitle: t.album, artworkTrackId: t.trackId, mediaKind: 'music' })));
    return items.map((item, index) => ({ ...item, source: { ...item.source, uri: item.source.uri + '?asset=' + tracks[index]!.assetId } }));
  }
  async discoverySuggestions() { return this.parsed(discoverySuggestions, await this.accountRequest(DISCOVERY_CAPABILITY, '/discovery/suggestions')); }
  async discoveryAcquisition() { return this.parsed(discoveryAcquisition, await this.accountRequest(DISCOVERY_CAPABILITY, '/discovery/acquisition')); }
  private async discoveryList<T>(path: string, offset: number, decode: (raw: unknown) => T, take = DISCOVERY_PAGE_SIZE, playable = false) {
    if (!count(offset) || !Number.isInteger(take) || take < 1 || take > MAX_DISCOVERY_PAGE_SIZE) throw new SessionError('invalid_response');
    return this.parsed(v => discoveryPage(v, offset, decode, take, playable),
      await this.accountRequest(DISCOVERY_CAPABILITY, '/discovery/' + path + '?offset=' + offset + '&take=' + take + (playable ? '&playable=true' : '')));
  }
  async discoveryPlaylists(offset = 0) { return this.discoveryList('playlists', offset, discoveryPlaylist); }
  async discoveryMissing(offset = 0) { return this.discoveryList('missing', offset, discoverySlot); }
  async discoveryPlaylistTracks(id: string, offset = 0, take = DISCOVERY_PAGE_SIZE, playable = false) {
    if (!validPlaylistId(id)) throw new SessionError('invalid_response');
    if (playable) this.requireCapability('spotify-playable-pages');
    return this.discoveryList('playlists/' + id, offset, discoverySlot, take, playable);
  }
  async favorites(after?: string): Promise<Page<string>> {
    return this.parsed(value => parsePage(value, parseId),
      await this.accountRequest('favorite-tracks', '/favorites/tracks' + this.after(after)));
  }
  async setFavorite(trackId: string, saved: boolean): Promise<void> {
    if (!uuid(trackId) || typeof saved !== 'boolean') throw new SessionError('invalid_response');
    const value = await this.accountRequest('favorite-tracks', `/favorites/tracks/${trackId}`, { method: saved ? 'PUT' : 'DELETE' });
    this.conflict(value);
    if (value !== null) throw new SessionError('invalid_response');
  }
  async playlists(after?: string): Promise<Page<PlaylistSummary>> {
    return this.parsed(value => parsePage(value, parseSummary),
      await this.accountRequest('music-collections', '/playlists' + this.after(after)));
  }
  async playlist(id: string): Promise<Playlist> {
    if (!uuid(id)) throw new SessionError('invalid_response');
    const result = this.parsed(parsePlaylist, await this.accountRequest('music-collections', `/playlists/${id}`));
    if (result.id.toLowerCase() !== id.toLowerCase()) throw new SessionError('invalid_response');
    return result;
  }
  async editPlaylist(id: string, edit: PlaylistEdit): Promise<Playlist | undefined> {
    if (!uuid(id) || !validPlaylistEdit(edit)) throw new SessionError('invalid_response');
    edit = { ...edit };
    const value = await this.accountRequest('music-collections', `/playlists/${id}`, { method: 'POST', body: JSON.stringify(edit) });
    this.conflict(value, parsePlaylist);
    if (edit.action === 'delete') {
      if (value !== null) throw new SessionError('invalid_response');
      return undefined;
    }
    const result = this.parsed(parsePlaylist, value);
    if (result.id.toLowerCase() !== id.toLowerCase() || result.revision !== edit.baseRevision + 1) throw new SessionError('invalid_response');
    return result;
  }
  async history(before?: number): Promise<MusicHistory> {
    if (before !== undefined && (!count(before) || !before)) throw new SessionError('invalid_response');
    return this.parsed(parseHistory, await this.accountRequest('music-collections', `/history?take=100${before ? `&before=${before}` : ''}`));
  }
  async recordMusic(eventId: string, trackId: string): Promise<void> {
    if (!uuid(eventId) || !uuid(trackId)) throw new SessionError('invalid_response');
    const value = await this.accountRequest('music-collections', '/history', { method: 'POST', body: JSON.stringify({ eventId, trackId }) });
    this.conflict(value);
    if (value !== null) throw new SessionError('invalid_response');
  }

  async subscribeFeed(input: string): Promise<string> {
    let url: URL;
    try { url = new URL(input.trim()); } catch { throw new SessionError('invalid_feed'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443' ||
        url.hash || url.href.length > 4096) throw new SessionError('invalid_feed');
    const value = await this.accountRequest('feed-subscriptions', '/podcasts/subscriptions', {
      method: 'POST', body: JSON.stringify({ url: url.href }),
    });
    this.conflict(value);
    if (!value || typeof value !== 'object' || !('id' in value) || !uuid(value.id)) {
      throw new SessionError('invalid_response');
    }
    return value.id;
  }

  readonly audiobookRequests = new AudiobookRequestsClient((path, init) => this.accountRequest('music-requests', path, init));

  async musicRequestOptions(): Promise<RequestOptions> {
    return this.parsed(parseRequestOptions, await this.accountRequest('music-requests', '/music-requests/options'));
  }
  async searchYouTubeMusic(mode: VideoMode, term: string, offset = 0, signal?:AbortSignal) {
    const path = videoQuery(mode, term, offset);
    return readVideoPage(await this.accountRequest('youtube-music-search', path, {signal}), mode, offset);
  }

  async searchMusicRequests(provider: RequestProvider, kind: RequestKind, query: string, offset = 0): Promise<CandidatePage> {
    if (!validProvider(provider) || !validKind(kind) || typeof query !== 'string' || query.trim().length < 2 || query.trim().length > 160 ||
        /[\u0000-\u001f\u007f]/.test(query) || !Number.isSafeInteger(offset) || offset < 0 || offset > 2147483627 || offset % 20 !== 0) throw new SessionError('invalid_response');
    const params = new URLSearchParams({ provider, kind, q: query.trim(), offset: String(offset) });
    const page = this.parsed(parseCandidatePage, await this.accountRequest('music-requests', '/music-requests/search?' + params.toString()));
    if (page.items.some(item => item.provider !== provider || item.kind !== kind) || page.nextOffset !== undefined && page.nextOffset <= offset) throw new SessionError('invalid_response');
    return page;
  }
  async musicRequests(after?: string): Promise<RequestPage> {
    if (after !== undefined && !uuid(after)) throw new SessionError('invalid_response');
    const page = this.parsed(parseRequestPage, await this.accountRequest('music-requests', '/music-requests?take=50' + (after ? `&after=${after}` : '')));
    if (page.nextCursor && page.nextCursor === after) throw new SessionError('invalid_response');
    return page;
  }
  async musicRequest(id: string): Promise<MusicRequest> {
    if (!uuid(id)) throw new SessionError('invalid_response');
    const result = this.parsed(parseMusicRequest, await this.accountRequest('music-requests', `/music-requests/${id}`));
    if (result.id.toLowerCase() !== id.toLowerCase()) throw new SessionError('invalid_response');
    return result;
  }
  async albumImportReview(id: string) {
    this.requireCapability(ALBUM_REVIEW_CAPABILITY);
    if (!uuid(id)) throw new SessionError('invalid_response');
    const row = this.parsed(parseAlbumReview, await this.accountRequest('music-requests', `/music-requests/${id}/review`));
    if (row.id.toLowerCase() !== id.toLowerCase()) throw new SessionError('invalid_response');
    return row;
  }
  async decideAlbumImportReview(id: string, revision: string, action: AlbumReviewAction, tracks?: string[]): Promise<MusicRequest> {
    this.requireCapability(ALBUM_REVIEW_CAPABILITY);
    if (!uuid(id) || !label(revision, 512) || !revision.trim() || !albumReviewActions.includes(action)) throw new SessionError('invalid_response');
    if (action === 'provide-tracklist' ? !validReviewTracks(tracks) : tracks !== undefined) throw new SessionError('invalid_response');
    const row = this.parsed(parseMusicRequest, await this.accountRequest('music-requests', `/music-requests/${id}/review`, {
      method: 'POST', body: JSON.stringify({ revision, action, ...(tracks ? { tracks } : {}) }),
    }));
    if (row.id.toLowerCase() !== id.toLowerCase() || row.provider !== 'quarry' || row.kind !== 'album') throw new SessionError('invalid_response');
    return row;
  }
  async createMusicRequest(operationId: string, candidateId: string): Promise<MusicRequest> {
    if (!uuid(operationId) || !uuid(candidateId)) throw new SessionError('invalid_response');
    const value = await this.accountRequest('music-requests', '/music-requests', { method: 'POST', body: JSON.stringify({ operationId, candidateId }) });
    return this.parsed(parseMusicRequest, value);
  }

  async unsubscribeFeed(id: string): Promise<void> {
    if (!idPattern.test(id)) throw new SessionError('invalid_response');
    const value = await this.accountRequest('feed-subscriptions', '/podcasts/subscriptions/' + id, { method: 'DELETE' });
    this.conflict(value);
    if (value !== null) throw new SessionError('invalid_response');
  }
  async bookmarks(entity: ProgressEntity, after?: string): Promise<Page<Bookmark>> {
    if (!validEntity(entity)) throw new SessionError('invalid_response');
    return this.parsed(value => parsePage(value, parseBookmark),
      await this.accountRequest('listening-progress', `/progress/${entity.kind}/${entity.id}/bookmarks${this.after(after)}`));
  }
  async setBookmark(entity: ProgressEntity, id: string, edit: BookmarkEdit): Promise<Bookmark> {
    if (!validEntity(entity) || !uuid(id) || !validBookmarkEdit(edit)) throw new SessionError('invalid_response');
    edit = { ...edit };
    const value = await this.accountRequest('listening-progress', `/progress/${entity.kind}/${entity.id}/bookmarks/${id}`,
      { method: 'PUT', body: JSON.stringify(edit) });
    this.conflict(value, parseBookmark);
    const result = this.parsed(parseBookmark, value);
    if (result.id.toLowerCase() !== id.toLowerCase() || result.revision !== edit.baseRevision + 1) throw new SessionError('invalid_response');
    return result;
  }
  /** Explicit opt-in download descriptor, separate from browsing and playback. */
  async downloadIdentity(trackId: string, assetId: string): Promise<DownloadIdentity> {
    if (!uuid(trackId) || !uuid(assetId)) throw new SessionError('invalid_response');
    const result = this.parsed(parseDownload, await this.accountRequest('managed-downloads', `/tracks/${trackId}/assets/${assetId}/download`));
    if (result.trackId.toLowerCase() !== trackId.toLowerCase() || result.assetId.toLowerCase() !== assetId.toLowerCase()) throw new SessionError('invalid_response');
    return result;
  }
  private forgetSession() {
    ++this.generation;
    this.token = undefined; this.saved = undefined; this.rotation = undefined; this.server = undefined;
    this.origin = undefined;
    this.setReapproval(undefined);
  }
  async logout(revokeRemote = true): Promise<boolean> {
    const origin = this.origin;
    let token = this.token;
    this.forgetSession();
    await this.persist(async () => {
      const native = await this.authority?.clear();
      if (native) token = native;
      await this.vault.clear();
    });
    if (!revokeRemote || !token || !origin) return false;
    // Best effort server revocation after local credentials are gone. Never restore them on failure.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await this.transport(`${origin}/api/mobile/v1/session`, { method: 'DELETE', redirect: 'error',
        credentials: 'omit', signal: controller.signal, headers: { Authorization: `Bearer ${token.accessToken}` } });
      return response.status === 204;
    } catch { return false; } finally { clearTimeout(timeout); }
  }
}

export function trackItem(track: Track): QueueItem {
  return { id: track.id, title: track.title, artist: track.artist ?? undefined, albumTitle: track.album ?? undefined,
    ...(uuid(track.albumId) ? { artworkAlbumId: track.albumId } : {}),
    durationSeconds: track.durationMs == null ? undefined : track.durationMs / 1000, mediaKind: 'music' };
}
