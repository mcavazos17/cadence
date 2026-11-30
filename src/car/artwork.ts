import type { QueueItem } from '../contracts/playback';
import { uuid } from '../session/collection-wire';

type CoverKind = 'tracks' | 'albums' | 'artists' | 'books' | 'podcast-feeds' | 'podcast-episodes';
export interface CarCover { kind: CoverKind | 'imported-show' | 'album-for-track'; id: string }
export function itemCovers(item: QueueItem): CarCover[] {
  const track = item.artworkTrackId ?? item.catalogSource?.trackId ?? (item.mediaKind === 'music' ? item.id : undefined);
  return [
    ...(item.artworkRef ? [item.artworkRef] : []),
    ...(track ? [{ kind: 'tracks' as const, id: track }] : []),
    ...(item.artworkAlbumId ? [{ kind: 'albums' as const, id: item.artworkAlbumId }]
      : item.mediaKind === 'music' && track ? [{ kind: 'album-for-track' as const, id: track }] : []),
  ];
}

// A car receives only an opaque key. Resolve the associated, exact catalog cover
// when the host requests the image, separately from listing and playback.
export class CarArtwork {
  private account?: string;
  private identities = new Map<string, string>();
  private references = new Map<string, readonly CarCover[]>();
  constructor(private scope: () => string | undefined, private digest: (identity: string) => string,
    private load: (scope: string, cover: CarCover) => Promise<string | undefined>) {}

  private current() {
    const scope = this.scope();
    if (scope !== this.account) { this.identities.clear(); this.references.clear(); this.account = scope; }
    return scope;
  }
  key(covers: readonly CarCover[] | undefined) {
    const scope = this.current();
    if (!scope || !covers?.length) return;
    const valid = covers.filter(cover => uuid(cover.id));
    if (!valid.length) return;
    const identity = JSON.stringify(valid.map(cover => [cover.kind, cover.id.toLowerCase()]));
    const existing = this.identities.get(identity);
    if (existing) {
      this.identities.delete(identity); this.identities.set(identity, existing);
      return existing;
    }
    const key = this.digest(JSON.stringify([scope, identity]));
    this.identities.set(identity, key); this.references.set(key, valid);
    if (this.identities.size > 1024) {
      const [old, oldKey] = this.identities.entries().next().value!;
      this.identities.delete(old); this.references.delete(oldKey);
    }
    return key;
  }
  async file(key: string) {
    const scope = this.current(), references = this.references.get(key);
    if (!scope || !references || !/^[0-9a-f]{64}$/.test(key)) return;
    for (const ref of references) {
      const uri = await this.load(scope, ref).catch(() => undefined);
      if (scope !== this.current()) return;
      if (uri) return uri;
    }
  }
}
