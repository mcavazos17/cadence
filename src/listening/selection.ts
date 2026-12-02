import type { SpokenSelection } from '../session/spoken';
import type { ProgressPoint } from './types';
import { resumePositionMs } from './position';

export function resumeSpokenSelection(selection: SpokenSelection, point: ProgressPoint): SpokenSelection {
  if (!selection.resume) return selection;
  if (point.completed) {
    const parts = selection.allParts ?? selection.parts ?? [selection.entry];
    return { ...selection, entry: parts[0] ?? selection.entry, startSeconds: 0,
      parts: selection.mediaKind === 'audiobook' ? parts.slice(0, 100) : undefined };
  }
  if (!point.partId) return selection;
  const candidates = selection.allParts ?? selection.parts ?? [selection.entry];
  const index = candidates.findIndex(part => part.id === point.partId);
  if (index < 0) throw new Error('Saved part is not in this collection');
  const entry = candidates[index]!;
  const positionMs = resumePositionMs(point.positionMs, selection.entity?.kind === 'rss' || entry.kind === 'episode' ? undefined : entry.durationSeconds);
  return { ...selection, entry, startSeconds: positionMs / 1000,
    parts: selection.mediaKind === 'audiobook' ? candidates.slice(index, index + 100) : undefined };
}
