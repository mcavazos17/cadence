import { useDockClearance } from './DockScroll';
import React, { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Animated, BackHandler, Easing, Image, PanResponder, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RecentListen } from '../listening/recent';
import { useCadenceTheme } from './theme';
import { SpokenBrowser, type SpokenBrowserActions } from './SpokenBrowser';
import { ListenArtwork } from './ListeningShelf';
import { MidnightBackdrop } from './MidnightBackdrop';

export interface CoverOrigin {
  item: RecentListen;
  uri?: string;
  anchor: RefObject<ComponentRef<typeof View> | null>;
  setHidden: (hidden: boolean) => void;
}
export interface BookSpotlight {
  item: RecentListen;
  uri?: string;
  anchor: RefObject<ComponentRef<typeof View> | null>;
  hideJacket: boolean;
  onBack: () => void;
}
interface Rect { x: number; y: number; width: number; height: number }
interface CoverPath { home: Rect; detail: Rect; stage: Rect }
interface Journey { to: 0 | 1; path?: CoverPath }

// Animate the visible jacket even when the source and destination letterbox it differently.
function contained(rect: Rect, aspect: number): Rect {
  const width = Math.min(rect.width, rect.height * aspect);
  const height = width / aspect;
  return { x: rect.x + (rect.width - width) / 2, y: rect.y + (rect.height - height) / 2, width, height };
}

function bounds(ref: CoverOrigin['anchor']): Promise<Rect | undefined> {
  return new Promise(resolve => {
    if (!ref.current) { resolve(undefined); return; }
    // The virtualized header may be detached while native measurement is pending.
    const fallback = setTimeout(() => resolve(undefined), 100);
    ref.current.measureInWindow((x, y, width, height) => {
      clearTimeout(fallback);
      resolve(width > 0 && height > 0 ? { x, y, width, height } : undefined);
    });
  });
}

function nextFrame() { return new Promise<void>(resolve => requestAnimationFrame(() => resolve())); }

