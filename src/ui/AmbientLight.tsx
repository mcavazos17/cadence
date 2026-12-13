import React, { memo, useEffect, useState } from 'react';
import { AppState, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useCadenceTheme } from './theme';

/** A single moving wash behind the content. Only its transform changes each frame. */
export const AmbientLight = memo(function AmbientLight() {
  const { colors, appearance, solidSurfaces, reducedMotion } = useCadenceTheme();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const phase = useSharedValue(0);
  const { width, height } = useWindowDimensions();
  const dx = Math.min(width * 0.14, 76);
  const dy = Math.min(height * 0.08, 64);
  useEffect(() => {
    const update = () => setActive(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', update);
    update();
    return () => subscription.remove();
  }, []);
  const enabled = !reducedMotion && !solidSurfaces;
  useEffect(() => {
    if (active && enabled) {
      phase.value = withRepeat(withTiming(1, { duration: 11500, easing: Easing.inOut(Easing.sin) }), -1, true);
    }
    return () => { cancelAnimation(phase); phase.value = 0; };
  }, [active, enabled, phase]);
  const drift = useAnimatedStyle(() => ({
    transform: [{ translateX: (phase.value * 2 - 1) * dx }, { translateY: (1 - phase.value * 2) * dy }],
  }));
  if (!enabled) return null;
  const tint = appearance === 'dark' ? '32' : '20';
  // The colors stay fixed during a drift. Let Android translate the painted
  // layer instead of shading two screen-sized gradients on each display frame.
  return <Animated.View renderToHardwareTextureAndroid={active} pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, {
    left: -dx, right: -dx, top: -dy, bottom: -dy,
    backgroundImage: `radial-gradient(ellipse 62% 40% at 67% 25%, ${colors.highlight}${tint} 0%, transparent 100%), radial-gradient(ellipse 55% 34% at 16% 81%, ${colors.soft}80 0%, transparent 100%)`,
  }, drift]} />;
});
