import type { ListeningScope } from '../listening/types';
import type { DownloadSnapshot } from '../offline/model';
import { uuid } from '../session/collection-wire';

export interface DownloadSources { byId: Map<string, string>; current(): boolean }
const identity = (scope: ListeningScope | undefined) => scope && JSON.stringify(
  [scope.origin, scope.serverId, scope.libraryId, scope.principalId, scope.deviceSessionId]);

// Resolve through the broker's completed-download index. Never read the local audio
// or send its content provider URI. Older RSS downloads have no catalog track.
export async function castDownloadSources(account: () => ListeningScope | undefined,
  nativeScope: () => Promise<ListeningScope | undefined>, snapshot: () => Promise<DownloadSnapshot>): Promise<DownloadSources> {
  const scoped = account();
  const key = identity(scoped);
  const current = () => !!key && key === identity(account());
  const byId = new Map<string, string>();
  if (!scoped || !current() || identity(await nativeScope()) !== key) throw Error('Download account unavailable');
  const rows = await snapshot();
  if (!current() || identity(await nativeScope()) !== key) throw Error('Download account changed');
  for (const row of rows.items) {
    if (row.state === 'complete' && row.resourceKind === 'track' && /^[a-f0-9]{64}$/.test(row.id) &&
      uuid(row.trackId) && uuid(row.assetId)) {
      byId.set(row.id, scoped.origin + '/api/mobile/v1/tracks/' + row.trackId + '/stream?asset=' + row.assetId);
    }
  }
  return { byId, current };
}
