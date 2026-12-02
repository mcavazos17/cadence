import type { ViewStyle } from 'react-native';
import type { Appearance, CadenceColors } from './palettes';

/** The palette uses six-digit sRGB hex values. Alpha belongs to the surface, so text and artwork stay crisp. */
export function glassMaterial(colors: CadenceColors, appearance: Appearance, opaque = false) {
  const dark = appearance === 'dark';
  const surface = opaque ? colors.surface : colors.surface + (dark ? 'DB' : 'ED');
  const sheet = opaque ? colors.surface : colors.surface + (dark ? 'EA' : 'F3');
  const control = opaque ? colors.raised : colors.raised + (dark ? 'EA' : 'E5');
  const edge = opaque ? colors.border : colors.secondary + (dark ? '48' : '59');
  const highlight = opaque ? colors.border : colors.highlight + (dark ? '75' : '62');
  const panel: ViewStyle = {
    backgroundColor: surface, borderWidth: 1, borderColor: edge, borderTopColor: highlight, borderRadius: 20,
    backgroundImage: opaque ? undefined : `linear-gradient(140deg, ${colors.highlight}0E 0%, transparent 46%, ${colors.background}29 100%)`,
  };
  const pill: ViewStyle = { ...panel, backgroundColor: control, borderRadius: 28 };
  const selectedPill: ViewStyle = {
    borderWidth: 1, borderRadius: 28, borderColor: colors.highlight, backgroundColor: colors.highlight,
    backgroundImage: opaque ? undefined : `linear-gradient(145deg, ${dark ? '#FFFFFF60' : '#FFFFFF09'} 0%, transparent 36%, #00000024 100%)`,
  };
  const backdrop: ViewStyle = {
    backgroundColor: colors.background,
    backgroundImage: opaque ? undefined :
      `radial-gradient(ellipse 94% 57% at 84% 0%, ${colors.highlight}${dark ? '26' : '16'} 0%, transparent 90%), radial-gradient(ellipse 90% 48% at 6% 84%, ${colors.soft}A8 0%, transparent 95%)`,
  };
  return {
    surface, sheet, control, edge, highlight, panel, pill, selectedPill, backdrop,
    selectedText: dark ? '#08131A' : '#FFFFFF',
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
