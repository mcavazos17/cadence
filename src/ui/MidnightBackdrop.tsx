import React, { memo } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useCadenceTheme } from './theme';
import { AmbientLight } from './AmbientLight';

const horizon = require('../../assets/midnight-horizon.jpg');
const dimensions = Image.resolveAssetSource(horizon);
const aspectRatio = dimensions?.width && dimensions.height ? dimensions.width / dimensions.height : 9 / 17;

/** Top-align the lit rim even in short artwork headers and on the unfolded display. */
export const MidnightBackdrop = memo(function MidnightBackdrop({ animate = true, children }: React.PropsWithChildren<{ animate?: boolean }>) {
  const { colors, cyberpunk, solidSurfaces } = useCadenceTheme();
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, overflow: 'hidden' }]}>
    {cyberpunk && !solidSurfaces && <View style={{ width: '100%', aspectRatio }}>
      <Image accessible={false} source={horizon} fadeDuration={0} style={{ width: '100%', height: '100%' }} />
      <View style={[StyleSheet.absoluteFill, {
        backgroundImage: `linear-gradient(180deg, transparent 72%, ${colors.background} 100%)`,
      }]} />
    </View>}
    {children}
    {animate && <AmbientLight />}
  </View>;
});
