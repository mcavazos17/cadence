import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useCadenceTheme } from './theme';

export function SkeletonBlock({ style }: { style: StyleProp<ViewStyle> }) {
  const { colors } = useCadenceTheme();
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[{ backgroundColor: colors.raised, borderRadius: 5 }, style]} />;
}

/** One loading announcement per region. The shapes have no actions or animation timers. */
export function SkeletonGroup({ label, style, children }: React.PropsWithChildren<{ label: string; style?: StyleProp<ViewStyle> }>) {
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityState={{ busy: true }} pointerEvents="none" style={style}>{children}</View>;
}
