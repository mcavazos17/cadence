import { DockClearance } from './DockScroll';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, View,
  useWindowDimensions, type FlatListProps, type KeyboardEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';
import { FlatList as GestureList, GestureDetector, GestureHandlerRootView, GestureStateManager, ScrollView as GestureScroll, State,
  usePanGesture, type PanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { canStartSheetPull, glassMaterial, sheetGeometry, sheetPullIntent, shouldDismissSheet } from './glass';
import { palettes } from './palettes';
import { useCadenceTheme } from './theme';

const SheetScrollContext = createContext<{ pan: PanGesture; atTop: SharedValue<boolean> } | null>(null);

function useSheetScroll(onScroll?: ScrollViewProps['onScroll']) {
  const sheet = useContext(SheetScrollContext);
  const atTop = sheet?.atTop;
  const wasAtTop = useRef(true);
  useLayoutEffect(() => () => { wasAtTop.current = true; atTop?.set(true); }, [atTop]);
  const reportScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentInset } = event.nativeEvent;
    const top = contentOffset.y <= 1 - (contentInset?.top ?? 0);
    if (top !== wasAtTop.current) {
      wasAtTop.current = top;
      atTop?.set(top);
    }
    onScroll?.(event);
  }, [atTop, onScroll]);
  return sheet && { onScroll: reportScroll, scrollEventThrottle: 16, requireToFail: sheet.pan,
    bounces: false, overScrollMode: 'never' as const };
}

/** Allow a downward pull begun at the leading edge to win before native scrolling takes over. */
export function SheetScrollView(props: ScrollViewProps) {
  const gesture = useSheetScroll(props.onScroll);
  return gesture ? <GestureScroll {...props} {...gesture} style={[props.style, styles.scroll]} /> : <ScrollView {...props} />;
}

export function SheetFlatList<T>(props: FlatListProps<T>) {
  const gesture = useSheetScroll(props.onScroll);
  return gesture ? <GestureList {...props} {...gesture} style={[props.style, styles.scroll]} /> : <FlatList {...props} />;
}

type SheetProps = React.PropsWithChildren<{
  visible?: boolean;
  onRequestClose: () => void;
  onBack?: () => void;
  onDismiss?: () => void;
  dismissDisabled?: boolean;
  accessibilityLabel?: string;
  dark?: boolean;
  fullScreen?: boolean;
}>;

export function GlassSheet({ visible = true, onBack, onDismiss, ...props }: SheetProps) {
  const { reducedMotion } = useCadenceTheme();
  const closing = useSharedValue(false);
  // Keep the player and its live rail mounted until its return to the mini-player finishes.
  const [retained, setRetained] = useState(false);
  const hold = !!props.fullScreen && !reducedMotion;
  useLayoutEffect(() => {
    if (visible || !hold) setRetained(visible && hold);
  }, [visible, hold]);
  const presented = visible || (hold && retained);
  const departed = useCallback(() => setRetained(false), []);
  const back = () => { if (!props.dismissDisabled && !closing.get()) (onBack ?? props.onRequestClose)(); };
  return <Modal visible={presented} transparent hardwareAccelerated={props.fullScreen} presentationStyle="overFullScreen"
    animationType={reducedMotion || props.fullScreen ? 'none' : 'fade'} statusBarTranslucent navigationBarTranslucent
    onRequestClose={back} onDismiss={onDismiss} supportedOrientations={['portrait', 'landscape']}>
    {presented && <DockClearance.Provider value={0}><SheetFrame {...props} visible={visible} departed={departed} closing={closing} /></DockClearance.Provider>}
  </Modal>;
}

