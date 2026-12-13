import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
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

export function MediaRowsSkeleton({ label }: { label: string }) {
  return <SkeletonGroup label={label}>
    {(['68%', '51%', '62%'] as const).map(width => <View key={width} style={styles.row}>
      <SkeletonBlock style={styles.cover} />
      <View style={styles.copy}><SkeletonBlock style={{width, height:15}} /><SkeletonBlock style={styles.byline} /></View>
    </View>)}
  </SkeletonGroup>;
}
const styles = StyleSheet.create({
  row: {minHeight:74, flexDirection:'row', alignItems:'center', gap:14},
  cover: {height:52, width:52, borderRadius:10}, copy:{flex:1, gap:8}, byline:{height:11, width:'38%'},
});
