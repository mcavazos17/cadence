/** Leave the unfolded canvas to the active medium's own list/detail layout. */
export function mediaRailWidth(availableWidth: number, fontScale: number): number | undefined {
  if (!Number.isFinite(availableWidth) || !Number.isFinite(fontScale) || availableWidth < 700 || fontScale >= 1.5 || fontScale <= 0) return undefined;
  return Math.ceil(84 * Math.max(1, fontScale));
}