function SheetFrame({ children, onRequestClose, dismissDisabled, accessibilityLabel = 'Dismiss sheet', dark, fullScreen,
  closing, visible, departed }: SheetProps & { closing: SharedValue<boolean>; departed: () => void }) {
  const theme = useCadenceTheme();
  const appearance = dark ? 'dark' : theme.appearance;
  const colors = dark ? palettes.cyberpunk.colors : theme.colors;
  const solid = theme.solidSurfaces;
  const glass = dark ? glassMaterial(colors, appearance, solid) : theme.material;
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [measuredHeight, setMeasuredHeight] = useState<number>();
  const [keyboardTop, setKeyboardTop] = useState(() => Keyboard.metrics()?.screenY);
  const { maxHeight, offset, safeBottom } = sheetGeometry(measuredHeight ?? window.height, insets.top, insets.bottom, keyboardTop);
  const translation = useSharedValue(fullScreen && !theme.reducedMotion ? window.height : 0);
  const actualHeight = useSharedValue(maxHeight);
  const atTop = useSharedValue(true);
  const origin = useSharedValue({ x: 0, y: 0 });
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ onRequestClose, dismissDisabled, visible, reducedMotion: theme.reducedMotion });
  useLayoutEffect(() => {
    latest.current = { onRequestClose, dismissDisabled, visible, reducedMotion: theme.reducedMotion };
    if (!visible) clearTimeout(fallback.current);
  }, [onRequestClose, dismissDisabled, visible, theme.reducedMotion]);
  useEffect(() => {
    const onKeyboard = (event: KeyboardEvent) => setKeyboardTop(event.endCoordinates.screenY);
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow', onKeyboard);
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardTop(undefined));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => () => {
    clearTimeout(fallback.current);
    cancelAnimation(translation);
    closing.set(false);
  }, [translation, closing]);

  const finish = useCallback(() => {
    // A controlled sheet can stay open after a close request. Release the drag latch
    // in that case without interrupting a fullscreen exit already accepted by its owner.
    clearTimeout(fallback.current);
    fallback.current = setTimeout(() => {
      if (!latest.current.visible) return;
      closing.set(false);
      translation.set(latest.current.reducedMotion ? 0 : withSpring(0, { damping: 28, stiffness: 320 }));
    }, 80);
    if (!latest.current.dismissDisabled) latest.current.onRequestClose();
  }, [closing, translation]);

  const reducedMotion = theme.reducedMotion;
  useLayoutEffect(() => {
    if (!fullScreen || !measuredHeight) return;
    closing.set(!visible);
    if (visible) {
      translation.set(reducedMotion ? 0 : withTiming(0, { duration: 340, easing: Easing.out(Easing.cubic) }));
    } else {
      translation.set(withTiming(measuredHeight, { duration: 250, easing: Easing.inOut(Easing.quad) }, finished => {
        if (finished) scheduleOnRN(departed);
      }));
    }
    return () => cancelAnimation(translation);
  }, [closing, departed, fullScreen, measuredHeight, reducedMotion, translation, visible]);
  // Android resets translationY when a manual pan activates. Measure from touch-down for the full pull.
  const pan = usePanGesture({
    enabled: !dismissDisabled, manualActivation: true, maxPointers: 1,
    onTouchesDown: e => {
      'worklet';
      const finger = e.allTouches[0];
      if (!finger || e.numberOfTouches !== 1 || closing.get() ||
          !canStartSheetPull(finger.y, !!fullScreen, insets.top, atTop.get())) {
        GestureStateManager.fail(e.handlerTag);
        return;
      }
      origin.set({ x: finger.absoluteX, y: finger.absoluteY });
    },
    onTouchesMove: e => {
      'worklet';
      if (e.state === State.ACTIVE) return;
      const finger = e.allTouches[0];
      if (!finger) return;
      const start = origin.get();
      const decision = sheetPullIntent(finger.absoluteX - start.x, finger.absoluteY - start.y);
      if (decision === 'pull') GestureStateManager.activate(e.handlerTag);
      else if (decision === 'scroll') GestureStateManager.fail(e.handlerTag);
    },
    onUpdate: e => {
      'worklet';
      translation.set(Math.max(0, e.absoluteY - origin.get().y));
    },
    onDeactivate: e => {
      'worklet';
      if (!e.canceled && shouldDismissSheet(e.absoluteY - origin.get().y, e.velocityY / 1000, actualHeight.get())) {
        closing.set(true);
        if (fullScreen || reducedMotion) scheduleOnRN(finish);
        else translation.set(withTiming(actualHeight.get(), { duration: 150 }, finished => {
          if (finished) scheduleOnRN(finish);
        }));
      } else {
        translation.set(reducedMotion ? 0 : withSpring(0, { damping: 28, stiffness: 320 }));
      }
    },
  });
  const scroll = useMemo(() => ({ pan, atTop }), [pan, atTop]);
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translation.get() }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: fullScreen ? Math.max(0, 1 - translation.get() / Math.max(1, actualHeight.get())) : 1,
  }));
  const nativeGlass = !fullScreen && !solid && Platform.OS === 'ios' && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  const close = () => { if (!dismissDisabled && !closing.get()) onRequestClose(); };
  const dismissLabel = /^(?:dismiss|close|cancel)\b/i.test(accessibilityLabel) ? accessibilityLabel : 'Dismiss ' + accessibilityLabel;
  return <GestureHandlerRootView style={styles.viewport} onLayout={e => setMeasuredHeight(e.nativeEvent.layout.height)}>
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: glass.scrim }, scrimStyle]}>
      <Pressable accessible={false} importantForAccessibility="no" onPress={close} style={StyleSheet.absoluteFill} />
    </Animated.View>
    <GestureDetector gesture={pan}><Animated.View pointerEvents={visible ? 'auto' : 'none'} onLayout={e => actualHeight.set(e.nativeEvent.layout.height)} accessibilityViewIsModal onAccessibilityEscape={close}
      style={[styles.sheet, dragStyle, { maxHeight, marginBottom: offset, paddingLeft: insets.left, paddingRight: insets.right,
        paddingBottom: safeBottom, borderColor: glass.edge, borderTopColor: glass.highlight,
        backgroundColor: nativeGlass ? 'transparent' : glass.sheet,
        backgroundImage: fullScreen || nativeGlass ? undefined : theme.cyberpunk || dark ? glass.playerGradient : glass.panel.backgroundImage },
        fullScreen && { flex: 1, maxHeight: '100%', paddingTop: insets.top, borderTopLeftRadius: 0, borderTopRightRadius: 0, borderWidth: 0, backgroundColor: colors.background }]}>
      {nativeGlass && <GlassView accessible={false} pointerEvents="none" style={[StyleSheet.absoluteFill, styles.glass]}
        glassEffectStyle="regular" colorScheme={appearance} tintColor={colors.surface + '8C'} />}
      {!fullScreen && <View style={styles.dragTarget}>
        <Pressable accessibilityRole="button" accessibilityLabel={dismissLabel} disabled={dismissDisabled}
          accessibilityState={{ disabled: !!dismissDisabled }} onPress={close} style={styles.dragTarget}>
          <View style={[styles.grip, { backgroundColor: glass.handle }]} />
        </Pressable>
      </View>}
      <SheetScrollContext.Provider value={scroll}><View style={[styles.body, fullScreen && { flex: 1 }]}>{children}</View></SheetScrollContext.Provider>
    </Animated.View></GestureDetector>
  </GestureHandlerRootView>;
}

const styles = StyleSheet.create({
  viewport: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderBottomWidth: 0 },
  glass: { borderTopLeftRadius: 30, borderTopRightRadius: 30 },
  dragTarget: { height: 48, justifyContent: 'center', alignItems: 'center', alignSelf: 'stretch' },
  grip: { width: 38, height: 5, borderRadius: 3 },
  body: { flexShrink: 1, minHeight: 0 },
  scroll: { flexGrow: 0, flexShrink: 1 },
});
