import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, I18nManager, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Label } from './components';
import { glassMaterial } from './glass';
import { mediaSections, type LibraryKind } from './HomePane';
import { Icon, type IconName } from './Icons';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';

type Destination = LibraryKind | 'more';
const tabs: readonly { kind: Destination; label: string; icon: IconName }[] = [
  ...mediaSections, { kind: 'more', label: 'More', icon: 'grid' },
];
const native = { useNativeDriver: true, isInteraction: false } as const;
const glide = Easing.bezier(.19, .8, .23, 1);

export function CadenceTabBar({ value, onChange }: {
  value: Destination; onChange: (value: Destination) => void;
}) {
  const { colors, appearance, reducedMotion } = useCadenceTheme();
  const { fontScale } = useWindowDimensions();
  const glass = glassMaterial(colors, appearance);
  const index = tabs.findIndex(tab => tab.kind === value);
  const [position] = useState(() => new Animated.Value(index));
  const [beat] = useState(() => new Animated.Value(1));
  const previousIndex = useRef(index);
  const [span, setSpan] = useState(0);

  useLayoutEffect(() => {
    const changed = previousIndex.current !== index;
    previousIndex.current = index;
    if (reducedMotion || !changed) {
      position.setValue(index);
      beat.setValue(1);
      return;
    }
    beat.setValue(0);
    const move = Animated.parallel([
      Animated.timing(position, { toValue: index, duration: 250, easing: glide, ...native }),
      Animated.timing(beat, { toValue: 1, duration: 340, easing: Easing.linear, ...native }),
    ]);
    move.start();
    return () => move.stop();
  }, [index, reducedMotion, position, beat]);

  // Derive travel from the dock itself so the pill still meets each hit target after unfolding.
  const distance = span * (tabs.length - 1) / (2 * tabs.length);
  const direction = I18nManager.isRTL ? -1 : 1;
  const travel = useMemo(() => position.interpolate({
    inputRange: [0, tabs.length - 1], outputRange: [-direction * distance, direction * distance],
  }), [position, direction, distance]);
  const meter = useMemo(() => [0.52, 0.64, 0.76].map((peak, bar) => beat.interpolate({
    inputRange: [0, .27, peak, 1], outputRange: [1, 1, bar === 1 ? 3.6 : 2.25, 1],
  })), [beat]);

  return <View style={styles.gutter}>
    <View accessibilityRole="tablist" style={[styles.dock, { borderColor: glass.edge, backgroundColor: glass.control }]}>
      <View style={styles.row} onLayout={({ nativeEvent: { layout } }) => setSpan(layout.width)}>
        {span > 0 && <View pointerEvents="none" accessible={false} accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.center]}>
          <Animated.View style={[styles.slot, { transform: [{ translateX: travel }] }]}>
            <View style={[styles.pill, { backgroundColor: colors.soft, borderColor: glass.edge }]}>
              <View style={styles.meter}>
                {meter.map((scaleY, bar) => <Animated.View key={bar} style={[styles.mark, {
                  backgroundColor: colors.accent, transform: [{ scaleY }],
                }]} />)}
              </View>
            </View>
          </Animated.View>
        </View>}
        {tabs.map(tab => {
          const active = tab.kind === value;
          return <MotionPressable key={tab.kind} accessibilityRole="tab" accessibilityLabel={tab.label}
            accessibilityState={{ selected: active }} onPress={() => onChange(tab.kind)}
            style={[styles.tab, !span && active && { backgroundColor: colors.soft }]}>
            <Icon name={tab.icon} size={21} color={active ? colors.accent : colors.secondary} />
            <Label tone={active ? 'accent' : 'secondary'} style={styles.label}>
              {fontScale > 1.25 && tab.kind === 'books' ? 'Audio\u200bbooks' : tab.label}
            </Label>
          </MotionPressable>;
        })}
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  gutter: { marginHorizontal: 8, marginBottom: 3, alignItems: 'center' },
  dock: { width: '100%', maxWidth: 650, borderRadius: 23, borderWidth: StyleSheet.hairlineWidth, padding: 3 },
  row: { flexDirection: 'row' },
  center: { alignItems: 'center', justifyContent: 'center' },
  slot: { width: '25%', height: '100%', paddingHorizontal: 1 },
  pill: { flex: 1, borderRadius: 19, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'flex-end', alignItems: 'center' },
  meter: { height: 8, marginBottom: 1, flexDirection: 'row', alignItems: 'center', gap: 2 },
  mark: { width: 4, height: 2, borderRadius: 1 },
  tab: { flex: 1, minWidth: 0, minHeight: 54, paddingTop: 4, paddingBottom: 9, paddingHorizontal: 2,
    alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: 19 },
  label: { fontSize: 11, lineHeight: 15, fontWeight: '600', textAlign: 'center' },
});
