import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { Label } from './components';
import { Icon, type IconName } from './Icons';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';

export type Destination = 'home' | 'search' | 'library' | 'more';
const tabs: readonly { kind: Destination; label: string; icon: IconName }[] = [
  { kind: 'home', label: 'Home', icon: 'home' }, { kind: 'search', label: 'Search', icon: 'search' },
  { kind: 'library', label: 'Library', icon: 'library' }, { kind: 'more', label: 'More', icon: 'grid' },
];

export function CadenceTabBar({ value, onChange }: { value: Destination; onChange: (value: Destination) => void }) {
  const { colors, material, reducedMotion } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 360;
  return <View accessibilityRole="tablist" style={[styles.dock, material.panel, styles.dockShape]}>
    {tabs.map(tab => {
      const active = tab.kind === value;
      return <Animated.View key={tab.kind} layout={reducedMotion ? undefined : tabLayout} style={[styles.cell, active && styles.activeCell]}>
        <MotionPressable accessibilityRole="tab" accessibilityLabel={tab.label} accessibilityState={{ selected: active }}
          onPress={() => onChange(tab.kind)} style={[styles.tab, active && !compact && styles.horizontal]}>
          {active && <Animated.View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none"
            entering={reducedMotion ? undefined : selectFade} style={[StyleSheet.absoluteFill, material.selectedPill]} />}
          <Icon name={tab.icon} size={20} color={active ? material.selectedText : colors.text} />
          {(active || !compact) && <Label style={[styles.label, active && { color: material.selectedText, fontWeight: '700' }]}>{tab.label}</Label>}
        </MotionPressable>
      </Animated.View>;
    })}
  </View>;
}
const tabLayout = LinearTransition.duration(190);
const selectFade = FadeIn.duration(110);
const styles = StyleSheet.create({
  dock: { flexDirection: 'row', width: '96%', maxWidth: 540, marginTop: 4, marginBottom: 5, padding: 4, alignSelf: 'center' },
  dockShape: { borderRadius: 36 },
  cell: { flex: 1, minWidth: 48 }, activeCell: { flex: 1.5 },
  tab: { minHeight: 48, paddingHorizontal: 3, paddingVertical: 3, alignItems: 'center', justifyContent: 'center', gap: 2 },
  horizontal: { flexDirection: 'row', gap: 6 },
  label: { flexShrink: 1, fontSize: 12, lineHeight: 16, textAlign: 'center' },
});