export function BookCoverRoute({ source, actions, onClose, animateBackdrop = true }: {
  source: CoverOrigin; actions: SpokenBrowserActions; onClose: () => void; animateBackdrop?: boolean;
}) {
  const { colors, reducedMotion } = useCadenceTheme();
  const insets = useSafeAreaInsets();
  const clearance = useDockClearance();
  const { width } = useWindowDimensions();
  const target = useRef<ComponentRef<typeof View>>(null);
  const root = useRef<ComponentRef<typeof View>>(null);
  const [progress] = useState(() => new Animated.Value(0));
  const [destination, setDestination] = useState<0 | 1>(1);
  const [journey, setJourney] = useState<Journey>();
  const currentPath = useRef<CoverPath | undefined>(undefined);
  const onClosed = useRef(onClose);
  onClosed.current = onClose;
  const localUri = source.uri ?? source.item.artworkUri;
  const jacket = localUri && /^(file|content):\/\//i.test(localUri) ? localUri : undefined;
  const decoded = useRef<Promise<boolean> | undefined>(undefined);
  const jacketAspect = useRef<number | undefined>(undefined);
  const notifyDecoded = useRef<((success: boolean) => void) | undefined>(undefined);
  if (!decoded.current) decoded.current = new Promise(resolve => { notifyDecoded.current = resolve; });

  const measurePath = useCallback(async (): Promise<CoverPath | undefined> => {
    const [home, detail, stage] = await Promise.all([bounds(source.anchor), bounds(target), bounds(root)]);
    if (!home || !detail || !stage) return;
    const visible = (r: Rect) => r.y >= stage.y - 1 && r.y + r.height <= stage.y + stage.height + 1;
    if (visible(home) && visible(detail)) return { home, detail, stage };
  }, [source]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function prepare() {
      let path: CoverPath | undefined;
      if (!reducedMotion) {
        // Keep the source visible while the destination and the traveling image mount.
        // On an interrupted push, reverse the exact path already on screen.
        path = currentPath.current;
        if (!path) {
          await nextFrame();
          if (!live) return;
          path = await measurePath();
          if (!path && live && !target.current) {
            await nextFrame();
            if (live) path = await measurePath();
          }
        }
        if (path && jacket && live) {
          const ready = await Promise.race([decoded.current, new Promise<boolean>(resolve => {
            timer = setTimeout(() => resolve(false), 320);
          })]);
          if (!ready) path = undefined;
          else if (jacketAspect.current) path = {
            ...path, home: contained(path.home, jacketAspect.current), detail: contained(path.detail, jacketAspect.current),
          };
        }
      }
      if (live) setJourney({ to: destination, path });
    }
    void prepare();
    return () => { live = false; clearTimeout(timer); };
  }, [destination, jacket, measurePath, reducedMotion]);

  useEffect(() => {
    if (!journey || journey.to !== destination) return;
    let live = true;
    currentPath.current = journey.path;
    source.setHidden(!!journey.path);
    const entering = destination === 1;
    const timing = Animated.timing(progress, {
      toValue: destination, duration: reducedMotion ? 100 : entering ? 550 : 480,
      easing: Easing.inOut(Easing.cubic), useNativeDriver: true, isInteraction: false,
    });
    timing.start(({finished}) => {
      if (!live || !finished) return;
      if (!entering) onClosed.current();
      currentPath.current = undefined;
      source.setHidden(false);
      setJourney(undefined);
    });
    return () => { live = false; timing.stop(); };
  }, [destination, journey, progress, reducedMotion, source]);
  useEffect(() => () => source.setHidden(false), [source]);

  const goBack = useCallback(() => setDestination(0), []);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => subscription.remove();
  }, [goBack]);
  const [edge] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (event, g) =>
      event.nativeEvent.pageX - g.dx < 26 && g.dx > 16 && g.dx > Math.abs(g.dy) * 1.6,
    onPanResponderRelease: (_, g) => { if (g.dx > 45 || g.vx > .6) goBack(); },
  }));

  const fade = progress.interpolate({inputRange:[0, .5, 1], outputRange:[0, .93, 1]});
  const path = journey?.path;
  const interpolate = (from: number, to: number) => progress.interpolate({inputRange:[0, 1], outputRange:[from, to]});
  const fly = path && {
    left:path.detail.x - path.stage.x, top:path.detail.y - path.stage.y,
    transform:[
      {translateX:interpolate(path.home.x - path.detail.x + (path.home.width - path.detail.width) / 2, 0)},
      {translateY:interpolate(path.home.y - path.detail.y + (path.home.height - path.detail.height) / 2, 0)},
      {scale:interpolate(path.home.width / path.detail.width, 1)},
    ],
  };
  const jacketWidth = path?.detail.width ?? Math.min(244, Math.round(width * .54));
  const jacketHeight = path?.detail.height ?? jacketWidth * 1.04;
  return <View ref={root} collapsable={false} accessibilityViewIsModal style={[StyleSheet.absoluteFill, styles.route]} {...edge.panHandlers}>
    <Animated.View style={[StyleSheet.absoluteFill, {opacity:fade, backgroundColor:colors.background}]}><MidnightBackdrop animate={animateBackdrop} /></Animated.View>
    <Animated.View style={[styles.page, {paddingTop:insets.top, paddingBottom:clearance ? 0 : insets.bottom, paddingLeft:insets.left, paddingRight:insets.right, opacity:fade},
      path && {transform:[{translateX:interpolate(Math.min(88, width * .22), 0)}]}]}>
      <SpokenBrowser kind="books" actions={actions} spotlight={{item:source.item, uri:jacket, anchor:target, hideJacket:!!path, onBack:goBack}} />
    </Animated.View>
    <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={[styles.flying, {opacity:path ? 1 : 0}, fly]}>
      {jacket ? <Image source={{uri:jacket}} resizeMode="contain" fadeDuration={0} accessible={false}
        onLoad={({ nativeEvent }) => {
          const { width, height } = nativeEvent.source;
          if (width > 0 && height > 0) jacketAspect.current = width / height;
          notifyDecoded.current?.(true);
        }} onError={() => notifyDecoded.current?.(false)}
        style={{width:jacketWidth, height:jacketHeight, borderRadius:9}} /> :
        <ListenArtwork item={source.item} size={jacketWidth} portrait />}
    </Animated.View>
  </View>;
}
const styles = StyleSheet.create({
  route:{zIndex:5, overflow:'hidden'}, page:{flex:1}, flying:{position:'absolute', left:0, top:0},
});
