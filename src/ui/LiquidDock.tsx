import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View, useWindowDimensions } from 'react-native';
import { BlurView } from 'expo-blur';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { QueueItem } from '../contracts/playback';
import { Artwork, Label } from './components';
import { TransportGlyph } from './TransportGlyph';
import { dockLip, dockMorph, musicArtSize, playerEnterMs, playerExitMs, smooth } from './dock-morph';
import { dockTint } from './glass';
import { useCadenceTheme } from './theme';

type Target = React.RefObject<React.ComponentRef<typeof View> | null>;
const Progress = createContext<SharedValue<number> | undefined>(undefined);
const BeginMotion = createContext<((open:boolean) => void) | undefined>(undefined);
export function useBeginPlayerMotion() { return useContext(BeginMotion); }
const ArrivingArt = createContext<SharedValue<number> | undefined>(undefined);

/** Hand the jacket to the scroll surface after the moving cover reaches its exact frame. */
export function RestingArtwork({children}:React.PropsWithChildren) {
  const progress=useContext(ArrivingArt);
  const style=useAnimatedStyle(() => ({opacity:progress ? smooth((progress.get()-.985)/.015) : 1}));
  return <Animated.View style={style}>{children}</Animated.View>;
}

export function DockStage({ open, onClose, children }: React.PropsWithChildren<{ open:boolean; onClose:() => void }>) {
  const {reducedMotion} = useCadenceTheme();
  const progress = useSharedValue(open ? 1 : 0), close = useRef(onClose);
  close.current = onClose;
  // Start on the acknowledged press. The parked card and dock can move on the UI
  // thread while React updates the underlying screen and its accessibility tree.
  const started=useRef<boolean|undefined>(undefined);
  const begin=useCallback((next:boolean) => {
    if (!reducedMotion && started.current !== next) {
      started.current=next;
      progress.set(withTiming(Number(next),{duration:next ? playerEnterMs : playerExitMs,easing:smooth}));
    }
  },[progress,reducedMotion]);
  useLayoutEffect(() => {
    if (reducedMotion) progress.set(Number(open));
    else if (started.current !== open) progress.set(withTiming(Number(open),{duration:open ? playerEnterMs : playerExitMs,easing:smooth}));
    started.current=undefined;
  },[open,progress,reducedMotion]);
  useLayoutEffect(() => () => cancelAnimation(progress),[progress]);
  useEffect(() => {
    if (!open) return;
    const sub=BackHandler.addEventListener('hardwareBackPress',() => { begin(false);close.current();return true; });
    return () => sub.remove();
  },[open,begin]);
  return <BeginMotion.Provider value={begin}><Progress.Provider value={progress}>{children}</Progress.Provider></BeginMotion.Provider>;
}

export function DockUpper({ children, open, height, onHeight }: React.PropsWithChildren<{ open:boolean; height:number; onHeight:(height:number) => void }>) {
  const p=useContext(Progress)!;
  const style=useAnimatedStyle(() => ({height:height*(1-smooth(p.get()*2.5)), opacity:1-smooth(p.get()*4)}));
  return <Animated.View style={[styles.upper,style]} pointerEvents={open ? 'none' : 'auto'} aria-hidden={open} importantForAccessibility={open ? 'no-hide-descendants':'auto'}>
    <View style={styles.upperMeasure} onLayout={e => onHeight(e.nativeEvent.layout.height)}>{children}</View>
  </Animated.View>;
}

export function DockGlass({children,target}:React.PropsWithChildren<{target:Target}>) {
  const {appearance, colors, solidSurfaces}=useCadenceTheme(), insets=useSafeAreaInsets();
  const wash=appearance==='dark' ? 'linear-gradient(140deg,#45657A51,#12253660 50%,#24374B45)' : 'linear-gradient(140deg,#FFFFFF38,#ECF4F014 70%)';
  return <View pointerEvents="box-none" style={[styles.dockAnchor,{bottom:insets.bottom+dockLip,left:insets.left+16,right:insets.right+16}]}>
    <View style={styles.shadow}><View style={[styles.glass,{borderColor:colors.secondary+'4A',borderTopColor:colors.secondary+'8A'}]}>
      {!solidSurfaces && <BlurView pointerEvents="none" accessible={false} blurTarget={target} intensity={34} tint={appearance}
        blurMethod="dimezisBlurViewSdk31Plus" style={StyleSheet.absoluteFill}/>}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:solidSurfaces ? colors.surface : dockTint(colors,appearance),
        backgroundImage:solidSurfaces ? undefined : wash}]}/>
      {children}
    </View></View>
  </View>;
}

