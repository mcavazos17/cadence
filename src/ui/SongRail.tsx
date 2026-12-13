import React, { memo, useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useCadenceTheme } from './theme';

// Draw one path per layer so the native driver moves the waveform without JS work per frame.
const spacing = 5;
const amplitudes = [2, 2, 3, 5, 8, 10, 7, 5, 4, 2, 4, 3, 2, 2, 3, 4];
const period = spacing * amplitudes.length;

/** One repeating groove, clipped at the playhead. The native slider above owns all input. */
export const SongRail = memo(function SongRail({ identity, seconds, duration, running, rate = 1, compact = false }: {
  identity: string; seconds: number; duration: number; running: boolean; rate?: number; compact?: boolean;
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
  }, [identity, head, ratio, duration, rate, animate]);
  useEffect(() => {
    phase.setValue(0);
    if (!animate) return;
    const motion = Animated.loop(Animated.timing(phase, { toValue: -period, duration: 2600,
      easing: Easing.linear, useNativeDriver: true, isInteraction: false }));
    motion.start();
    return () => motion.stop();
  }, [phase, animate]);
  const offset = useMemo(() => Animated.multiply(head, width), [head, width]);
  const clip = useMemo(() => Animated.subtract(offset, width), [offset, width]);
  const anchor = useMemo(() => Animated.multiply(clip, -1), [clip]);
  const playedPosition = useMemo(() => Animated.add(anchor, phase), [anchor, phase]);
  const unplayedPosition = useMemo(() => Animated.multiply(offset, -1), [offset]);
  const path = useMemo(() => Array.from({length: Math.ceil((width + period) / spacing)}, (_, i) => {
    const amplitude = amplitudes[i % amplitudes.length]!;
    return `M${i * spacing + 1.5} ${12 - amplitude}v${2 * amplitude}`;
  }).join(' '), [width]);
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.bounds, compact && styles.compact]} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    {width > 0 && <>
      <View style={styles.crop}>
        <Animated.View style={[styles.crop, { transform: [{ translateX: offset }] }]}>
          <Animated.View style={{ width, transform: [{ translateX: unplayedPosition }] }}>
            <Svg width={width} height={24}><Path d={path} stroke={colors.secondary} strokeOpacity={.52} strokeWidth={2.7} strokeLinecap="round" /></Svg>
          </Animated.View>
        </Animated.View>
        <Animated.View style={[styles.crop, { transform: [{ translateX: clip }] }]}>
          <Animated.View style={{ width: width + period, transform: [{ translateX: playedPosition }] }}>
            <Svg width={width + period} height={24}><Path d={path} stroke={colors.accent} strokeWidth={2.7} strokeLinecap="round" /></Svg>
          </Animated.View>
        </Animated.View>
      </View>
      {!compact && <Animated.View style={[styles.head, { backgroundColor: colors.text, transform: [{ translateX: offset }] }]} />}
    </>}
  </View>;
});

const styles = StyleSheet.create({
  bounds: { position: 'absolute', top: 12, height: 24, left: 16, right: 16 },
  compact:{top:-4,left:0,right:4,transform:[{scaleY:.66}]},
  crop: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  head: { position: 'absolute', left: -5, top: 7, height: 10, width: 10, borderRadius: 5 },
});
