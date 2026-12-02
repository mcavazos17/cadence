import { parseSpoken, type SpokenPage, type SpokenSelection } from '../session/spoken';

/** Persist only display fields used by the audiobook player, in the validated book wire format. */
export function bookDocument(id: string, raw: unknown) {
  const page = parseSpoken(raw, { kind: 'book', id });
  return JSON.stringify({ kind: 'books', id, title: page.title, author: page.author, narrator: page.narrator,
    parts: page.items.map(part => ({ assetId: part.id, trackId: part.trackId, title: part.title,
      durationMs: part.durationSeconds === undefined ? undefined : Math.round(part.durationSeconds * 1000),
      chapters: part.chapters?.map(mark => ({ title: mark.title, startMs: Math.round(mark.startSeconds * 1000) })) ?? [] })) });
}

/** Keep full-book offsets, including parts outside the bounded player queue. */
export function bookAtPart(page: SpokenPage, bookId: string, partId: string, offline = false): SpokenSelection | undefined {
  const index = page.items.findIndex(part => part.id === partId);
  if (index < 0) return;
  const allParts = offline ? page.items.map(part => ({ ...part, trackId: part.id === partId ? undefined : null })) : page.items;
  const entry = allParts[index]!;
  return { entity: { kind: 'books', id: bookId }, mediaKind: 'audiobook', entry, allParts,
    parts: offline ? [entry] : allParts.slice(index, index + 100),
    collectionTitle: page.title || entry.title, collectionAuthor: page.author, collectionNarrator: page.narrator,
    completeBook: true, startSeconds: 0, resume: true };
}
