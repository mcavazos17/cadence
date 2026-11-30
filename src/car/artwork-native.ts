import { artworkScope, fetchArtwork, knownTrackAlbum, rememberTrackAlbum } from '../artwork/cache';
import { session } from '../session/native';
import { parseSpoken } from '../session/spoken';
import { CarArtwork, type CarCover } from './artwork';

async function load(scope: string, cover: CarCover) {
  let { kind, id } = cover;
  if (kind === 'imported-show') {
    const show = parseSpoken(await session.requestCatalog('/spoken/shows/' + id), {kind:'show',id});
    const track = show.items.find(part => part.trackId)?.trackId;
    if (!track) return;
    kind = 'tracks'; id = track;
  } else if (kind === 'album-for-track') {
    let album = knownTrackAlbum(scope, id);
    if (!album) {
      rememberTrackAlbum(scope, id, await session.requestCatalog('/tracks/' + id));
      album = knownTrackAlbum(scope, id);
    }
    if (!album) return;
    kind = 'albums'; id = album;
  }
  if (artworkScope() !== scope) return;
  return fetchArtwork(scope, kind, id, 320, true);
}

export const createCarArtwork = (digest: (value: string) => string) => new CarArtwork(artworkScope, digest, load);
