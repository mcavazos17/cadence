import { mbid, type SongRelease } from '../metadata/provider';
import { reviewedCandidates, reviewSearchTerms } from './catalog-review';
import { submissionNotice } from './submission';
import { isAlbumProvider, type AlbumProvider, type MusicCandidate, type MusicRequestActions } from './types';

export type SelectionPhase = 'ready' | 'looking' | 'submitting' | 'accepted' | 'failed';
export type ReleaseRequestActions = Pick<MusicRequestActions, 'scopeKey' | 'enabled' | 'options' | 'search' | 'create'>;
export type BatchRelease = SongRelease | { storefrontId: number; album: string; artist: string; year?: string; song?: string; groupId?: undefined };
export function releaseKey(release: BatchRelease) {
  return 'storefrontId' in release ? 'storefront:' + release.storefrontId : release.groupId.toLowerCase();
}
export interface SelectionRow { release: BatchRelease; phase: SelectionPhase; detail?: string }
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const codeOf = (error: unknown) => error && typeof error === 'object' && 'code' in error ? error.code : undefined;

/** One visible review and one device scope. Only a button invokes submit(). */
export class SelectedReleaseRequests {
  private rows: SelectionRow[];
  private readonly listeners = new Set<() => void>();
  private readonly receipts = new Map<string, { operationId: string; candidateId: string }>();
  private generation = 0;
  private running = false;
  private nextSearch = 0;

  constructor(releases: BatchRelease[], private readonly actions: ReleaseRequestActions,
    private readonly uuid: () => string, private readonly now = Date.now, private readonly wait = delay) {
    const distinct = new Map<string, BatchRelease>();
    for (const release of releases) distinct.set(releaseKey(release), release);
    this.rows = [...distinct.values()].map(release => ({ release, phase: 'ready' }));
  }
  getSnapshot = () => this.rows;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private publish(rows: SelectionRow[]) { this.rows = rows; for (const fn of this.listeners) fn(); }
  private set(id: string, phase: SelectionPhase, detail?: string) {
    this.publish(this.rows.map(row => releaseKey(row.release) === id ? { ...row, phase, detail } : row));
  }
  stop = () => {
    this.generation++;
    this.running = false;
    this.publish(this.rows.map(row => row.phase === 'submitting'
      ? { ...row, phase: 'failed', detail: 'Confirmation was interrupted. Check Requests or retry this release.' }
      : row.phase === 'looking' ? { ...row, phase: 'ready', detail: undefined } : row));
  };
  isRunning = () => this.running;

  async submit(ids: string[]) {
    if (this.running || !ids.length) return;
    const selected = new Set(ids);
    const pending = this.rows.filter(row => selected.has(releaseKey(row.release)) && row.phase !== 'accepted');
    if (!pending.length) return;
    const ticket = ++this.generation;
    const active = () => ticket === this.generation;
    this.running = true; this.publish([...this.rows]);
    try {
      const options = this.actions.enabled ? await this.actions.options() : undefined;
      if (!active()) return;
      const provider = options?.providers.filter(p => p.kinds.includes('album')).map(p => p.id).find(isAlbumProvider);
      if (!options?.allowed || !provider) {
        const message = options && !options.allowed ? 'This device needs music request access.' : 'Your server has no album request service available.';
        for (const { release } of pending) this.set(releaseKey(release), 'failed', message);
        return;
      }
      for (const { release } of pending) {
        if (!active()) return;
        const id = releaseKey(release);
        if (!('storefrontId' in release) && !mbid.test(id)) { this.set(id, 'failed', 'This release has no valid MusicBrainz identity.'); continue; }
        try {
          let receipt = this.receipts.get(id);
          if (!receipt) {
            this.set(id, 'looking');
            const candidate = await this.match(release, provider, active);
            if (!active()) return;
            if (!candidate) { this.set(id, 'failed', 'Your server could not confirm a single matching release. Open the album to review its editions.'); continue; }
            receipt = { operationId: this.uuid(), candidateId: candidate.candidateId };
            this.receipts.set(id, receipt);
          }
          if (!active()) return;
          this.set(id, 'submitting');
          await this.actions.create(receipt.operationId, receipt.candidateId);
          if (!active()) return;
          this.set(id, 'accepted');
        } catch (error) {
          if (!active()) return;
          if (codeOf(error) === 'request_candidate_expired') {
            this.receipts.delete(id);
            this.set(id, 'failed', 'The selection expired. Retry to confirm the current release.');
          } else if (this.receipts.has(id)) {
            this.set(id, 'failed', submissionNotice(error).message);
          } else {
            this.set(id, 'failed', codeOf(error) === 'rate_limited' ? 'Your server is busy. Retry in a moment.' : 'Release lookup failed. Retry when connected.');
          }
        }
      }
    } catch {
      if (active()) for (const { release } of pending) this.set(releaseKey(release), 'failed', 'Could not check request access. Retry when connected.');
    } finally {
      if (active()) { this.running = false; this.publish([...this.rows]); }
    }
  }

  private async match(release: BatchRelease, provider: AlbumProvider, active: () => boolean): Promise<MusicCandidate | undefined> {
    const review = {term:release.album, artist:release.artist, album:release.album, releaseGroupId:release.groupId};
    for (const term of reviewSearchTerms(review, provider, 'album')) {
      const matches = new Map<string,MusicCandidate>();
      let offset = 0;
      for (let count = 0; count < 3; count++) {
        const page = await this.lookup(provider, term, offset, active);
        if (!page || !active()) return;
        const albums = page.items.filter(item => item.provider === provider && item.kind === 'album');
        const candidates = release.groupId ? albums.filter(item => item.musicBrainzReleaseGroupId?.toLowerCase() === releaseKey(release))
          : reviewedCandidates(albums, review).filter(item => !release.year || !item.year || release.year === String(item.year));
        if (candidates.length > 1) return;
        for (const item of candidates) matches.set(item.candidateId,item);
        if (matches.size > 1) return;
        if (page.nextOffset === undefined) {
          if (matches.size === 1) return matches.values().next().value;
          break;
        }
        if (page.nextOffset <= offset || count === 2) return;
        offset = page.nextOffset;
      }
    }
  }

  private async lookup(provider: AlbumProvider, term: string, offset: number, active: () => boolean) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const waitMs = this.nextSearch - this.now();
      if (waitMs > 0) await this.wait(waitMs);
      if (!active()) return;
      try { return await this.actions.search(provider, 'album', term, offset); }
      catch (error) { if (attempt || codeOf(error) !== 'rate_limited') throw error; }
      finally { this.nextSearch = this.now() + 2100; }
    }
  }
}
