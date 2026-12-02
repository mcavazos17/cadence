import React from 'react';
import { StyleSheet, View } from 'react-native';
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
  const { colors } = useCadenceTheme();
  return <View accessibilityRole="tablist" style={[styles.dock, { borderColor: colors.border, backgroundColor: colors.background }]}>
    {tabs.map(tab => <MotionPressable key={tab.kind} accessibilityRole="tab" accessibilityLabel={tab.label}
      accessibilityState={{ selected: tab.kind === value }} onPress={() => onChange(tab.kind)} style={styles.tab}>
      <Icon name={tab.icon} size={22} color={tab.kind === value ? colors.accent : colors.text} />
      <Label tone={tab.kind === value ? 'accent' : 'primary'} style={styles.label}>{tab.label}</Label>
    </MotionPressable>)}
  </View>;
}
const styles = StyleSheet.create({
  dock: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minWidth: 0, minHeight: 58, alignItems: 'center', justifyContent: 'center', gap: 4 },
  label: { fontSize: 12, lineHeight: 17, fontWeight: '600', textAlign: 'center' },
});
