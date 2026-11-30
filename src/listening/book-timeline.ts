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
