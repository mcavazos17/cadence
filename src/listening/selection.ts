import type { SpokenSelection } from '../session/spoken';
import type { ProgressPoint } from './types';
import { resumePositionMs } from './position';

export function resumeSpokenSelection(selection: SpokenSelection, point: ProgressPoint): SpokenSelection {
  if (!selection.resume || !point.partId || point.completed) return selection;
  const candidates = selection.allParts ?? selection.parts ?? [selection.entry];
  const index = candidates.findIndex(part => part.id === point.partId);
  if (index < 0) throw new Error('Saved part is not in this collection');
  const entry = candidates[index]!;
  const positionMs = resumePositionMs(point.positionMs, selection.entity?.kind === 'rss' || entry.kind === 'episode' ? undefined : entry.durationSeconds);
  return { ...selection, entry, startSeconds: positionMs / 1000,
    parts: selection.mediaKind === 'audiobook' ? candidates.slice(index, index + 100) : undefined };
}
