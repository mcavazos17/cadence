import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureConfig } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Artwork, IconButton, Label, durationLabel, terminalFace } from './components';
import { useCadenceTheme } from './theme';
import { hingeOffset, sleeveDimensions, turnSleeve, type GatefoldAdapter, type GatefoldAlbum, type GatefoldTrack, type InsidePage, type OpenSleeve, type SleeveView } from './gatefold-model';
import { sharedAlbumProfile } from '../metadata/native';
import type { MusicProfile } from '../metadata/provider';
import type { PlaybackSnapshot } from '../contracts/playback';

const faces = ['Front', 'Inside', 'Back'] as const;
const turn = { duration: 420, easing: Easing.out(Easing.cubic) };
const ink = '#282722', mutedInk = '#5D584E', paper = '#ECE8DC', selectedInk = '#563A71';
const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });

function PrintedHeading({ children }: React.PropsWithChildren) {
  return <Text accessibilityRole="header" style={styles.printHeading}>{children}</Text>;
}

function PrintedKicker({ label, page }: { label?: string; page: string }) {
  return <View style={styles.kickerRow}><Text numberOfLines={1} style={[styles.kicker, styles.flex]}>{label}</Text><Text style={styles.kicker}>{page}</Text></View>;
}

function Notes({ album, artwork, title, artist, loading }: { album?: GatefoldAlbum; artwork?: string; title: string; artist?: string; loading: boolean }) {
  const albumId = album?.albumId;
  const [record, setRecord] = useState<{ albumId: string; profile: MusicProfile }>();
  useEffect(() => {
    if (!albumId) return;
    let open = true;
    void sharedAlbumProfile(albumId).then(profile => {
      if (open && profile) setRecord({ albumId, profile });
    }).catch(() => undefined);
    return () => { open = false; };
  }, [albumId]);
  const profile = record && record.albumId === albumId ? record.profile : undefined;
  const facts = profile?.facts || album?.notes;
  const credits = new Map([profile?.source, profile?.descriptionCredit, ...(profile?.sources ?? [])]
    .filter(credit => !!credit).map(credit => [credit.url, credit]));
  return <ScrollView nestedScrollEnabled contentContainerStyle={styles.pagePadding}>
    <PrintedKicker label={artist || title} page="01 / 02" />
    {artwork && <Image accessible={false} source={{uri: artwork}} resizeMode="cover" style={styles.inset} />}
    <PrintedHeading>Liner notes</PrintedHeading>
    {facts && <Text selectable style={styles.prose}>{facts}</Text>}
    {profile?.description ? <Text selectable style={styles.prose}>{profile.description}</Text> : !loading && !facts && !album?.credits?.length ?
      <Text style={styles.prose}>No liner notes are available for this release.</Text> : null}
    {!!album?.credits?.length && <><Text style={styles.creditHeading}>Credits</Text>
      {album.credits.map((line, index) => <Text key={index} selectable style={styles.prose}>{line}</Text>)}</>}
    {[...credits.values()].map(credit => <View key={credit.url}>
      <Pressable accessibilityRole="link" style={styles.retry} onPress={() => void Linking.openURL(credit.url).catch(() => undefined)}>
        <Text style={[styles.trackText, styles.selected]}>{credit.label}</Text>
      </Pressable>
      {credit.license && (credit.licenseUrl
        ? <Pressable accessibilityRole="link" style={styles.retry} onPress={() => void Linking.openURL(credit.licenseUrl!).catch(() => undefined)}>
          <Text style={[styles.trackText, styles.selected]}>{credit.license}</Text></Pressable>
        : <Text style={styles.trackCredit}>{credit.license}</Text>)}
    </View>)}
  </ScrollView>;
}

