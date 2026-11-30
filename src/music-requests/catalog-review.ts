import { mbid, type ArtistCandidate, type SongRelease } from '../metadata/provider';
import { isAlbumProvider, releaseQuery, type AlbumProvider, type MusicCandidate, type MusicRequestActions, type RequestKind, type RequestProvider } from './types';

export interface ProviderReview { term: string; preferredSong?: string; artist?: string; album?: string; releaseGroupId?: string }
export interface CatalogRow { id: string; title: string; detail: string; artist?: ArtistCandidate; release?: SongRelease }

export function recordingChoiceLabel(candidate: MusicCandidate): string {
  const version = candidate.releaseType?.trim();
  const album = candidate.albumTitle?.trim();
  const comparison = (value?: string) => value?.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
  const distinctAlbum = comparison(album) === comparison(version) ? undefined : album;
  const seconds = candidate.durationSeconds;
  const duration = seconds ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : undefined;
  return [candidate.title, candidate.artist, version, distinctAlbum, candidate.year, duration].filter(Boolean).join(' · ');
}

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[‘’ʼ']/g, '').replace(/&/g, ' and ')
  .replace(/\s*[-–—]\s*(ep|single)\s*$/, '').replace(/\.$/, '').replace(/[\s–—-]+/g, ' ').trim();
export function reviewedCandidates(items: MusicCandidate[], review?: ProviderReview) {
  if (!review?.album) return [];
  const artist = normalize(review.artist ?? '');
  const album = normalize(review.album);
  const group = review.releaseGroupId && mbid.test(review.releaseGroupId) ? review.releaseGroupId.toLowerCase() : undefined;
  return items.filter(candidate => {
    if (candidate.kind === 'album' && group) return candidate.musicBrainzReleaseGroupId?.toLowerCase() === group;
    if (!artist || normalize(candidate.artist) !== artist) return false;
    if (candidate.kind === 'album') return normalize(candidate.title) === album;
    return !!review.preferredSong && normalize(candidate.title) === normalize(review.preferredSong) &&
      (!candidate.albumTitle || normalize(candidate.albumTitle) === album);
  });
}

export function reviewSearchTerms(review: ProviderReview, provider: RequestProvider, kind: RequestKind) {
  const title = (kind === 'track' ? review.preferredSong : review.album) || review.term;
  if (kind === 'album' && isAlbumProvider(provider) && review.releaseGroupId && mbid.test(review.releaseGroupId))
    return [releaseQuery(provider, review.releaseGroupId)];
  // A title-only lookup can contain namesakes or omit the album. Try the artist's catalog
  // as a final fallback; every result still has to pass the same release identity check.
  const terms = kind === 'track' ? [review.artist && review.artist + ' ' + title, title]
    : [title, review.artist && title + ' ' + review.artist, isAlbumProvider(provider) && review.artist];
  return [...new Set(terms.filter((term): term is string => typeof term === 'string' && term.trim().length >= 2 && term.length <= 160))];
}

export async function providerDiscography(actions: MusicRequestActions, name: string, artist: ArtistCandidate | undefined, offset: number, provider: AlbumProvider = 'lidarr') {
  const page = await actions.search(provider, 'album', artist?.name ?? name, offset);
  const items = new Map<string,CatalogRow>();
  for (const row of page.items) {
    const id = row.musicBrainzArtistId;
    if (!id || !mbid.test(id) || !row.artist || artist && id !== artist.id) continue;
    if (!artist) items.set(id, { id, title:row.artist, detail:'Artist', artist:{ id, name:row.artist, detail:'' } });
    else {
      const group = row.musicBrainzReleaseGroupId;
      if (group && mbid.test(group)) items.set(group, { id:group, title:row.title, detail:[row.releaseType || 'Album',row.year].filter(Boolean).join(' · '),
        release:{groupId:group,artist:row.artist,album:row.title,song:'',year:row.year?.toString()} });
    }
  }
  return { next: page.nextOffset, items:[...items.values()] };
}
