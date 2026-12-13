export type RequestProvider = 'droppedneedle' | 'lidarr' | 'quarry';
export type AlbumProvider = 'lidarr' | 'quarry';
export const isAlbumProvider = (id?: RequestProvider): id is AlbumProvider => id === 'quarry' || id === 'lidarr';
export const releaseQuery = (provider: AlbumProvider, id: string) => (provider === 'quarry' ? 'mbid:' : 'lidarr:') + id;
export type RequestKind = 'album' | 'track';
export const requestStatuses = ['queued', 'awaiting_approval', 'searching', 'downloading', 'importing', 'indexing', 'available', 'failed', 'needs_review', 'cancelled'] as const;
export type RequestStatus = typeof requestStatuses[number];
export interface RequestOptions { allowed: boolean; providers: { id: RequestProvider; label: string; kinds: RequestKind[] }[]; pollAfterSeconds: number }
export interface MusicCandidate { candidateId: string; provider: RequestProvider; kind: RequestKind; title: string; artist: string; year?: number;
  albumTitle?: string; durationSeconds?: number; releaseType?: string; genres?: string[]; trackCount?: number;
  description?: string; artistDescription?: string; musicBrainzArtistId?: string; musicBrainzReleaseGroupId?: string; musicBrainzRecordingId?: string;
}
export interface CandidatePage { items: MusicCandidate[]; nextOffset?: number; expiresUtc: string }
export interface MusicRequest {
  id: string; provider: RequestProvider; kind: RequestKind; title: string; artist: string; status: RequestStatus;
  createdUtc: string; updatedUtc: string; errorCode?: string; albumFallbackId?: string;
  playable?: { albumId?: string; tracks: { trackId: string; assetId: string }[] };
}
export const ALBUM_REVIEW_CAPABILITY = 'quarry-album-review';
export const albumReviewActions = ['retry', 'accept-edition', 'provide-tracklist', 'dismiss'] as const;
export type AlbumReviewAction = typeof albumReviewActions[number];
export interface AlbumReview {
  id: string; revision: string; reason: string; expectedTracks: string[]; observedTracks: string[]; actions: AlbumReviewAction[];
}
export function validReviewTracks(value: unknown): value is string[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= 256 && value.every(
    title => typeof title === 'string' && title.length > 0 && title.length <= 300 && title === title.trim() && !/[\u0000-\u001f\u007f-\u009f]/.test(title));
}
export interface AlbumReviewApi {
  get(id: string): Promise<AlbumReview>;
  decide(id: string, revision: string, action: AlbumReviewAction, tracks?: string[]): Promise<MusicRequest>;
}
export interface RequestPage { items: MusicRequest[]; nextCursor?: string }
export interface MusicRequestActions {
  /** Stable server/library/principal/device scope; no token or other credentials. */
  scopeKey: string;
  enabled: boolean;
  options(): Promise<RequestOptions>;
  search(provider: RequestProvider, kind: RequestKind, query: string, offset?: number): Promise<CandidatePage>;
  list(after?: string): Promise<RequestPage>;
  get(id: string): Promise<MusicRequest>;
  create(operationId: string, candidateId: string): Promise<MusicRequest>;
  onPlayReady(request: MusicRequest, startIndex?: number): Promise<void>;
  albumReview?: AlbumReviewApi;
  checkServer?(): void | Promise<void>;
  onYouTubeVideo?(id: string): void;
  onPlayImported?(trackId: string, assetId: string): Promise<void>;
}
export const requestStatusLabels: Readonly<Record<RequestStatus, string>> = {
  queued: 'Queued', awaiting_approval: 'Approval pending', searching: 'Searching for a source', downloading: 'Downloading',
  importing: 'Importing', indexing: 'Adding to library', available: 'Ready to play', failed: 'Could not complete',
  needs_review: 'Needs review', cancelled: 'Cancelled',
};
export function requestProgress(request: MusicRequest): { title: string; detail?: string } {
  if (request.status === 'needs_review' && request.errorCode === 'whole_album_required')
    return { title: 'Album approval needed', detail: 'The available source requires a full album download. Review the album to approve it, or leave the song pending.' };
  if (request.status === 'needs_review' && request.errorCode === 'provider_metadata_pending')
    return { title: 'Release details need review', detail: 'Lidarr could not finish loading the release information. Review this release in Lidarr.' };
  const observations: Record<string, [string, string]> = {
    quarry_import_requires_review: ['Album needs review', 'Quarry needs help matching this release. Your request is saved.'],
    provider_album_unmonitored: ['Release is unmonitored', 'Lidarr is not monitoring this album. Your server needs to enable monitoring for this release.'],
    awaiting_release: ['No source yet', 'Lidarr has no matching download in its queue. Your request is saved.'],
    provider_download_blocked: ['Download needs attention', 'The download client reported a problem with this release.'],
    provider_download_paused: ['Download paused', 'The download client has paused this release.'],
    provider_import_pending: ['Import pending', 'Lidarr has the download in its import queue. You can play it once Cadence indexes the files.'],
    provider_import_no_eligible_files: ['No files to import', 'The download finished. Lidarr found no eligible music files to import. Review this download in Lidarr.'],
    provider_import_warning: ['Import needs attention', 'The download finished. Lidarr reported an import warning. Your existing request will update after the files are imported.'],
    provider_import_blocked: ['Import blocked', 'Lidarr could not import the completed download. The saved request will update when the import succeeds.'],
    provider_metadata_pending: ['Updating release details', 'Lidarr is refreshing information about the requested release.'],
    provider_release_selection: ['Edition needs review', 'Choose the matching edition in Lidarr on the server to continue this request.'],
    provider_queue_busy: ['Checking the queue', 'Cadence is waiting for a confirmed update from your download service.'],
    upstream_outcome_unknown: ['Checking the submission', 'Cadence is checking whether the provider accepted this request.'],
    provider_unavailable: ['Service unavailable', 'Cadence could not get an update from the request provider.'],
  };
  const observed = request.errorCode && observations[request.errorCode];
  if (observed && !['available', 'failed', 'cancelled'].includes(request.status)) return { title: observed[0], detail: observed[1] };
  const details: Partial<Record<RequestStatus, string>> = {
    searching: 'Your request is saved. The server has not confirmed a download yet.',
    needs_review: 'Your server needs to review this request before it can continue.',
    failed: 'The request service could not complete this release.',
    importing: 'The download service is moving the files into your music library.',
    indexing: 'Cadence is reading the files and checking that they can play.',
  };
  return { title: requestStatusLabels[request.status], detail: details[request.status] };
}
export function requestIsPending(request: MusicRequest): boolean {
  return !['available', 'failed', 'needs_review', 'cancelled'].includes(request.status);
}
export function requestIsPlayable(request: MusicRequest): boolean {
  return request.status === 'available' && !!request.playable?.tracks.length;
}
export function requestPlaybackBlocks(request: MusicRequest): { startIndex: number; label: string }[] {
  if (!requestIsPlayable(request)) return [];
  const count = request.playable!.tracks.length;
  return Array.from({ length: Math.ceil(count / 100) }, (_, index) => ({ startIndex: index * 100,
    label: count <= 100 ? `Play ${request.kind}` : `Play tracks ${index * 100 + 1}–${Math.min(count, (index + 1) * 100)}` }));
}