function TrackPaper({ album, title, liveId, onPlay, pending, error, retry }: {
  album?: GatefoldAlbum; title: string; liveId?: string; onPlay: (track: GatefoldTrack) => void;
  pending?: string; error: boolean; retry: () => void;
}) {
  const tracks = album?.tracks ?? [];
  const multiDisc = useMemo(() => tracks.some(t => (t.disc ?? 0) > 1), [tracks]);
  return <FlatList data={tracks} keyExtractor={item => item.id} nestedScrollEnabled removeClippedSubviews={false}
    initialNumToRender={10} windowSize={4} contentContainerStyle={styles.pagePadding}
    ListHeaderComponent={<><PrintedKicker label={title} page="02 / 02" /><PrintedHeading>Track listing</PrintedHeading></>}
    ListEmptyComponent={error ? <Pressable accessibilityRole="button" accessibilityLabel="Retry album track listing" onPress={retry} style={styles.retry}>
      <Text style={styles.prose}>Couldn’t load this sleeve. Try again.</Text></Pressable> : !album ?
      <ActivityIndicator accessibilityLabel="Loading album tracks" color={selectedInk} /> :
      <Text style={styles.prose}>No verified track listing is available for this release.</Text>}
    renderItem={({item, index}) => {
      const selected = item.id === liveId;
      const disc = multiDisc && item.disc && tracks[index - 1]?.disc !== item.disc;
      return <View>{!!disc && <Text style={styles.creditHeading}>Disc {item.disc}</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel={`Play ${item.title}`}
          accessibilityState={{ selected, disabled: !item.available || !!pending, busy: pending === item.id }}
          disabled={!item.available || !!pending} onPress={() => onPlay(item)}
          style={({pressed}) => [styles.track, {backgroundColor: selected || pressed ? '#DFD7E3' : 'transparent'}]}>
          <Text style={styles.number}>{String(item.number ?? index + 1).padStart(2, '0')}</Text>
          <View style={styles.flex}><Text style={[styles.trackText, selected && styles.selected]}>{item.title}</Text>
            {!!item.artist && item.artist !== album?.artist && <Text style={styles.trackCredit}>{item.artist}</Text>}</View>
          <Text style={styles.length}>{!item.available ? 'Unavailable' : pending === item.id ? '…' : durationLabel(item.durationSeconds)}</Text>
        </Pressable></View>;
    }} />;
}

type Face = 'front' | 'notes' | 'tracks' | 'back';
function Leaf({ face, position, width, height, accessiblePage, children }: React.PropsWithChildren<{
  face: Face; position: SharedValue<number>; width: number; height: number; accessiblePage: boolean;
}>) {
  const leftOfHinge = face === 'notes' || face === 'back';
  const pose = useAnimatedStyle(() => {
    const p = position.get();
    const leftAngle = Math.max(0, 1 - p) * 180, rightAngle = -Math.max(0, p - 1) * 180;
    const angle = face === 'notes' ? leftAngle : face === 'front' ? leftAngle - 180 : face === 'tracks' ? rightAngle : rightAngle + 180;
    const visible = face === 'front' ? p < .5 : face === 'notes' ? p >= .5 && p < 2 : face === 'tracks' ? p > 0 && p <= 1.5 : p > 1.5;
    return { opacity: visible ? 1 : 0, zIndex: (p < 1 ? face === 'notes' || face === 'front' : face === 'back' || face === 'tracks') ? 2 : 1,
      transform: [{ perspective: width * 4 }, { rotateY: `${angle}deg` }] };
  });
  return <Animated.View pointerEvents={accessiblePage ? 'auto' : 'none'} accessibilityElementsHidden={!accessiblePage}
    importantForAccessibility={accessiblePage ? 'auto' : 'no-hide-descendants'}
    style={[styles.leaf, {width, height, left:leftOfHinge ? 0 : width, transformOrigin:leftOfHinge ? 'right center' : 'left center'}, pose]}>
    {children}
  </Animated.View>;
}

export function AlbumGatefold({ sleeve, adapter, snapshot, onClose, onPlayPause, onNext }: {
  sleeve: OpenSleeve; adapter: GatefoldAdapter; snapshot: PlaybackSnapshot; onClose: () => void; onPlayPause: () => void; onNext: () => void;
}) {
  const { colors, reducedMotion } = useCadenceTheme();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const [bounds, setBounds] = useState({width: screenWidth, height: Math.max(200, screenHeight / 2)});
  const [view, setView] = useState<SleeveView>(1), [page, setPage] = useState<InsidePage>('tracks');
  const [album, setAlbum] = useState<GatefoldAlbum>(), [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<string>(), [playError, setPlayError] = useState(false);
  const picking = useRef(false);
  const [artwork, setArtwork] = useState(sleeve.artwork);
  const item = sleeve.item;
  const liveItem = snapshot.queue[snapshot.index], liveId = liveItem?.mediaKind === 'music' ? liveItem.catalogSource?.trackId ?? liveItem.artworkTrackId ?? liveItem.id : undefined;
  const busy = snapshot.status === 'buffering' || snapshot.status === 'loading';
  const title = album?.title || item.albumTitle || item.title, artist = album?.artist || item.artist;
  const {wide, pageWidth, pageHeight} = sleeveDimensions(bounds.width, bounds.height, fontScale);
  const position = useSharedValue(1), origin = useSharedValue(1);
  const dragTarget = useSharedValue(1);
  const dragging = useSharedValue(false);
  const dragFrame = useSharedValue(-1);
  const { load } = adapter;
  useEffect(() => {
    let current = true;
    setFailed(false);
    void load(item, () => current).then(result => { if (current) setAlbum(result); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [load, item, attempt]);

  const select = useCallback((target: SleeveView) => {
    dragging.set(false);
    setView(target);
    position.set(reducedMotion ? target : withTiming(target, turn));
  }, [dragging, position, reducedMotion]);
  useEffect(() => {
    if (reducedMotion) { dragging.set(false); position.set(view); }
  }, [position, dragging, reducedMotion, view]);
  useEffect(() => () => { dragging.set(false); cancelAnimation(position); }, [dragging, position]);
  const gesture = useMemo<PanGestureConfig>(() => ({
    maxPointers:1, activeOffsetX:[-14,14], failOffsetY:[-9,9],
    onActivate: () => {
      'worklet';
      cancelAnimation(position);
      origin.set(position.get());
      dragTarget.set(position.get());
      dragging.set(true);
    },
    onUpdate: event => {
      'worklet';
      if (!dragging.get() || reducedMotion) return;
      const target = Math.min(2, Math.max(0, origin.get() - event.translationX / (pageWidth * .82)));
      if (target === dragTarget.get()) return;
      dragTarget.set(target);
      if (dragFrame.get() !== -1) return;

      // Motion events can arrive in bursts between vsyncs. Sample the latest finger
      // position once per display frame and stop as soon as the paper reaches it.
      let previousTime = 0;
      const advance = (time: number) => {
        if (!dragging.get()) { dragFrame.set(-1); return; }
        const goal = dragTarget.get();
        const current = position.get();
        const remaining = goal - current;
        if (Math.abs(remaining) * pageWidth < .08) {
          position.set(goal);
          dragFrame.set(-1);
          return;
        }
        const elapsed = previousTime ? time - previousTime : 1000 / 120;
        previousTime = time;
        position.set(current + remaining * (1 - Math.exp(-elapsed / 12)));
        dragFrame.set(requestAnimationFrame(advance));
      };
      dragFrame.set(requestAnimationFrame(advance));
    },
    onDeactivate: event => {
      'worklet';
      if (!dragging.get()) return;
      dragging.set(false);
      const frame = dragFrame.get();
      if (frame !== -1) cancelAnimationFrame(frame);
      dragFrame.set(-1);
      const target = turnSleeve(view, event.translationX, event.velocityX, event.canceled);
      position.set(reducedMotion ? target : withTiming(target, turn));
      scheduleOnRN(setView, target);
    },
  }), [position, origin, dragging, dragTarget, dragFrame, reducedMotion, pageWidth, view]);
  const pan = usePanGesture(gesture);
  const spread = useAnimatedStyle(() => ({transform:[{translateX:hingeOffset(position.get(), pageWidth, wide, page)}]}));
  const pick = async (track: GatefoldTrack) => {
    if (picking.current || !track.available || !album) return;
    picking.current = true;
    setPending(track.id); setPlayError(false);
    try { await adapter.play(item, track, album); } catch { setPlayError(true); }
    finally { picking.current = false; setPending(undefined); }
  };
  const active = (face: Face) => face === 'front' ? view === 0 : face === 'back' ? view === 2 : view === 1 && (wide || page === face);
  const cover = <Artwork title={title} uri={sleeve.artwork ?? item.artworkUri} size={pageWidth}
    kind={item.artworkRef?.kind} entityId={item.artworkRef?.id ?? item.artworkTrackId ?? item.catalogSource?.trackId ?? item.id}
    albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId}
    release={item.albumTitle && item.artist ? {title:item.albumTitle, artist:item.artist} : undefined} onDisplay={setArtwork}
    style={{height:pageHeight, borderRadius:0}} />;
  const leaf = (face: Face, children: React.ReactNode) => <Leaf face={face} position={position} width={pageWidth} height={pageHeight} accessiblePage={active(face)}>{children}</Leaf>;
  return <View style={[styles.screen, { backgroundColor:colors.background }]}>
    <View style={styles.bar}><IconButton name="back" label="Back to now playing" onPress={onClose} /><Label style={styles.barTitle}>Album sleeve</Label></View>
    <View style={styles.albumContext}>{artist && <Label numberOfLines={1} tone="secondary" style={styles.artist}>{artist}</Label>}
      <Label accessibilityRole="header" numberOfLines={2} style={styles.albumTitle}>{title}</Label></View>
    <GestureDetector gesture={pan}><View collapsable={false} style={styles.stage}
      onLayout={e => { const {width,height} = e.nativeEvent.layout; if (height > 0 && width > 0) setBounds(prev => prev.width === width && prev.height === height ? prev : {width,height}); }}>
      <Animated.View style={[{width:2 * pageWidth, height:pageHeight}, spread]}>
        {leaf('notes', <View style={[styles.paper, styles.notes]}>
          <Notes album={album} artwork={artwork} title={title} artist={artist} loading={!failed && !album} />
          <View pointerEvents="none" style={[styles.binding,styles.leftBinding]}/>
        </View>)}
        {leaf('tracks', <View style={styles.paper}>
          <TrackPaper album={album} title={title} liveId={liveId} onPlay={pick} pending={pending} error={failed} retry={() => setAttempt(v => v + 1)} />
          <View pointerEvents="none" style={styles.binding}/>
        </View>)}
        {leaf('front', <>{cover}<View pointerEvents="none" style={styles.frontShade} /><View style={styles.frontTitles}>
          {artist && <Text style={styles.coverArtist}>{artist}</Text>}<Text numberOfLines={3} adjustsFontSizeToFit style={styles.coverTitle}>{title}</Text>
        </View></>)}
        {leaf('back', <FlatList nestedScrollEnabled removeClippedSubviews={false} style={styles.back} contentContainerStyle={styles.pagePadding}
          data={album?.tracks ?? []} keyExtractor={t => t.id} initialNumToRender={12} windowSize={4}
          ListHeaderComponent={<>{artist && <Text style={styles.coverArtist}>{artist}</Text>}<Text style={styles.backTitle}>{title}</Text></>}
          ListEmptyComponent={<Text style={styles.backTrack}>{failed || album ? 'No verified track listing available.' : 'Loading track listing…'}</Text>}
          renderItem={({item:t,index}) => <Text style={styles.backTrack}>{String(t.number ?? index + 1).padStart(2, '0')}　{t.title}</Text>} />)}
      </Animated.View>
    </View></GestureDetector>
    <View style={styles.nav}>
      <IconButton name="back" label="Previous sleeve view" disabled={view === 0} onPress={() => select((view - 1) as SleeveView)} />
      <View style={[styles.segments,{backgroundColor:colors.surface,borderColor:colors.border}]}>
        {faces.map((name, i) => <Pressable key={name} accessibilityRole="tab" accessibilityLabel={name} accessibilityState={{selected:i === view}}
          onPress={() => select(i as SleeveView)} style={[styles.tab,i === view && {backgroundColor:colors.soft}]}>
          <Label style={styles.tabLabel} tone={i === view ? 'primary' : 'secondary'}>{name}</Label></Pressable>)}
      </View><IconButton name="chevron" label="Next sleeve view" disabled={view === 2} onPress={() => select((view + 1) as SleeveView)} />
    </View>
    {!wide && view === 1 && <Pressable accessibilityRole="button" onPress={() => setPage(page === 'tracks' ? 'notes' : 'tracks')} style={styles.pageSwitch}>
      <Label tone="accent" style={styles.tabLabel}>{page === 'tracks' ? 'Read liner notes' : 'See track listing'}</Label></Pressable>}
    {playError && <Label accessibilityLiveRegion="polite" tone="error" style={styles.error}>Couldn’t play that song. Try again.</Label>}
    {liveItem && <View style={[styles.mini,{backgroundColor:colors.surface,borderColor:colors.border}]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Return to now playing, ${liveItem.title}`} onPress={onClose} style={styles.miniIdentity}>
        <Artwork mediaKind={liveItem.mediaKind} title={liveItem.title} size={40} uri={liveItem.artworkUri}
          release={liveItem.artist && liveItem.albumTitle ? { artist:liveItem.artist,title:liveItem.albumTitle } : undefined}
          kind={liveItem.artworkRef?.kind} entityId={liveItem.artworkRef?.id ?? liveItem.artworkTrackId ?? liveItem.catalogSource?.trackId ?? (liveItem.mediaKind === 'music' ? liveItem.id : undefined)}
          albumId={liveItem.artworkAlbumId} albumTrackId={liveItem.catalogSource?.trackId} />
        <View style={styles.flex}><Label numberOfLines={1} style={styles.miniTitle}>{liveItem.title}</Label>
          {liveItem.artist && <Label numberOfLines={1} tone="secondary" style={styles.tabLabel}>{liveItem.artist}</Label>}</View>
      </Pressable>
      <IconButton name={snapshot.status === 'playing' ? 'pause' : 'play'} label={snapshot.status === 'playing' ? 'Pause' : 'Play'} disabled={busy} onPress={onPlayPause}/>
      <IconButton name="next" label="Next track" disabled={snapshot.index + 1 >= snapshot.queue.length && !snapshot.controls?.shuffle && snapshot.controls?.repeat !== 'all'} onPress={onNext}/>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  screen:{flex:1,minWidth:0}, flex:{flex:1,minWidth:0}, bar:{minHeight:50,paddingHorizontal:8,flexDirection:'row',alignItems:'center',gap:4},
  barTitle:{fontWeight:'600'}, albumContext:{paddingHorizontal:22,paddingBottom:8,maxWidth:930,width:'100%',alignSelf:'center'},
  artist:{fontSize:13,lineHeight:18,fontWeight:'600'}, albumTitle:{fontSize:31,lineHeight:36,fontWeight:'700',letterSpacing:-1},
  stage:{flex:1,minHeight:1,overflow:'hidden',justifyContent:'center',alignItems:'center'},
  leaf:{position:'absolute',top:0,overflow:'hidden',borderRadius:3,backgroundColor:paper},
  paper:{flex:1,backgroundColor:'#E8E4D8'}, notes:{backgroundColor:paper},
  pagePadding:{paddingHorizontal:20,paddingVertical:17}, kickerRow:{flexDirection:'row',alignItems:'center',gap:10,marginBottom:10},
  kicker:{color:mutedInk,fontSize:10,letterSpacing:1.1,lineHeight:15,fontFamily:terminalFace,textTransform:'uppercase'},
  inset:{height:85,width:'100%',marginBottom:7}, printHeading:{fontSize:29,lineHeight:35,letterSpacing:-1.2,fontFamily:serif,color:ink,marginBottom:8},
  prose:{fontFamily:serif,fontSize:16,lineHeight:23,color:ink,marginBottom:9},creditHeading:{fontSize:12,lineHeight:18,letterSpacing:.8,textTransform:'uppercase',fontWeight:'700',color:mutedInk,marginTop:10,marginBottom:4},
  track:{minHeight:48,flexDirection:'row',alignItems:'center',gap:7,borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#BDB6A8',paddingHorizontal:2,paddingVertical:5},
  number:{fontSize:11,fontFamily:terminalFace,color:mutedInk},trackText:{fontFamily:serif,fontSize:16,color:ink},
  trackCredit:{fontFamily:serif,fontSize:13,color:mutedInk,marginTop:1},
  selected:{color:selectedInk,fontWeight:'700'},length:{fontSize:10,fontFamily:terminalFace,color:mutedInk,maxWidth:'35%'},retry:{minHeight:48,justifyContent:'center'},
  binding:{position:'absolute',left:0,top:0,bottom:0,width:13,backgroundImage:'linear-gradient(90deg, rgba(63,48,33,.23), rgba(63,48,33,.07) 37%, transparent)'},
  leftBinding:{left:undefined,right:0,backgroundImage:'linear-gradient(270deg, rgba(63,48,33,.24), rgba(63,48,33,.06) 40%, transparent)'},
  frontShade:{...StyleSheet.absoluteFill,backgroundImage:'linear-gradient(180deg, transparent 20%, rgba(10,12,18,.12) 43%, rgba(10,12,18,.86) 100%)'},
  frontTitles:{position:'absolute',left:20,right:16,bottom:22},coverArtist:{color:'#F1EADA',fontFamily:terminalFace,fontSize:12,letterSpacing:1.4,textTransform:'uppercase',fontWeight:'700'},
  coverTitle:{fontFamily:serif,fontSize:42,lineHeight:47,color:'#FFFAEF',letterSpacing:-1.4,marginTop:5},
  back:{flex:1,backgroundColor:'#173B42',backgroundImage:'linear-gradient(130deg,#294952,#163A40 75%,#103139)'},
  backTitle:{fontFamily:serif,fontSize:34,lineHeight:41,color:'#F8F0DE',marginVertical:12,letterSpacing:-1},
  backTrack:{fontFamily:serif,fontSize:16,lineHeight:24,color:'#E4E2D5',marginBottom:2},
  nav:{flexDirection:'row',paddingHorizontal:4,alignItems:'center',justifyContent:'center',gap:3,marginTop:6},
  segments:{flexDirection:'row',flexShrink:1,borderRadius:30,borderWidth:1,padding:2},tab:{minHeight:48,minWidth:48,borderRadius:24,paddingHorizontal:9,justifyContent:'center',alignItems:'center',flexShrink:1},
  tabLabel:{fontSize:13,lineHeight:18,fontWeight:'600',textAlign:'center'},pageSwitch:{minHeight:48,alignItems:'center',justifyContent:'center',alignSelf:'center',paddingHorizontal:12},
  mini:{flexDirection:'row',alignItems:'center',gap:2,borderRadius:15,borderWidth:1,padding:5,marginHorizontal:14,marginTop:6,marginBottom:6,maxWidth:850,alignSelf:'center',width:'94%'},
  miniIdentity:{flex:1,minWidth:0,minHeight:48,flexDirection:'row',alignItems:'center',gap:9},miniTitle:{fontSize:14,lineHeight:19,fontWeight:'700'},error:{fontSize:13,textAlign:'center'},
});
