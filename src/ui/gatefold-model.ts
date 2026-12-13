import type { QueueItem } from '../contracts/playback';

export interface GatefoldTrack {
  id: string;
  title: string;
  artist?: string;
  number?: number;
  disc?: number;
  durationSeconds?: number;
  available: boolean;
}

export interface GatefoldAlbum {
  albumId?: string;
  title: string;
  artist?: string;
  tracks: readonly GatefoldTrack[];
  notes?: string;
  credits?: readonly string[];
}

export interface GatefoldAdapter {
  load(item: QueueItem, isOpen: () => boolean): Promise<GatefoldAlbum>;
  play(item: QueueItem, track: GatefoldTrack, album: GatefoldAlbum): Promise<void>;
}

export interface OpenSleeve { item: QueueItem; artwork?: string }
export type SleeveView = 0 | 1 | 2;
export type InsidePage = 'notes' | 'tracks';

export function turnSleeve(view: SleeveView, distance: number, velocity: number, canceled: boolean): SleeveView {
  'worklet';
  if (canceled || Math.abs(distance) < 14 || (Math.abs(distance) < 38 && velocity * Math.sign(distance) < 520)) return view;
  return Math.max(0, Math.min(2, view - Math.sign(distance))) as SleeveView;
}

export function sleeveDimensions(width: number, height: number, fontScale: number) {
  const wide = width >= 580 && width / Math.max(1, fontScale) >= 510;
  const pageWidth = Math.max(1, Math.min((width - 32) / (wide ? 2 : 1), height * (wide ? 1.06 : 1.12), 440));
  return { wide, pageWidth, pageHeight: Math.min(height, Math.max(pageWidth, Math.min(height, 260))) };
}

/** Translate the hinge so a closed cover, both leaves, or one readable page is centered. */
export function hingeOffset(position: number, width: number, wide: boolean, page: InsidePage) {
  'worklet';
  const middle = wide ? 0 : page === 'notes' ? 1 : -1;
  return width / 2 * (position <= 1 ? -1 + position * (middle + 1) : middle + (position - 1) * (1 - middle));
}
