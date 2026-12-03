import { requestIsPending, type CandidatePage, type MusicCandidate, type MusicRequest, type MusicRequestActions, type RequestKind, type RequestOptions, type RequestProvider } from './types';
import { reviewedCandidates, reviewSearchTerms, type ProviderReview } from './catalog-review';
import { submissionNotice, type SubmissionNotice } from './submission';

// The shell recreates its action callbacks as playback and navigation change. Only the
// device scope identifies the same server search budget across the discovery screens.
let searchCooldown: { scope: string; nextAt: number } | undefined;
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const rateLimited = (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'rate_limited';

export interface RequestSnapshot {
  options?: RequestOptions; optionsLoading: boolean; optionsError?: string;
  search: CandidatePage & { query: string; provider?: RequestProvider; kind?: RequestKind; reviewPages?: {term: string; offset: number}[]; loading: boolean; error?: string };
  requests: MusicRequest[]; requestsLoaded: boolean; requestsLoading: boolean; nextCursor?: string; requestsError?: string;
  submitting: readonly string[]; submitted: Readonly<Record<string, string>>; submitError?: SubmissionNotice;
}
const emptySearch = (): RequestSnapshot['search'] => ({ items: [], query: '', expiresUtc: '', loading: false });

/** One scoped view model. Server owns job durability and acquisition; no token,
 * upstream URL or raw transport error is stored here. All mutations are explicit.
 */
export class MusicRequestsModel {
  private alive = true;
  private epoch = 0;
  private lifetime = 0;
  private listeners = new Set<() => void>();
  private operations = new Map<string, string>();
  private pollCursor = 0;
  private lastPoll = -Infinity;
  private polling = false;
  private state: RequestSnapshot = { optionsLoading: false, search: emptySearch(), requests: [], requestsLoaded: false, requestsLoading: false, submitting: [], submitted: {} };
  constructor(private actions: MusicRequestActions, private id: () => string, private now = Date.now, private wait = delay) {}
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(next: RequestSnapshot) { if (!this.alive) return; this.state = next; this.listeners.forEach(listener => listener()); }
  activate() { this.alive = true; }
  dispose() {
    this.alive = false; this.epoch++; this.lifetime++; this.polling = false; this.listeners.clear();
    this.state = { ...this.state, optionsLoading: false, requestsLoading: false, submitting: [], search: { ...this.state.search, loading: false } };
  }
  async loadOptions() {
    if (!this.alive || !this.actions.enabled || this.state.optionsLoading) return;
    const lifetime = this.lifetime;
    this.publish({ ...this.state, optionsLoading: true, optionsError: undefined });
    try { const options = await this.actions.options(); if (lifetime === this.lifetime) this.publish({ ...this.state, options, optionsLoading: false }); }
    catch { if (lifetime === this.lifetime) this.publish({ ...this.state, optionsLoading: false, optionsError: 'Music requests could not be checked. Your existing library is still available.' }); }
  }
  async search(provider: RequestProvider, kind: RequestKind, query: string, more = false, review?: ProviderReview) {
    if (!this.alive || !this.actions.enabled) return;
    query = query.trim();
    const selection = this.state.options?.providers.find(item => item.id === provider);
    if (!this.state.options?.allowed || !selection?.kinds.includes(kind) || (!review && (query.length < 2 || query.length > 160))) return;
    const previous = this.state.search;
    if (more && (previous.loading || previous.nextOffset === undefined || previous.provider !== provider || previous.kind !== kind || previous.query !== query)) return;
    const epoch = ++this.epoch;
    const terms = review ? reviewSearchTerms(review, provider, kind) : [query];
    if (!terms.length) {
      this.publish({ ...this.state, search: { ...emptySearch(), query, provider, kind, error:'This release has no searchable artist or title.' } });
      return;
    }
    const pending = more && review && previous.reviewPages ? [...previous.reviewPages]
      : terms.map(term => ({term, offset:more ? previous.nextOffset! : 0}));
    this.publish({ ...this.state, submitError: more ? this.state.submitError : undefined, search: { ...(more ? previous : emptySearch()), query, provider, kind, loading: true, error: undefined } });
    try {
      // Limit automatic scanning on the review screen. The continuation retains the actual
      // provider cursor and lookup term; ordinary discovery still advances one page at a time.
      for (let pages = 0; pages < 3; pages++) {
        const {term,offset} = pending.shift()!;
        let page: CandidatePage;
        for (let attempt = 0; ; attempt++) {
          const pause = searchCooldown?.scope === this.actions.scopeKey ? searchCooldown.nextAt - this.now() : 0;
          if (pause > 0) await this.wait(pause);
          if (!this.alive || epoch !== this.epoch) return;
          try {
            page = await this.actions.search(provider, kind, term, offset);
            searchCooldown = { scope: this.actions.scopeKey, nextAt: this.now() + 2050 };
            break;
          } catch (error) {
            if (!rateLimited(error)) throw error;
            searchCooldown = { scope: this.actions.scopeKey, nextAt: this.now() + 2100 };
            if (!review || attempt > 0) throw error;
          }
        }
        if (!this.alive || epoch !== this.epoch) return;
        const matches = review ? reviewedCandidates(page.items, review) : page.items;
        const items = more ? [...new Map([...previous.items, ...matches].map(item => [item.candidateId, item])).values()] : matches;
        if (page.nextOffset !== undefined && page.nextOffset > offset) pending.push({term, offset:page.nextOffset});
        // Check the first page of the artist-qualified lookups before scanning dozens of
        // pages for a common album title. Each query keeps its own provider cursor.
        if (review && matches.length) pending.length = 0;
        const continuation = {nextOffset:pending[0]?.offset, reviewPages:review ? [...pending] : undefined};
        if (!review || items.length || !pending.length || pages === 2) {
          this.publish({ ...this.state, search: { ...page, items, query, provider, kind, ...continuation, loading: false } });
          return;
        }
        this.publish({ ...this.state, search: { ...this.state.search, ...continuation } });
      }
    } catch (error) {
      if (epoch !== this.epoch) return;
      const limited = rateLimited(error);
      const message = limited ? 'Your server is busy. Wait a moment, then try again.' :
        more ? 'Could not load the next results. Your earlier matches are still here.' : 'Music discovery is unavailable. Try again when your server is connected.';
      this.publish({ ...this.state, search: { ...this.state.search, loading: false, error: message } });
    }
  }
  clearSearch() { this.epoch++; this.publish({ ...this.state, submitError: undefined, search: emptySearch() }); }
  private merge(requests: MusicRequest[], replace = false) {
    const previousRows = new Map(this.state.requests.map(item => [item.id, item]));
    const entries = replace ? new Map<string, MusicRequest>() : new Map(previousRows);
    for (const item of requests) {
      const previous = previousRows.get(item.id);
      entries.set(item.id, previous && Date.parse(previous.updatedUtc) > Date.parse(item.updatedUtc) ? previous : item);
    }
    return [...entries.values()].sort((a, b) => Date.parse(b.createdUtc) - Date.parse(a.createdUtc) || a.id.localeCompare(b.id));
  }
  observeRequest = (request: MusicRequest) => {
    if (this.alive) this.publish({ ...this.state, requests: this.merge([request]) });
  };
  async refreshRequest(id: string) {
    if (!this.alive || !this.actions.enabled || this.state.requestsLoading) return;
    const lifetime = this.lifetime;
    this.publish({ ...this.state, requestsLoading: true, requestsError: undefined });
    try {
      const row = await this.actions.get(id);
      if (lifetime === this.lifetime) this.publish({ ...this.state, requests: this.merge([row]), requestsLoading: false });
    } catch {
      if (lifetime === this.lifetime) this.publish({ ...this.state, requestsLoading: false, requestsError: 'Request status could not be refreshed.' });
    }
  }
  async loadRequests(more = false) {
    if (!this.alive || !this.actions.enabled || this.state.requestsLoading || more && !this.state.nextCursor) return;
    const after = more ? this.state.nextCursor : undefined;
    const lifetime = this.lifetime;
    this.publish({ ...this.state, requestsLoading: true, requestsError: undefined });
    try {
      const page = await this.actions.list(after);
      if (!this.alive || lifetime !== this.lifetime) return;
      this.lastPoll = this.now();
      this.publish({ ...this.state, requests: this.merge(page.items, !more), requestsLoading: false, requestsLoaded: true, nextCursor: page.nextCursor });
    } catch { if (lifetime === this.lifetime) this.publish({ ...this.state, requestsLoading: false, requestsError: 'Request status could not be refreshed. Saved server requests have not been changed.' }); }
  }
  async create(candidate: MusicCandidate) {
    if (!this.alive || !this.actions.enabled || !this.state.options?.allowed || this.state.submitting.includes(candidate.candidateId) || this.state.submitted[candidate.candidateId]) return;
    if (!this.state.search.items.some(item => item.candidateId === candidate.candidateId && item.provider === candidate.provider && item.kind === candidate.kind)) return;
    const lifetime = this.lifetime;
    let operation = this.operations.get(candidate.candidateId);
    if (!operation) { operation = this.id(); this.operations.set(candidate.candidateId, operation); }
    this.publish({ ...this.state, submitError: undefined, submitting: [...this.state.submitting, candidate.candidateId] });
    try {
      const request = await this.actions.create(operation, candidate.candidateId);
      if (!this.alive || lifetime !== this.lifetime) return;
      this.publish({ ...this.state, requests: this.merge([request]), submitted: { ...this.state.submitted, [candidate.candidateId]: request.id }, submitting: this.state.submitting.filter(id => id !== candidate.candidateId) });
    } catch (error) {
      const expired = error && typeof error === 'object' && 'code' in error && error.code === 'request_candidate_expired';
      if (lifetime !== this.lifetime) return;
      const visible = this.state.search.items.some(item => item.candidateId === candidate.candidateId);
      this.publish({ ...this.state, submitting: this.state.submitting.filter(id => id !== candidate.candidateId),
        search: visible && expired ? { ...this.state.search, items: [], nextOffset: undefined, error: 'This music selection expired. Search again for current results.' } : this.state.search,
        submitError: visible && !expired ? submissionNotice(error) : this.state.submitError });
    }
  }
  /** Called by a foreground-only timer. Rotation bounds each pass to ten jobs,
   * two reads at a time; errors suspend polling until an explicit refresh.
   */
  async poll() {
    const interval = Math.max(15, this.state.options?.pollAfterSeconds ?? 15) * 1000;
    if (!this.alive || !this.actions.enabled || this.polling || this.state.requestsLoading || this.state.requestsError || this.now() - this.lastPoll < interval) return;
    const pending = this.state.requests.filter(requestIsPending);
    if (!pending.length) return;
    const selected = Array.from({ length: Math.min(10, pending.length) }, (_, i) => pending[(this.pollCursor + i) % pending.length]!);
    const lifetime = this.lifetime;
    this.pollCursor = (this.pollCursor + selected.length) % pending.length;
    this.lastPoll = this.now(); this.polling = true;
    try {
      for (let index = 0; index < selected.length && this.alive && lifetime === this.lifetime; index += 2) {
        const updates = await Promise.all(selected.slice(index, index + 2).map(item => this.actions.get(item.id)));
        if (lifetime === this.lifetime) this.publish({ ...this.state, requests: this.merge(updates) });
      }
    } catch { if (lifetime === this.lifetime) this.publish({ ...this.state, requestsError: 'Request status could not be refreshed. Saved server requests have not been changed.' }); }
    finally { if (lifetime === this.lifetime) this.polling = false; }
  }
}
