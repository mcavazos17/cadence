import type { ViewStyle } from 'react-native';
import { palettes, type Appearance, type CadenceColors } from './palettes';

// A static tint keeps dock text readable when a white or black cover passes underneath.
export function dockTint(colors: CadenceColors, appearance: Appearance) {
  return colors.surface + (appearance === 'dark' ? 'AC' : 'BA');
}

/** The palette uses six-digit sRGB hex values. Alpha belongs to the surface, so text and artwork stay crisp. */
export function glassMaterial(colors: CadenceColors, appearance: Appearance, opaque = false) {
  const dark = appearance === 'dark';
  const cyber = colors === palettes.cyberpunk.colors;
  const playerGradient = opaque ? undefined : cyber
    ? 'linear-gradient(153deg,#124B5FE8,#0D2233F4 32%,#0B1121F7 76%,#311626F5)'
    : dark
    ? 'linear-gradient(153deg,#486B77C9,#162D3BE8 42%,#0B1925F5 85%)'
    : 'linear-gradient(153deg,#FAFFFEDE,#DCE9E8EC 42%,#F1F7F5F6 85%)';
  const surface = opaque ? colors.surface : colors.surface + (dark ? 'DB' : 'ED');
  const sheet = opaque ? colors.surface : colors.surface + (dark ? 'EA' : 'F3');
  const control = opaque ? colors.raised : colors.raised + (dark ? 'EA' : 'E5');
  const edge = opaque ? colors.border : cyber ? '#4FEAFF47' : colors.secondary + (dark ? '48' : '59');
  const highlight = opaque ? colors.border : colors.highlight + (dark ? '75' : '62');
  const panel: ViewStyle = {
    backgroundColor: surface, borderWidth: 1, borderColor: edge, borderTopColor: highlight, borderRadius: cyber ? 9 : 20,
    ...(cyber && {borderTopLeftRadius: 2, borderBottomRightRadius: 2}),
    backgroundImage: opaque ? undefined : `linear-gradient(153deg, ${colors.highlight}0E 0%, transparent 42%, ${colors.background}33 85%)`,
  };
  const pill: ViewStyle = { ...panel, backgroundColor: control, borderRadius: cyber ? 12 : 28 };
  const selectedPill: ViewStyle = {
    borderWidth: 1, borderRadius: cyber ? 12 : 28, borderColor: colors.accent, backgroundColor: colors.accent,
    ...(cyber && {borderTopLeftRadius: 2, borderBottomRightRadius: 2}),
  };
  const backdrop: ViewStyle = {
    backgroundColor: colors.background,
    backgroundImage: opaque ? undefined :
      `radial-gradient(ellipse 94% 57% at 84% 0%, ${colors.highlight}${dark ? '26' : '16'} 0%, transparent 90%), radial-gradient(ellipse 90% 48% at 6% 84%, ${colors.soft}A8 0%, transparent 95%)`,
  };
  return {
    surface, sheet, control, edge, highlight, panel, pill, selectedPill, backdrop, playerGradient,
    selectedText: colors.onAccent,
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

/** A fullscreen player has its own scroll surface. Only its toolbar can pull the window. */
export function canStartSheetPull(y: number, fullScreen: boolean, topInset: number, atTop: boolean) {
  'worklet';
  return fullScreen ? y <= topInset + 50 : y <= 48 || atTop;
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
