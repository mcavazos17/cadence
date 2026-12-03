/** Leave the unfolded canvas to the active medium's own list/detail layout. */
export function mediaRailWidth(availableWidth: number, fontScale: number): number | undefined {
  if (!Number.isFinite(availableWidth) || !Number.isFinite(fontScale) || availableWidth < 700 || fontScale >= 1.5 || fontScale <= 0) return undefined;
  return Math.ceil(84 * Math.max(1, fontScale));
}

export const albumGridGap = 16;
export function artistAlbumLayout(width: number, fontScale: number) {
  const available = Math.max(1, width - 40);
  const minSize = Math.max(132, Math.min(240, 132 * fontScale));
  const columns = Math.max(1, Math.min(5, Math.floor((available + albumGridGap) / (minSize + albumGridGap))));
  return { columns, size: Math.floor((available - albumGridGap * (columns - 1)) / columns) };
}