// Commit the moving glass first. Mount the full controls, metadata and credits
// on the following frame while the native transition is already running.
function PlayerContents({open,immediate,children}: React.PropsWithChildren<{open:boolean;immediate:boolean}>) {
  const [mounted,setMounted]=useState(false);
  useEffect(() => {
    if(!open || immediate || mounted) return;
    const frame=requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  },[open,immediate,mounted]);
  return immediate || mounted ? children : null;
}

type FrameProps = {open:boolean;onClose:() => void;navHeight:number;upperHeight:number;target:Target;item?:QueueItem;playing:boolean;fromMini:boolean};
export function FloatingPlayer({children,open,onClose,navHeight,upperHeight,target,item,playing,fromMini}:React.PropsWithChildren<FrameProps>) {
  const {colors,appearance,material,solidSurfaces,reducedMotion}=useCadenceTheme(), insets=useSafeAreaInsets();
  const {width,height}=useWindowDimensions(), p=useContext(Progress)!;
  const begin=useBeginPlayerMotion();
  const dismiss=useCallback(() => {begin?.(false);onClose();},[begin,onClose]);
  const [held,setHeld]=useState(false), timer=useSharedValue(0);
  // Parked search panels can relinquish their filter controls during presentation.
  // Keep the actual departure surface through the matching return transition.
  const origin=useRef(fromMini);
  if(!open && !held) origin.current=fromMini;
  const flyingArt=origin.current;
  const depart=useCallback(() => setHeld(false),[]);
  useLayoutEffect(() => {
    if(open || reducedMotion) setHeld(open);
    else timer.set(withTiming(timer.get()+1,{duration:playerExitMs,easing:Easing.linear},done => {if(done)scheduleOnRN(depart);}));
    return () => cancelAnimation(timer);
  },[open,reducedMotion,depart,timer]);
  const presented=open || held;
  const contentReady=useSharedValue(0);
  const onBodyLayout=useCallback(() => {
    contentReady.set(withTiming(1,{duration:90}));
  },[contentReady]);
  useLayoutEffect(() => {
    if(!presented) contentReady.set(0);
  },[presented,contentReady]);
  const available=width-insets.left-insets.right;
  const dockWidth=Math.min(540,available-32), fullWidth=Math.min(620,available-32);
  const rail=insets.bottom+dockLip+navHeight;
  const gap=height<560 ? 12 : 43;
  const top=insets.top+(height<560 ? 6 : 29);
  const fullHeight=Math.max(80,height-rail-gap-top);
  const edge=musicArtSize(fullWidth,fullHeight);
  const centre=insets.left+available/2;
  // Read progress directly inside each mapper. Reanimated registers its captured
  // shared values when installing the mapper on the UI thread.
  const panel=useAnimatedStyle(() => {
    const g=dockMorph(p.get(),upperHeight,fullHeight,fullWidth,dockWidth,gap);
    return {bottom:rail+g.lift,left:centre-g.width/2,height:g.height,width:g.width,
      opacity:smooth(p.get()*7),borderRadius:25+11*g.reveal};
  });
  const body=useAnimatedStyle(() => ({opacity:smooth((p.get()-(flyingArt ? .83 : .53))/(flyingArt ? .16 : .38))}));
  const transit=useAnimatedStyle(() => {
    const g=dockMorph(p.get(),upperHeight,fullHeight,fullWidth,dockWidth,gap);
    return {opacity:smooth((g.reveal-.11)/.12)*(1-contentReady.get()*smooth((g.reveal-.76)/.18)),
      left:centre-g.width/2+32,width:g.width-50,bottom:rail+g.lift+11+12*smooth((g.reveal-.13)/.18)+99*smooth((g.reveal-.40)/.48)};
  });
  const neck=useAnimatedStyle(() => {
    const g=dockMorph(p.get(),upperHeight,fullHeight,fullWidth,dockWidth,gap);
    return {left:centre-149,bottom:rail+g.upper-1,opacity:g.neckWidth>2 ? .93 : 0,
      transform:[{scaleX:Math.max(.001,g.neckWidth/298)},{scaleY:Math.max(.001,(g.gap+2)/48)}]};
  });
  const cover=useAnimatedStyle(() => {
    const t=p.get(),g=dockMorph(t,upperHeight,fullHeight,fullWidth,dockWidth,gap),side=51+(edge-51)*g.reveal;
    const start=centre-dockWidth/2+19, end=centre-side/2;
    return {left:start+(end-start)*smooth(g.reveal/.36),top:height-rail-g.lift-g.height+9+58*g.reveal,
      opacity:smooth(t*12)*(1-contentReady.get()*smooth((t-.985)/.015)), transform:[{rotate:(-2.2*Math.sin(t*Math.PI))+'deg'},{scale:side/edge}]};
  });
  const shade=useAnimatedStyle(() => ({opacity:smooth(p.get()*1.8)}));
  if (!presented && (reducedMotion || !item)) return null;
  const label=item?.title, subtitle=item?.artist;
  const dark=appearance==='dark';
  return <View style={styles.playerStage} pointerEvents={open ? 'box-none':'none'} aria-hidden={!open}>
    {presented && <Animated.View accessible={false} onStartShouldSetResponder={() => true} onResponderRelease={dismiss} style={[StyleSheet.absoluteFill,shade]}>
      {!solidSurfaces && <BlurView blurTarget={target} intensity={12} tint={appearance} blurMethod="dimezisBlurViewSdk31Plus" pointerEvents="none" style={StyleSheet.absoluteFill}/>}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:dark ? '#02091370' : '#23374740'}]}/>
    </Animated.View>}
    {!reducedMotion && <Animated.View collapsable={false} renderToHardwareTextureAndroid accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[styles.neck,neck]}>
      <Svg width={298} height={48} viewBox="0 0 100 20" preserveAspectRatio="none">
        <Defs><LinearGradient id="glassNeck" x1="0%" y1="0%" x2="90%" y2="100%">
          <Stop offset="0" stopColor="#AAC9DE"/><Stop offset="24%" stopColor="#567389"/><Stop offset="70%" stopColor="#264258"/><Stop offset="1" stopColor="#A2BACB"/>
        </LinearGradient></Defs>
        <Path d="M0 0C56 0 56 20 0 20H100C44 20 44 0 100 0Z" fill="url(#glassNeck)"/>
      </Svg>
    </Animated.View>}
    <Animated.View onAccessibilityEscape={dismiss} style={[styles.panel,{borderColor:colors.secondary+'70',
      backgroundColor:solidSurfaces ? colors.surface : undefined,backgroundImage:material.playerGradient},panel]}>
      {presented && <PlayerContents open={open} immediate={reducedMotion}>
        <Animated.View onLayout={onBodyLayout} style={[styles.fixedBody,{width:fullWidth-2,height:fullHeight-2},body]}>
          <ArrivingArt.Provider value={flyingArt && !reducedMotion ? p : undefined}>{children}</ArrivingArt.Provider>
        </Animated.View>
      </PlayerContents>}
    </Animated.View>
      {!reducedMotion && label && <Animated.View collapsable={false} renderToHardwareTextureAndroid pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.transit,transit]}>
        <View style={styles.transitCopy}><Label numberOfLines={1} style={styles.transitTitle}>{label}</Label><Label numberOfLines={1} tone="secondary">{subtitle}</Label></View>
        <View style={[styles.transitButton,{backgroundColor:colors.accent}]}><TransportGlyph name={playing?'pause':'play'} color={colors.onAccent} size={20}/></View>
      </Animated.View>}
    {!reducedMotion && flyingArt && item?.mediaKind==='music' && <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={[styles.fly,{width:edge,height:edge},cover]}>
      <Artwork cacheOnly={!presented} size={edge} uri={item.artworkUri} title={item.title} mediaKind={item.mediaKind} kind={item.artworkRef?.kind} entityId={item.artworkRef?.id ?? item.id}
        albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId} release={item.albumTitle && item.artist ? {artist:item.artist,title:item.albumTitle} : undefined} style={styles.art}/>
    </Animated.View>}
  </View>;
}
const styles=StyleSheet.create({
  dockAnchor:{position:'absolute',zIndex:9,alignItems:'center'},
  shadow:{width:'100%',maxWidth:540,borderRadius:34,boxShadow:'0 9px 24px rgba(0,0,0,.3)'},
  glass:{overflow:'hidden',borderWidth:1,borderRadius:34,paddingHorizontal:9,paddingTop:8,paddingBottom:6},
  upper:{overflow:'hidden'},upperMeasure:{position:'absolute',top:0,left:0,right:0},
  playerStage:{...StyleSheet.absoluteFill,zIndex:8},
  panel:{position:'absolute',alignItems:'center',overflow:'hidden',borderWidth:1,boxShadow:'0 10px 25px rgba(0,0,0,.3)'},
  fixedBody:{alignSelf:'center',position:'absolute',bottom:0},
  neck:{position:'absolute',width:298,height:48,transformOrigin:'center bottom'},fly:{position:'absolute',transformOrigin:'top left'},art:{borderRadius:20},
  transit:{position:'absolute',minHeight:48,flexDirection:'row',alignItems:'center',gap:12},transitCopy:{flex:1,minWidth:0},
  transitTitle:{fontSize:21,lineHeight:26,fontWeight:'700'},transitButton:{width:42,height:42,borderRadius:21,alignItems:'center',justifyContent:'center'},
});
