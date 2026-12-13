import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, { cancelAnimation, Easing as MotionEasing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useCadenceTheme } from './theme';

const AnimatedControl = Animated.createAnimatedComponent(Pressable);
const settle = Easing.out(Easing.cubic);
const sceneEase = MotionEasing.out(MotionEasing.cubic);
const native = { useNativeDriver: true, isInteraction: false } as const;

/** Keep the touch target and its children mounted when accessibility preferences change. */
export function MotionPressable({ style, disabled, onPressIn, onPressOut, pressScale = .965, ...props }: Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>; pressScale?: number;
}) {
  const { reducedMotion, cyberpunk } = useCadenceTheme();
  const [feedback] = useState(() => new Animated.Value(0));
  const restingOpacity = reducedMotion ? StyleSheet.flatten(style)?.opacity ?? 1 : 1;
  const feedbackStyle = useMemo(() => reducedMotion
    ? { opacity: feedback.interpolate({ inputRange: [0, 1], outputRange: [restingOpacity, restingOpacity * .75] }) }
    : { transform: [{ scale: feedback.interpolate({ inputRange: [0, 1], outputRange: [1, pressScale] }) },
        ...(cyberpunk ? [{translateX: feedback.interpolate({inputRange:[0,.6,1],outputRange:[0,2,1]})}] : [])] },
  [cyberpunk, feedback, pressScale, reducedMotion, restingOpacity]);
  useEffect(() => {
    feedback.setValue(0);
    return () => feedback.stopAnimation();
  }, [reducedMotion, disabled, feedback]);
  return <AnimatedControl {...props} disabled={disabled} style={[style, feedbackStyle]}
    onPressIn={event => {
      if (reducedMotion) feedback.setValue(1);
      else Animated.timing(feedback, { toValue: 1, duration: cyberpunk ? 58 : 80, easing: settle, ...native }).start();
      onPressIn?.(event);
    }}
    onPressOut={event => {
      if (reducedMotion) feedback.setValue(0);
      else if (cyberpunk) Animated.timing(feedback,{toValue:0,duration:105,easing:settle,...native}).start();
      else Animated.spring(feedback, { toValue: 0, stiffness: 465, damping: 33, mass: .68, ...native }).start();
      onPressOut?.(event);
    }} />;
}

export type SceneVariant = 'tab' | 'media' | 'push' | 'sheet' | 'artwork';
export function MotionScene({ destination, children, style, variant = 'tab', direction = 1, animateOnMount = false, onSettled }: React.PropsWithChildren<{
  destination: string; style?: StyleProp<ViewStyle>; variant?: SceneVariant; direction?: 1 | -1; animateOnMount?: boolean; onSettled?: () => void;
}>) {
  const { reducedMotion } = useCadenceTheme();
  const progress = useSharedValue(animateOnMount && !reducedMotion ? 0 : 1);
  const previous = useRef<string | undefined>(animateOnMount ? undefined : destination);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  useLayoutEffect(() => {
    const changed = previous.current !== destination;
    previous.current = destination;
    if (!changed || reducedMotion) { progress.set(1); settled.current?.(); return; }
    progress.set(0);
    const duration = variant === 'media' ? 255 : variant === 'sheet' ? 250 : variant === 'artwork' ? 220 : 190;
    let current = true;
    const completed = settled.current;
    const notify = () => { if (current) completed?.(); };
    progress.set(withTiming(1, { duration, easing: sceneEase }, completed ? finished => {
      'worklet';
      if (finished) scheduleOnRN(notify);
    } : undefined));
    return () => { current = false; cancelAnimation(progress); };
  }, [destination, reducedMotion, progress, variant]);
  const transitionStyle = useAnimatedStyle<ViewStyle>(() => {
    const fraction = progress.get();
    const remaining = 1 - fraction;
    if (variant === 'media') return {
      opacity: .84 + .16 * Math.min(1, fraction / .6),
      transform: [{ translateX: direction * 16 * remaining }],
    };
    const opacity = 1 - remaining * (variant === 'artwork' ? .55 : .28);
    const distance = variant === 'sheet' ? 26 : variant === 'push' ? 20 : 9;
    const offset = direction * distance * remaining;
    if (variant === 'sheet') return {opacity, transform: [{translateY: offset}]};
    if (variant === 'artwork') return {opacity, transform: [{scale: 1 - .015 * remaining}]};
    return {opacity, transform: [{translateX: offset}]};
  }, [progress, variant, direction]);
  return <Reanimated.View style={[style, !reducedMotion && transitionStyle]}>{children}</Reanimated.View>;
}

/** A decorative native-driven surface behind a tab, chip or queue row. */
export function MotionSelection({ active, children, style }: React.PropsWithChildren<{ active: boolean; style?: StyleProp<ViewStyle> }>) {
  const { colors, reducedMotion } = useCadenceTheme();
  const [opacity] = useState(() => new Animated.Value(active ? 1 : 0));
  useLayoutEffect(() => {
    const toValue = active ? 1 : 0;
    if (reducedMotion) { opacity.setValue(toValue); return; }
    const change = Animated.timing(opacity, {toValue, duration: active ? 150 : 110, easing: settle, ...native});
    change.start();
    return () => change.stop();
  }, [active, opacity, reducedMotion]);
  return <Animated.View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, {backgroundColor: colors.soft}, style, {opacity}]}>{children}</Animated.View>;
}
