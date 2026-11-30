import { PROGRESS_UUID } from './types';
export interface OfflineRouteRequest { downloadId: string; requestId: string }
export function parseOfflineRequest(downloadId: unknown, requestId: unknown): OfflineRouteRequest | undefined {
  if (typeof downloadId !== 'string' || !/^[0-9a-f]{64}$/.test(downloadId) || typeof requestId !== 'string' || !PROGRESS_UUID.test(requestId)) return;
  return { downloadId, requestId };
}
/** One local intent, captured before async initialization, cannot follow an account replacement. */
export class OfflineRequestGate {
  private pending?: OfflineRouteRequest & { generation: number };
  private seen = new Set<string>();
  accept(request: OfflineRouteRequest, generation: number) {
    if (this.seen.has(request.requestId)) return false;
    this.seen.add(request.requestId);
    if (this.seen.size > 128) this.seen.delete(this.seen.values().next().value!);
    this.pending = { ...request, generation }; return true;
  }
  take(generation: number, initialized: boolean): OfflineRouteRequest | undefined {
    if (!this.pending) return;
    if (this.pending.generation !== generation) { this.pending = undefined; return; }
    if (!initialized) return;
    const request = this.pending; this.pending = undefined;
    return { downloadId: request.downloadId, requestId: request.requestId };
  }
}
