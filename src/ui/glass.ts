import type { Appearance, CadenceColors } from './palettes';

/** The palette uses six-digit sRGB hex values. Alpha belongs to the surface, so text and artwork stay crisp. */
export function glassMaterial(colors: CadenceColors, appearance: Appearance) {
  const dark = appearance === 'dark';
  return {
    surface: colors.surface + (dark ? 'D4' : 'E3'),
    sheet: colors.surface + (dark ? 'E8' : 'EF'),
    control: colors.raised + (dark ? 'B8' : 'D9'),
    edge: dark ? '#FFFFFF38' : '#24383133',
    highlight: dark ? '#FFFFFF52' : '#FFFFFFDB',
    scrim: dark ? '#03081066' : '#0B182C40',
    handle: dark ? '#E4E8E9A6' : '#273B4299',
  };
}

/** Dialog coordinates start at the top of the edge-to-edge window. Apply IME occlusion only once
 * on devices where Android has already resized the dialog. The surface extends under the home indicator. */
export function sheetGeometry(windowHeight: number, top: number, bottom: number, keyboardTop?: number) {
  const viewport = Math.min(windowHeight, keyboardTop ?? windowHeight);
  const safeBottom = keyboardTop === undefined ? bottom : 0;
  const available = Math.max(0, viewport - top - safeBottom);
  return { maxHeight: Math.min(Math.floor(viewport * .85), Math.round(available * .85) + safeBottom), offset: windowHeight - viewport, safeBottom };
}

/** Decide once from the first purposeful movement, before the scroll view takes the touch. */
export function sheetPullIntent(dx: number, dy: number): 'pending' | 'pull' | 'scroll' {
  'worklet';
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return 'pending';
  return dy > Math.abs(dx) * 1.25 ? 'pull' : 'scroll';
}

export function shouldDismissSheet(distance: number, velocity: number, height: number) {
  'worklet';
  const commitDistance = Math.max(54, Math.min(120, height * .18));
  return distance >= commitDistance || (distance >= 24 && velocity >= .85);
}
