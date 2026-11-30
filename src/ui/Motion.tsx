import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useCadenceTheme } from './theme';

const AnimatedControl = Animated.createAnimatedComponent(Pressable);
const settle = Easing.out(Easing.cubic);
const native = { useNativeDriver: true, isInteraction: false } as const;

/** Keep the touch target and its children mounted when accessibility preferences change. */
export function MotionPressable({ style, disabled, onPressIn, onPressOut, pressScale = .965, ...props }: Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>; pressScale?: number;
}) {
  const { reducedMotion } = useCadenceTheme();
  const [feedback] = useState(() => new Animated.Value(0));
  const scale = useMemo(() => feedback.interpolate({ inputRange: [0, 1], outputRange: [1, pressScale] }), [feedback, pressScale]);
  const restingOpacity = StyleSheet.flatten(style)?.opacity ?? 1;
  const opacity = useMemo(() => feedback.interpolate({ inputRange: [0, 1], outputRange: [restingOpacity, restingOpacity * .75] }), [feedback, restingOpacity]);
  useEffect(() => {
    feedback.setValue(0);
    return () => feedback.stopAnimation();
  }, [reducedMotion, disabled, feedback]);
  return <AnimatedControl {...props} disabled={disabled} style={[style, reducedMotion ? { opacity } : { transform: [{ scale }] }]}
    onPressIn={event => {
      if (reducedMotion) feedback.setValue(1);
      else Animated.timing(feedback, { toValue: 1, duration: 80, easing: settle, ...native }).start();
      onPressIn?.(event);
    }}
    onPressOut={event => {
      if (reducedMotion) feedback.setValue(0);
      else Animated.spring(feedback, { toValue: 0, stiffness: 465, damping: 33, mass: .68, ...native }).start();
      onPressOut?.(event);
    }} />;
}

export type SceneVariant = 'tab' | 'media' | 'push' | 'sheet' | 'artwork';
export function MotionScene({ destination, children, style, variant = 'tab', direction = 1, animateOnMount = false }: React.PropsWithChildren<{
  destination: string; style?: StyleProp<ViewStyle>; variant?: SceneVariant; direction?: 1 | -1; animateOnMount?: boolean;
}>) {
  const { reducedMotion } = useCadenceTheme();
  const [progress] = useState(() => new Animated.Value(animateOnMount && !reducedMotion ? 0 : 1));
  const previous = useRef<string | undefined>(animateOnMount ? undefined : destination);
  useLayoutEffect(() => {
    const changed = previous.current !== destination;
    previous.current = destination;
    if (!changed || reducedMotion) { progress.setValue(1); return; }
    progress.setValue(0);
    const transition = Animated.timing(progress, { toValue: 1, duration: variant === 'media' ? 255 : variant === 'sheet' ? 250 : variant === 'artwork' ? 220 : 190, easing: settle, ...native });
    transition.start();
    return () => transition.stop();
  }, [destination, reducedMotion, progress, variant]);
  const transitionStyle = useMemo(() => {
    if (variant === 'media') return {
      opacity: progress.interpolate({inputRange: [0, .6, 1], outputRange: [.84, 1, 1]}),
      transform: [{translateX: progress.interpolate({inputRange: [0, 1], outputRange: [direction * 16, 0]})}],
    };
    const opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [variant === 'artwork' ? .45 : .72, 1] });
    const distance = variant === 'sheet' ? 26 : variant === 'push' ? 20 : 9;
    const offset = progress.interpolate({ inputRange: [0, 1], outputRange: [direction * distance, 0] });
    if (variant === 'sheet') return {opacity, transform: [{translateY: offset}]};
    if (variant === 'artwork') return {opacity, transform: [{scale: progress.interpolate({ inputRange: [0, 1], outputRange: [.985, 1] })}]};
    return {opacity, transform: [{translateX: offset}]};
  }, [progress, variant, direction]);
  return <Animated.View style={[style, !reducedMotion && transitionStyle]}>{children}</Animated.View>;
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
