import React, { memo, useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useCadenceTheme } from './theme';

const period = 36;
const segment = 'c4 0 5 -7 9 -7s5 14 9 14 5 -10 9 -10 5 3 9 3';

/** One repeating groove, clipped at the playhead. The native slider above owns all input. */
export const SongRail = memo(function SongRail({ seconds, duration, running, rate = 1, compact = false, straight = false }: {
  seconds: number; duration: number; running: boolean; rate?: number; compact?: boolean; straight?: boolean;
}) {
  const { colors, reducedMotion } = useCadenceTheme();
  const [width, setWidth] = useState(0);
  const ratio = duration > 0 ? Math.max(0, Math.min(1, seconds / duration)) : 0;
  const [head] = useState(() => new Animated.Value(ratio));
  const [phase] = useState(() => new Animated.Value(0));
  const animate = running && !reducedMotion && duration > 0;
  useEffect(() => {
    head.setValue(ratio);
    if (!animate || ratio >= 1) return;
    // Continue briefly between player samples. A stalled or disconnected clock must stop advancing.
    const advance = Math.min(1 - ratio, rate / duration);
    const motion = Animated.timing(head, { toValue: ratio + advance, duration: advance * duration / rate * 1000,
      easing: Easing.linear, useNativeDriver: true, isInteraction: false });
    motion.start();
    return () => motion.stop();
  }, [head, ratio, duration, rate, animate]);
  useEffect(() => {
    phase.setValue(0);
    if (!animate || straight) return;
    const motion = Animated.loop(Animated.timing(phase, { toValue: -period, duration: 1500,
      easing: Easing.linear, useNativeDriver: true, isInteraction: false }));
    motion.start();
    return () => motion.stop();
  }, [phase, animate, straight]);
  const offset = useMemo(() => Animated.multiply(head, width), [head, width]);
  const clip = useMemo(() => Animated.subtract(offset, width), [offset, width]);
  const path = useMemo(() => 'M0 12' + segment.repeat(Math.ceil(width / period) + 1), [width]);
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.bounds, compact && styles.compact]} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    {width > 0 && <>
      <View style={styles.crop}>
        <Animated.View style={[styles.remainder, { backgroundColor: colors.secondary, transform: [{ translateX: offset }] }]} />
        <Animated.View style={[styles.crop, { transform: [{ translateX: clip }] }]}>
          {straight ? <View style={[styles.remainder, { backgroundColor: colors.accent }]} /> : <Animated.View style={{ width: width + period, transform: [{ translateX: phase }] }}>
            <Svg width={width + period} height={24}><Path d={path} stroke={colors.accent} strokeWidth={2.5} fill="none" /></Svg>
          </Animated.View>}
        </Animated.View>
      </View>
      <Animated.View style={[styles.head, straight && styles.roundHead, { backgroundColor: colors.text, transform: [{ translateX: offset }] }]} />
    </>}
  </View>;
});

const styles = StyleSheet.create({
  bounds: { position: 'absolute', top: 12, height: 24, left: 16, right: 16 },
  compact: { top: -7, left: 8, right: 8, transform: [{ scaleY: .42 }] },
  crop: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  remainder: { position: 'absolute', left: 0, right: 0, top: 11, height: 2, borderRadius: 1 },
  head: { position: 'absolute', left: -3, top: 2, height: 20, width: 6, borderRadius: 3 },
  roundHead: { left: -5, top: 7, width: 10, height: 10, borderRadius: 5 },
});
