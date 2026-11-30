import { metadataId } from './provider';
export interface VerifiedRelease { id: string; expires: number; filename?: string }
export const releaseKey = (scope: string, artist: string, title: string) => JSON.stringify([scope,
  artist.normalize('NFKC').trim().toLocaleLowerCase('en'), title.normalize('NFKC').trim().toLocaleLowerCase('en')]);
/** Name/title are only a lookup into an already verified, scoped binding. */
export function verifiedReleaseId(records: Record<string, VerifiedRelease> | undefined, requestedScope: string, currentScope: string | undefined,
  artist: string, title: string, now: number): string | undefined {
  if (!artist.trim() || !title.trim() || requestedScope !== currentScope) return;
  const value = records?.[releaseKey(requestedScope, artist, title)];
  return value && metadataId(value.id) && Number.isFinite(value.expires) && value.expires > now ? value.id : undefined;
}
