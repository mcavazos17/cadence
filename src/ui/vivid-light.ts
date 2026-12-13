import type { Appearance } from './palettes';

export interface DisplayedLight {
  front?: string;
  back?: string;
}

/** Only the cover selected by the authenticated artwork pipeline is eligible. */
export function localLightSource(uri: string | undefined) {
  return uri && /^(file|content):\/\//i.test(uri) ? uri : undefined;
}

export function lightLayers(display: DisplayedLight, requested: string | undefined): string[] {
  // A superseding request can retire an older crossfade. Keep at most two small textures.
  const layers = requested && requested !== display.front
    ? [display.front, requested] : [display.back, display.front];
  return layers.filter((uri): uri is string => !!uri);
}

export function lightShade(appearance: Appearance) {
  // Saturated light lives around the sleeve. Text and controls use the theme's own
  // backdrop at the header and from the title down, including over white/black covers.
  return appearance === 'light'
    ? { header: .90, art: .24, controls: .90, edge: .94 }
    : { header: .80, art: .16, controls: .81, edge: .90 };
}

export function lightGradient(background: string, appearance: Appearance) {
  const shade = lightShade(appearance);
  const tint = (amount: number) => background + Math.round(255 * amount).toString(16).padStart(2, '0');
  return `linear-gradient(180deg, ${tint(shade.header)} 0%, ${tint(shade.header)} 8%, ${tint(shade.art)} 21%, ${tint(shade.art)} 31%, ${tint(shade.controls)} 47%, ${tint(shade.controls)} 73%, ${tint(shade.edge)} 100%)`;
}
