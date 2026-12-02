import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import pulse from '../../assets/pulse.json';
import { useCadenceTheme } from './theme';

// Use the same silhouette and dimensions as the native splash. Only its illumination changes.
const bars = pulse.path.match(/M[^M]+/g) ?? [];
const tints = ['#FDBBA1', '#F4BEBA', '#ECC2D2', '#E2C5F2'];
let launchShown = false;

export function LaunchReveal({ children, onReady }: React.PropsWithChildren<{ onReady?: () => void }>) {
  const { reducedMotion } = useCadenceTheme();
  const [visible, setVisible] = useState(() => !launchShown);
  const [laidOut, setLaidOut] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!laidOut || !visible) return;
    // The initial theme is conservative until system and saved motion preferences resolve.
    const timer = setTimeout(() => {
      Animated.timing(progress, {
        toValue: 1, duration: reducedMotion ? 120 : 1050, easing: Easing.linear,
        useNativeDriver: true, isInteraction: false,
      }).start(({ finished }) => {
        if (finished) { launchShown = true; setVisible(false); }
      });
    }, reducedMotion ? 80 : 0);
    return () => { clearTimeout(timer); progress.stopAnimation(); };
  }, [laidOut, visible, reducedMotion, progress]);

  return <View style={styles.fill} onLayout={() => { if (!laidOut) { setLaidOut(true); onReady?.(); } }}>
    {children}
    {visible && <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden style={[styles.curtain, { opacity: progress.interpolate({
        inputRange: [0, reducedMotion ? .01 : .56, 1], outputRange: [1, 1, 0],
      }) }]}>
      <View style={styles.mark}>
        <Svg width="100%" height="100%" viewBox={pulse.viewBox}><Path d={pulse.path} fill="#F9F5F9" /></Svg>
        {!reducedMotion && bars.map((bar, index) => <Animated.View key={bar} style={[StyleSheet.absoluteFill, {
          opacity: progress.interpolate({ inputRange: [.03 + index * .065, .28 + index * .065], outputRange: [0, 1], extrapolate: 'clamp' }),
        }]}><Svg width="100%" height="100%" viewBox={pulse.viewBox}><Path d={bar} fill={tints[index]} /></Svg></Animated.View>)}
      </View>
    </Animated.View>}
  </View>;
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  curtain: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#050408' },
  mark: { width: 46, height: 46 },
});
