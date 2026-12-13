import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing as MotionEasing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useCadenceTheme } from './theme';
import { lightGradient, lightLayers, localLightSource, type DisplayedLight } from './vivid-light';

// Downsample once, blur the small native bitmap, then magnify it. The ongoing
// animation only translates the resulting texture; the hero keeps its own resolution.
const sampleEdge = 48;
const fadeTime = 430;
const driftTime = 14000;

interface LayerProps {
  uri: string;
  crossfade: boolean;
  reducedMotion: boolean;
  scaleX: number;
  scaleY: number;
  onReady: (uri: string) => void;
  onSettled: (uri: string) => void;
  onFailed: (uri: string) => void;
}

const LightLayer = memo(function LightLayer({ uri, crossfade, reducedMotion, scaleX, scaleY, onReady, onSettled, onFailed }: LayerProps) {
  const [opacity] = useState(() => new Animated.Value(0));
  const loaded = useRef(false);

  useEffect(() => () => opacity.stopAnimation(), [opacity]);
  useEffect(() => {
    if (reducedMotion && loaded.current) {
      opacity.stopAnimation();
      opacity.setValue(1);
      onSettled(uri);
    }
  }, [reducedMotion, uri, opacity, onSettled]);

  const ready = () => {
    if (loaded.current) return;
    loaded.current = true;
    onReady(uri);
    if (!crossfade || reducedMotion) {
      opacity.setValue(1);
      onSettled(uri);
      return;
    }
    Animated.timing(opacity, { toValue: 1, duration: fadeTime, easing: Easing.inOut(Easing.sin),
      useNativeDriver: true, isInteraction: false }).start(({ finished }) => { if (finished) onSettled(uri); });
  };
  return <Animated.View style={[styles.layer, { opacity }]}>
    <Image accessible={false} source={{ uri }} resizeMethod="resize" resizeMode="cover" fadeDuration={0}
      blurRadius={7} onLoad={ready} onError={() => onFailed(uri)}
      style={[styles.sample, { transform: [{ scaleX }, { scaleY }] }]} />
  </Animated.View>;
});

function ArtworkLight({ uri, playing }: { uri?: string; playing: boolean }) {
  const { colors, appearance, reducedMotion } = useCadenceTheme();
  const { width, height } = useWindowDimensions();
  const [display, setDisplay] = useState<DisplayedLight>({});
  const [failedUri, setFailedUri] = useState<string>();
  const request = useRef(uri);
  useLayoutEffect(() => {
    request.current = uri;
    setFailedUri(undefined);
  }, [uri]);
  const onReady = useCallback((loaded: string) => {
    if (loaded === request.current) setDisplay(last => last.front === loaded ? last : { front: loaded, back: last.front });
  }, []);
  const onSettled = useCallback((loaded: string) => {
    setDisplay(last => last.front === loaded && last.back ? { front: loaded } : last);
  }, []);
  const onFailed = useCallback((failed: string) => {
    if (failed !== request.current) return;
    request.current = undefined;
    setFailedUri(failed);
    setDisplay(last => last.front ? {} : last);
  }, []);

  // Artwork can briefly publish no URI while resolving the next track. Keep the
  // outgoing color for a short handoff, but clear it for absent or stalled content.
  useEffect(() => {
    if (!display.front || uri === display.front) return;
    const prior = display.front;
    const deadline = setTimeout(() => {
      if (uri === request.current) setDisplay(last => last.front === prior ? {} : last);
    }, uri ? 1200 : 360);
    return () => clearTimeout(deadline);
  }, [uri, display.front]);

  const phase = useSharedValue(.5);
  const drifting = playing && !reducedMotion && !!display.front;
  useEffect(() => {
    if (!drifting) return;
    const timing = { duration: driftTime, easing: MotionEasing.inOut(MotionEasing.sin) };
    phase.set(withSequence(
      withTiming(1, { ...timing, duration: Math.max(1, Math.round((1 - phase.get()) * driftTime)) }),
      withRepeat(withSequence(withTiming(0, timing), withTiming(1, timing)), -1, false),
    ));
    return () => cancelAnimation(phase);
  }, [drifting, phase]);
  const drift = useAnimatedStyle(() => {
    const position = phase.get() * 2 - 1;
    return { transform: [{ translateX: position * width * .085 }, { translateY: -position * height * .055 }] };
  }, [width, height]);

  const layers = lightLayers(display, failedUri === uri ? undefined : uri);
  if (!layers.length) return null;
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.clip}>
    <Reanimated.View style={[StyleSheet.absoluteFill, drift]}>
      {layers.map(layer => <LightLayer key={layer} uri={layer} crossfade={!!display.front && layer !== display.front}
        reducedMotion={reducedMotion} scaleX={width * 1.24 / sampleEdge} scaleY={height * 1.18 / sampleEdge}
        onReady={onReady} onSettled={onSettled} onFailed={onFailed} />)}
    </Reanimated.View>
    {display.front && <View style={[StyleSheet.absoluteFill, { backgroundImage: lightGradient(colors.background, appearance) }]} />}
  </View>;
}

/** Mount once per library scope; feed the local URI reported by the visible Artwork. */
export const VividAtmosphere = memo(function VividAtmosphere({ uri, playing }: { uri?: string; playing: boolean }) {
  const { solidSurfaces } = useCadenceTheme();
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const update = () => setActive(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', update);
    update();
    return () => subscription.remove();
  }, []);
  if (!active || solidSurfaces) return null;
  return <ArtworkLight uri={localLightSource(uri)} playing={playing} />;
});

const styles = StyleSheet.create({
  clip: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  layer: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  sample: { width: sampleEdge, height: sampleEdge },
});
