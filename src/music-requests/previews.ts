import type { MusicCandidate } from './types';

export type PreviewSelection = Pick<MusicCandidate, 'kind' | 'artist' | 'title' | 'year' | 'albumTitle'>;
export interface SampleTrack {
  id: number; title: string; artist: string;
}
export interface PreviewListing {
  album: string; year?: number; trackCount?: number; tracks: SampleTrack[];
}
export interface PreviewEdition {
  id: number; album: string; year?: number; trackCount?: number; rating?: string; song?: SampleTrack; kind: 'album' | 'track';
}

const fold = (s: string) => s.normalize('NFKC').trim().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').toLocaleLowerCase('en');
const albumKey = (s: string) => fold(s).replace(/\s*[-–—]\s*(single|ep)$/, '').replace(/\.$/, '');
const trackKey = (s: string) => fold(s).replace(/\.$/, '');
export function previewSearchTerm(selected: PreviewSelection): string | undefined {
  if ([selected.artist, selected.title].some(s => !s.trim() || s.length > 300 || /:\/\//.test(s))) return;
  return selected.artist.trim() + ' ' + selected.title.trim();
}
export function openingSample(listing: PreviewListing, title: string, preferredSong?: string) {
  return listing.tracks.find(item => preferredSong && trackKey(item.title) === trackKey(preferredSong)) ??
    listing.tracks.find(item => trackKey(item.title) === albumKey(title)) ?? listing.tracks[0];
}

/** Short-lived memory only. A failed or empty sample lookup always goes back to the storefront. */
export function previewMetadataCache(now: () => number = Date.now) {
  type Entry = { choices: PreviewEdition[]; listing: PreviewListing; editionId: number; expires: number };
  const entries = new Map<string, Entry>();
  const key = (selection: PreviewSelection) => JSON.stringify([selection.kind, fold(selection.artist), fold(selection.title),
    selection.year, fold(selection.albumTitle || '')]);
  return {
    read(selection: PreviewSelection) {
      const id = key(selection), entry = entries.get(id);
      if (!entry || entry.expires > now()) return entry;
      entries.delete(id);
    },
    remember(selection: PreviewSelection, choices: PreviewEdition[], edition: PreviewEdition, listing: PreviewListing) {
      if (!listing.tracks.length || !choices.some(item => item.id === edition.id)) return;
      const id = key(selection);
      entries.delete(id);
      if (entries.size >= 32) entries.delete(entries.keys().next().value!);
      entries.set(id, { choices, editionId: edition.id, listing, expires: now() + 5 * 60_000 });
    },
  };
}
