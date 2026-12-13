import React, { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';
import { GestureDetector, type PanGestureConfig, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useCadenceTheme } from './theme';

const settle = { stiffness: 240, damping: 23, mass: 0.7 };
const angle = 15;

function axis(touch: number, size: number) {
  'worklet';
  return Math.max(-1, Math.min(1, 2 * touch / size - 1));
}

export function VividSleeve({ size, children }: React.PropsWithChildren<{ size: number }>) {
  const { reducedMotion, solidSurfaces } = useCadenceTheme();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [screenReader, setScreenReader] = useState(true);
  useEffect(() => {
    let pending = true;
    const reader = AccessibilityInfo.addEventListener('screenReaderChanged', value => {
      pending = false;
      setScreenReader(value);
    });
    void AccessibilityInfo.isScreenReaderEnabled().then(value => {
      if (pending) setScreenReader(value);
    }).catch(() => {});
    const lifecycle = AppState.addEventListener('change', state => setForeground(state === 'active'));
    setForeground(AppState.currentState === 'active');
    return () => { pending = false; reader.remove(); lifecycle.remove(); };
  }, []);

  const enabled = foreground && !reducedMotion && !screenReader;
  const x = useSharedValue(0), y = useSharedValue(0), light = useSharedValue(0);
  useEffect(() => () => {
    cancelAnimation(x); cancelAnimation(y); cancelAnimation(light);
    x.set(0); y.set(0); light.set(0);
  }, [enabled, size, x, y, light]);

  // The untransformed hit surface keeps the touch coordinates stable. An ordinary
  // vertical swipe fails before activation so the player can scroll or dismiss.
  const gestureConfig = useMemo<PanGestureConfig>(() => ({
    enabled, maxPointers: 1, activeOffsetX: [-12, 12], failOffsetY: [-8, 8],
    onActivate: event => {
      'worklet';
      x.set(axis(event.x, size)); y.set(axis(event.y, size));
      light.set(withTiming(1, { duration: 110 }));
    },
    onUpdate: event => {
      'worklet';
      x.set(axis(event.x, size)); y.set(axis(event.y, size));
    },
    onDeactivate: () => {
      'worklet';
      x.set(withSpring(0, settle)); y.set(withSpring(0, settle));
      light.set(withTiming(0, { duration: 210 }));
    },
  }), [enabled, size, x, y, light]);
  const pan = usePanGesture(gestureConfig);
  const face = useAnimatedStyle(() => {
    const horizontal = x.get(), vertical = y.get();
    if (!enabled || (horizontal === 0 && vertical === 0)) return { transform: [] };
    return { transform: [{ perspective: Math.max(500, size * 3) },
      { rotateY: `${horizontal * angle}deg` }, { rotateX: `${-vertical * angle}deg` }] };
  });
  const reflection = useAnimatedStyle(() => ({
    opacity: enabled && !solidSurfaces ? light.get() : 0,
    transform: [{ translateX: x.get() * size * 0.46 }, { translateY: y.get() * size * 0.20 }],
  }));

  return <GestureDetector gesture={pan}>
    <View collapsable={false} accessible={false} style={{ width: size, height: size }}>
      <Animated.View style={[styles.face, face]}>
        {children}
        {enabled && !solidSurfaces && <Animated.View pointerEvents="none" accessible={false}
          importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
          style={[styles.sheen, reflection]} />}
      </Animated.View>
    </View>
  </GestureDetector>;
}

const styles = StyleSheet.create({
  face: { flex: 1, overflow: 'hidden', borderRadius: 14 },
  sheen: {
    position: 'absolute', left: '-50%', right: '-50%', top: '-25%', bottom: '-25%',
    backgroundImage: 'linear-gradient(116deg, transparent 26%, rgba(172,202,255,0.07) 38%, rgba(255,246,231,0.32) 48%, rgba(255,228,210,0.12) 53%, transparent 66%)',
  },
});
