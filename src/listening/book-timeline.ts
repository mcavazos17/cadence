import type { SpokenSelection } from '../session/spoken';

export interface BookChapter { partId: string; title: string; start: number; end?: number; available: boolean }

export function bookTimeline(book: SpokenSelection | undefined) {
  const parts = book?.allParts ?? book?.parts ?? (book ? [book.entry] : []);
  const chapters: BookChapter[] = [], offsets = new Map<string, number>();
  let elapsed: number | undefined = 0;
  for (const part of parts) {
    if (elapsed !== undefined) offsets.set(part.id, elapsed);
    const marks = [...(part.chapters ?? [])];
    if (!marks.length || marks[0]!.startSeconds > 0) marks.unshift({ title: part.title, startSeconds: 0 });
    marks.forEach((mark, i) => chapters.push({ partId: part.id, title: mark.title, start: mark.startSeconds,
      end: marks[i + 1]?.startSeconds ?? part.durationSeconds, available: part.trackId !== null }));
    elapsed = elapsed !== undefined && part.durationSeconds !== undefined ? elapsed + part.durationSeconds : undefined;
  }
  return { chapters, offsets, hasChapterMarks: parts.some(part => !!part.chapters?.length), duration: book?.completeBook ? elapsed : undefined };
}

/** Map each physical file to its position in the full chapter and time line. */
export function bookTimings(book: SpokenSelection) {
  const result = new Map<string, NonNullable<import('../contracts/playback').QueueItem['bookTiming']>>();
  if (book.mediaKind !== 'audiobook' || !book.completeBook) return result;
  const { chapters, offsets, duration } = bookTimeline(book);
  const starts = new Map<string, number[]>();
  chapters.forEach((chapter, index) => {
    let marks = starts.get(chapter.partId);
    if (!marks) {
      marks = []; starts.set(chapter.partId, marks);
      result.set(chapter.partId, { firstChapter: index + 1, starts: marks, totalChapters: chapters.length,
        offset: offsets.get(chapter.partId), duration });
    }
    marks.push(chapter.start);
  });
  return result;
}
