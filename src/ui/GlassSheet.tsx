import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard, Modal, PanResponder, Platform, Pressable, StyleSheet, View,
  useWindowDimensions, type KeyboardEvent } from 'react-native';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { glassMaterial, sheetGeometry, shouldDismissSheet } from './glass';
import { palettes } from './palettes';
import { useCadenceTheme } from './theme';

type SheetProps = React.PropsWithChildren<{
  visible?: boolean;
  onRequestClose: () => void;
  onBack?: () => void;
  onDismiss?: () => void;
  dismissDisabled?: boolean;
  accessibilityLabel?: string;
  dark?: boolean;
}>;

export function GlassSheet({ visible = true, onBack, onDismiss, ...props }: SheetProps) {
  const { reducedMotion } = useCadenceTheme();
  const finishingDrag = useRef(false);
  const back = () => { if (!props.dismissDisabled && !finishingDrag.current) (onBack ?? props.onRequestClose)(); };
  return <Modal visible={visible} transparent presentationStyle="overFullScreen"
    animationType={reducedMotion ? 'none' : 'fade'} statusBarTranslucent navigationBarTranslucent
    onRequestClose={back} onDismiss={onDismiss} supportedOrientations={['portrait', 'landscape']}>
    {visible && <SheetFrame {...props} finishingDrag={finishingDrag} />}
  </Modal>;
}

function SheetFrame({ children, onRequestClose, dismissDisabled, accessibilityLabel = 'Dismiss sheet', dark,
  finishingDrag }: SheetProps & { finishingDrag: React.RefObject<boolean> }) {
  const theme = useCadenceTheme();
  const appearance = dark ? 'dark' : theme.appearance;
  const colors = dark ? palettes.cyberpunk.colors : theme.colors;
  const glass = glassMaterial(colors, appearance);
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [measuredHeight, setMeasuredHeight] = useState<number>();
  const [keyboardTop, setKeyboardTop] = useState(() => Keyboard.metrics()?.screenY);
  const [solid, setSolid] = useState(true);
  const { height, offset, safeBottom } = sheetGeometry(measuredHeight ?? window.height, insets.top, insets.bottom, keyboardTop);
  const [translation] = useState(() => new Animated.Value(0));
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ height, onRequestClose, dismissDisabled, reducedMotion: theme.reducedMotion });
  useLayoutEffect(() => {
    latest.current = { height, onRequestClose, dismissDisabled, reducedMotion: theme.reducedMotion };
  }, [height, onRequestClose, dismissDisabled, theme.reducedMotion]);

  useEffect(() => {
    const onKeyboard = (event: KeyboardEvent) => setKeyboardTop(event.endCoordinates.screenY);
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow', onKeyboard);
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardTop(undefined));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => {
    let current = true;
    let notified = false;
    const update = (enabled: boolean) => { notified = true; setSolid(enabled); };
    const subscription = Platform.OS === 'ios'
      ? AccessibilityInfo.addEventListener('reduceTransparencyChanged', update)
      : AccessibilityInfo.addEventListener('highTextContrastChanged', update);
    const initial = Platform.OS === 'ios' ? AccessibilityInfo.isReduceTransparencyEnabled()
      : Platform.OS === 'android' ? AccessibilityInfo.isHighTextContrastEnabled() : Promise.resolve(false);
    void initial.then(enabled => { if (current && !notified) setSolid(enabled); }).catch(() => {});
    return () => { current = false; subscription.remove(); };
  }, []);
  useEffect(() => () => {
    clearTimeout(fallback.current);
    translation.stopAnimation();
    finishingDrag.current = false;
  }, [translation, finishingDrag]);

  // Reserve a full-width, 48dp gesture target. Lists, seek bars, forms and embedded players keep their own gestures.
  const pan = useMemo(() => {
    const settle = () => {
      if (latest.current.reducedMotion) { translation.setValue(0); return; }
      Animated.spring(translation, { toValue: 0, stiffness: 320, damping: 32, mass: .8, useNativeDriver: true }).start();
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => !finishingDrag.current && !latest.current.dismissDisabled && g.dy > 5 && g.dy > Math.abs(g.dx),
      onPanResponderGrant: () => translation.stopAnimation(),
      onPanResponderMove: (_, g) => translation.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        const state = latest.current;
        if (state.dismissDisabled || !shouldDismissSheet(g.dy, g.vy, state.height)) { settle(); return; }
        const dismiss = () => {
          if (latest.current.dismissDisabled) { finishingDrag.current = false; settle(); return; }
          // Give the parent time to remove the sheet. Only a vetoed / repurposed sheet animates back into view.
          fallback.current = setTimeout(() => { finishingDrag.current = false; settle(); }, 70);
          latest.current.onRequestClose();
        };
        finishingDrag.current = true;
        if (state.reducedMotion) { dismiss(); return; }
        Animated.timing(translation, { toValue: state.height, duration: 150, useNativeDriver: true }).start(({finished}) => {
          if (finished) dismiss();
          else finishingDrag.current = false;
        });
      },
      onPanResponderTerminate: settle,
    });
  }, [translation, finishingDrag]);

  const nativeGlass = !solid && Platform.OS === 'ios' && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  const close = () => { if (!dismissDisabled && !finishingDrag.current) onRequestClose(); };
  const dismissLabel = /^(?:dismiss|close|cancel)\b/i.test(accessibilityLabel) ? accessibilityLabel : 'Dismiss ' + accessibilityLabel;
  return <View style={styles.viewport} onLayout={e => setMeasuredHeight(e.nativeEvent.layout.height)}>
    <Pressable accessible={false} importantForAccessibility="no" onPress={close}
      style={[StyleSheet.absoluteFill, { backgroundColor: glass.scrim }]} />
    <Animated.View accessibilityViewIsModal onAccessibilityEscape={close}
      style={[styles.sheet, { height, marginBottom: offset, paddingLeft: insets.left, paddingRight: insets.right,
        paddingBottom: safeBottom, borderColor: glass.edge, borderTopColor: glass.highlight,
        backgroundColor: nativeGlass ? 'transparent' : solid ? colors.surface : glass.sheet,
        transform: [{ translateY: translation }] }]}>
      {nativeGlass && <GlassView accessible={false} pointerEvents="none" style={[StyleSheet.absoluteFill, styles.glass]}
        glassEffectStyle="regular" colorScheme={appearance} tintColor={colors.surface + '8C'} />}
      <View {...pan.panHandlers} style={styles.dragTarget}>
        <Pressable accessibilityRole="button" accessibilityLabel={dismissLabel} disabled={dismissDisabled}
          accessibilityState={{ disabled: !!dismissDisabled }} onPress={close} style={styles.dragTarget}>
          <View style={[styles.grip, { backgroundColor: glass.handle }]} />
        </Pressable>
      </View>
      <View style={styles.body}>{children}</View>
    </Animated.View>
  </View>;
}

const styles = StyleSheet.create({
  viewport: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderBottomWidth: 0 },
  glass: { borderTopLeftRadius: 30, borderTopRightRadius: 30 },
  dragTarget: { height: 48, justifyContent: 'center', alignItems: 'center', alignSelf: 'stretch' },
  grip: { width: 38, height: 5, borderRadius: 3 },
  body: { flex: 1, minHeight: 0 },
});
