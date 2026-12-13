import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetch } from 'expo/fetch';
import type { DirectoryFetch } from '../discovery/public-directory';
import { deezerEditions, deezerSamples } from '../music-requests/deezer-previews';
import { openingSample, previewSearchTerm, previewMetadataCache,
  type PreviewEdition, type PreviewListing, type PreviewSelection, type SampleTrack } from '../music-requests/previews';
import { ActionButton, Artwork, IconButton, Label, Title } from './components';
import { DeezerPreviewPlayer } from './DeezerPreviewPlayer';
import { MotionScene } from './Motion';
import { useCadenceTheme } from './theme';
import { GlassSheet, SheetScrollView } from './GlassSheet';

interface PreviewRequest { candidate: PreviewSelection; preferredSong?: string }
const PreviewContext = createContext<((value: PreviewRequest) => () => void) | null>(null);

export function PreviewHost({ children }: React.PropsWithChildren) {
  const [opened, setOpened] = useState<PreviewRequest | null>(null);
  const close = useCallback(() => setOpened(null), []);
  const open = useCallback((request:PreviewRequest) => {
    setOpened(request);
    return () => setOpened(current => current===request ? null : current);
  },[]);
  return <PreviewContext.Provider value={open}>{children}
    {opened && <PreviewSheet key={JSON.stringify([opened.candidate.kind, opened.candidate.artist, opened.candidate.title, opened.candidate.albumTitle, opened.candidate.year, opened.preferredSong])} {...opened} onClose={close} />}
  </PreviewContext.Provider>;
}

export function CandidatePreview({ candidate, preferredSong, compact, closeOnUnmount=false }: PreviewRequest & { compact?: boolean; closeOnUnmount?:boolean }) {
  const open = useContext(PreviewContext);
  const closeOwned=useRef<undefined|(()=>void)>(undefined);
  useEffect(()=>()=>{if(closeOnUnmount) closeOwned.current?.();},[closeOnUnmount]);
  if (!open || !previewSearchTerm(candidate)) return null;
  const label = 'Preview ' + candidate.title + ' by ' + candidate.artist;
  const press = () => { closeOwned.current=open({ candidate, preferredSong }); };
  return compact ? <IconButton label={label} name="play" onPress={press} /> :
    <ActionButton secondary icon="play" label="Preview" accessibilityLabel={label} onPress={press} />;
}

const directory = fetch as unknown as DirectoryFetch;
const metadata = previewMetadataCache();
type Result =
  | { phase: 'loading' | 'error' }
  | { phase: 'unavailable'; choices?: PreviewEdition[] }
  | { phase: 'choose'; choices: PreviewEdition[] }
  | { phase: 'ready'; choices: PreviewEdition[]; listing: PreviewListing; song: SampleTrack };

