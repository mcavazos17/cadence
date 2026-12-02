import React, { memo } from 'react';
import Svg, { Path, SvgXml } from 'react-native-svg';
import pulse from '../../assets/pulse.json';
import feather from './vendor/feather-icons.json';

export type IconName = keyof typeof feather;
/** Local, pinned Feather 4.29.2 assets; no font load or network request. */
export const Icon = memo(function Icon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  return <SvgXml xml={feather[name]} width={size} height={size} color={color} accessible={false} importantForAccessibility="no-hide-descendants" />;
});

/** Original approved Cadence identity, independent of the standard icon set. */
export function CadenceMark({ size = 30, color }: { size?: number; color?: string }) {
  return <Svg width={size} height={size} viewBox={color ? pulse.viewBox : "-100 -115 710 710"} accessible={false} importantForAccessibility="no-hide-descendants">
    {!color && <Path fill={pulse.background} d="M-100 38Q-100 -115 53 -115H457Q610 -115 610 38V442Q610 595 457 595H53Q-100 595 -100 442Z" />}
    <Path fill={color ?? pulse.ink} d={pulse.path} />
  </Svg>;
}