function PreviewSheet({ candidate, preferredSong, onClose }: PreviewRequest & { onClose: () => void }) {
  const { colors, material } = useCadenceTheme();
  const {width, height, fontScale} = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const docked = width >= 690 && height >= 520 && fontScale < 1.45;
  useEffect(() => {
    if (!docked) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => back.remove();
  }, [docked, onClose]);
  const [result, setResult] = useState<Result>({phase:'loading'});
  const found = useRef<{candidate: PreviewSelection; revision: number; choices: PreviewEdition[]} | undefined>(undefined);
  const [selected, setSelected] = useState<number>();
  const [pickTrack, setPickTrack] = useState(false);
  const [revision, retry] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(state !== 'background'));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setPickTrack(false);
    setResult({phase:'loading'});
    void (async () => {
      try {
        const cached = metadata.read(candidate);
        const prior = found.current;
        const choices = prior?.candidate === candidate && prior.revision === revision ? prior.choices :
          cached?.choices ?? await deezerEditions(directory, candidate, signal);
        if (signal.aborted) return;
        found.current = {candidate,revision,choices};
        if (!choices.length) { setResult({phase:'unavailable'}); return; }
        const edition = choices.length === 1 ? choices[0] : choices.find(item => item.id === selected);
        if (!edition) { setResult({phase:'choose',choices}); return; }
        const listing = cached?.editionId === edition.id ? cached.listing : await deezerSamples(directory,edition,signal);
        if (signal.aborted) return;
        const song = openingSample(listing,candidate.title,preferredSong);
        if (!song) { setResult({phase:'unavailable',choices}); return; }
        metadata.remember(candidate,choices,edition,listing);
        setResult({phase:'ready',choices,listing,song});
      } catch { if (!signal.aborted) setResult({phase:'error'}); }
    })();
    return () => controller.abort();
  }, [candidate,preferredSong,selected,revision]);
  const ready = result.phase === 'ready' ? result : undefined;
  const album = ready?.listing.album || candidate.albumTitle || (candidate.kind === 'album' ? candidate.title : undefined);
  const sheet = <View style={[styles.sheet, docked ? [styles.dockedSheet, material.panel, {width:Math.min(380, Math.floor(width * .48)),maxHeight:Math.floor(height * .56)}] : styles.modalBody]}>
      <View style={styles.header}><Artwork title={album || candidate.title} size={44}
        release={album ? {artist:candidate.artist,title:album} : undefined} />
        <View style={styles.copy}><Label tone="accent" style={styles.source}>DEEZER PREVIEW</Label>
        <Title style={styles.title}>{ready?.song.title || candidate.title}</Title>
        <Label tone="secondary">{ready?.song.artist || candidate.artist}{ready?.listing.album ? ' · ' + ready.listing.album : ''}</Label>
      </View><IconButton name="close" label="Close preview" onPress={onClose} /></View>
      <SheetScrollView bounces={false} contentContainerStyle={styles.content}>
        {result.phase === 'loading' && <ActivityIndicator color={colors.accent} accessibilityLabel="Finding Deezer preview" />}
        {result.phase === 'unavailable' && <><Label accessibilityLiveRegion="polite">Deezer has no matching sample for this release.</Label>
          {result.choices && result.choices.length > 1 && <ActionButton secondary label="Choose another edition" onPress={() => setSelected(undefined)} />}</>}
        {result.phase === 'error' && <><Label accessibilityLiveRegion="polite">Deezer couldn’t load this preview.</Label>
          <ActionButton secondary label="Retry preview" onPress={() => retry(n => n + 1)} /></>}
        {result.phase === 'choose' && <><Label>Choose an edition to preview</Label>{result.choices.map(item =>
          <ActionButton secondary key={item.id} label={[item.album || candidate.title,item.year,
            item.trackCount ? item.trackCount + ' tracks' : undefined,item.rating].filter(Boolean).join(' · ')}
            onPress={() => setSelected(item.id)} />)}</>}
        {ready && <>
          {foreground && <DeezerPreviewPlayer key={ready.song.id} song={ready.song} onClose={onClose} />}
          {ready.listing.tracks.length > 1 && <ActionButton secondary label={pickTrack ? 'Hide tracks' : 'Choose another track'} onPress={() => setPickTrack(!pickTrack)} />}
          {pickTrack && ready.listing.tracks.map(song => <ActionButton secondary key={song.id} label={song.title}
            onPress={() => { setResult({...ready,song}); setPickTrack(false); }} />)}
          {ready.choices.length > 1 && <ActionButton secondary label="Choose another edition" onPress={() => setSelected(undefined)} />}
        </>}
      </SheetScrollView>
    </View>;
  if (docked) return <View pointerEvents="box-none" style={[StyleSheet.absoluteFill,styles.dock, {
    paddingBottom:insets.bottom + 84,paddingRight:insets.right + 14}]}>
    <MotionScene animateOnMount variant="sheet" destination="preview">{sheet}</MotionScene>
  </View>;
  return <GlassSheet onRequestClose={onClose} accessibilityLabel="Dismiss preview">{sheet}</GlassSheet>;
}
const styles = StyleSheet.create({
  dock:{alignItems:'flex-end',justifyContent:'flex-end'},source:{fontSize:10,lineHeight:16,fontWeight:'700',letterSpacing:1.3},
  sheet:{paddingHorizontal:16,paddingBottom:16,gap:12},
  modalBody:{flexShrink:1},
  dockedSheet:{paddingTop:16,borderRadius:20,borderWidth:1},
  header:{flexDirection:'row',gap:12,alignItems:'center'},copy:{flex:1,minWidth:0}, title:{fontSize:22,lineHeight:29},
  content:{gap:12,paddingBottom:4},
});
