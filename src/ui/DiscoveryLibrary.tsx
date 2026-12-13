import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MediaRowsSkeleton } from './LoadingSkeleton';
import { ActivityIndicator, AppState, BackHandler, ImageBackground, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { FlatList } from './DockScroll';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ReleaseRequestActions } from '../music-requests/selected-releases';
import { moodIds, savedTracksId, type MixMood, type PlayableDiscoveryTrack, type SuggestedRelease } from '../session/discovery-wire';
import { ActionButton, Artwork, CollectionLink, IconButton, Label, Notice, SectionHeading, Title } from './components';
import { DiscoveryBrowser, discoveryQueue, likedSongLink, type DiscoveryApi, type DiscoveryRow, type DiscoveryView } from './discovery-browser';
import { Icon } from './Icons';
import { MotionPressable, MotionScene } from './Motion';
import { SelectedReleases } from './SelectedReleases';
import { SpotifyLikesReview } from './SpotifyLikesReview';
import { RediscoveryMix, type RediscoveryApi } from './RediscoveryMix';
import { rediscoveryTitle } from './spotify-history-label';
import type { RecordingReviewApi } from '../session/liked-review';
import { useCadenceTheme } from './theme';
import type { MusicQueue } from '../playback/music-continuation';

interface Props {
  api: DiscoveryApi; reviewApi?: RecordingReviewApi; historyApi?:RediscoveryApi; initial: 'weekly' | 'imports' | 'liked' | 'rediscovery'; embedded?: boolean; supported: boolean; supportsMood: boolean; actions: ReleaseRequestActions;
  play: (queue: MusicQueue<PlayableDiscoveryTrack>, stillHere: () => boolean, shuffle?:boolean) => Promise<void>; onBack: () => void;
}
const moodLabels: Record<MixMood, string> = { chill: 'Chill', focus: 'Focus', energize: 'Energize' };
const tabLabels = { weekly: 'This week', mood: 'By mood', imports: 'From Spotify' } as const;
const likedCollection: DiscoveryView = { kind:'playlist', playlist:{kind:'savedTracks',id:savedTracksId,name:'Liked Songs',trackCount:0} };
export function DiscoveryLibrary(props: Props) {
  const { colors, material } = useCadenceTheme();
  const [destination, setView] = useState<DiscoveryView>(() => props.initial === 'liked'
    ? likedCollection : { kind: props.initial==='rediscovery'?'weekly':props.initial });
  const [rediscovery,setRediscovery]=useState(props.initial==='rediscovery' && !!props.historyApi);
  const [review, setReview] = useState<SuggestedRelease>();
  const [reviewingLikes, setReviewingLikes] = useState(false);
  const missing = reviewingLikes && !!props.reviewApi;
  const view = missing && rediscovery ? likedCollection : destination;
  const inWeek = view.kind === 'weekly' || view.kind === 'suggestions';
  const nested = view.kind === 'playlist' || view.kind === 'missing' || view.kind === 'suggestions';
  const back = useCallback(() => {
    if (missing) setReviewingLikes(false);
    else if (rediscovery) { if (props.initial==='rediscovery') props.onBack(); else setRediscovery(false); }
    else if (review) setReview(undefined);
    else if (nested && props.initial !== 'liked') setView({ kind: inWeek ? 'weekly' : 'imports' });
    else props.onBack();
  }, [missing, rediscovery, review, nested, inWeek, props.initial, props.onBack]);
  useEffect(() => {
    if (missing || (!props.embedded && !nested && !review && !rediscovery)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [props.embedded, nested, review, back, missing, rediscovery]);
  const title = view.kind === 'playlist' ? view.playlist.name : view.kind === 'weekly' ? 'Monday Mix' : view.kind === 'mood' ? 'Mood mixes' :
    view.kind === 'imports' ? 'Spotify imports' : view.kind === 'missing' ? 'Missing music' : 'Beyond your library';
  const heading = (onBack: () => void) => <View style={styles.heading}><IconButton name="back" label="Go back" onPress={onBack} /><View style={styles.copy}><Title style={styles.title}>{title}</Title></View></View>;
  return <SafeAreaView edges={props.embedded ? [] : undefined} style={[styles.root, material.backdrop]}>
    {rediscovery && !missing && props.historyApi ? <RediscoveryMix api={props.historyApi} play={props.play} onBack={back} onReview={props.reviewApi?()=>setReviewingLikes(true):undefined}/> :
      review ? <SelectedReleases releases={[{ groupId: review.releaseGroupId, album: review.title, artist: review.artist, song: '' }]}
      actions={props.actions} onBack={back} /> : <>
      {!missing && heading(back)}
      {props.supported ? <MotionScene style={styles.root} destination={view.kind + (view.kind === 'mood' ? view.mood : view.kind === 'playlist' ? view.playlist.id : '')}>
        {!nested ? <View accessibilityRole="tablist" style={styles.tabs}>{(['weekly', 'mood', 'imports'] as const).filter(key => key !== 'mood' || props.supportsMood).map(key =>
          <MotionPressable accessibilityRole="tab" accessibilityState={{ selected: view.kind === key }} key={key}
            onPress={() => { if (view.kind !== key) setView(key === 'mood' ? { kind: key, mood: 'chill' } : { kind: key }); }}
            style={[styles.tab, { borderBottomColor: view.kind === key ? colors.accent : colors.border }]}>
            <Label tone={view.kind === key ? 'accent' : 'secondary'}>{tabLabels[key]}</Label>
          </MotionPressable>)}</View> : null}
        {view.kind === 'mood' ? <View style={styles.moods} accessibilityRole="radiogroup" accessibilityLabel="Choose a mood">
          {moodIds.map(id => <MotionPressable key={id} accessibilityRole="radio" accessibilityState={{ checked: id === view.mood }}
            onPress={() => setView({ kind: 'mood', mood: id })} style={[styles.moodOption, { borderColor: id === view.mood ? colors.accent : colors.border,
              backgroundColor: id === view.mood ? colors.soft : colors.surface }]}>
            <Label tone={id === view.mood ? 'accent' : 'secondary'}>{moodLabels[id]}</Label>
          </MotionPressable>)}</View> : null}
        <Collection key={view.kind === 'playlist' ? view.playlist.id : view.kind === 'mood' ? view.mood : view.kind} view={view} api={props.api}
          missing={missing && props.reviewApi ? { api:props.reviewApi, rediscovery, heading, back, showSongs:() => {
            setReviewingLikes(false);
            if (rediscovery) { setRediscovery(false); setView(likedCollection); }
          } } : undefined}
          open={setView} review={setReview} onRediscovery={props.historyApi?()=>setRediscovery(true):undefined} onMissingLikes={props.reviewApi ? () => setReviewingLikes(true) : undefined} requestsEnabled={props.actions.enabled} play={props.play} />
      </MotionScene> : <View style={styles.body}><Notice message="Connect to a Cadence server with Spotify imports and weekly discovery enabled." /></View>}
    </>}
  </SafeAreaView>;
}
function weekLabel(date: string) {
  const stamp = new Date(date + 'T12:00:00Z');
  return Number.isNaN(stamp.valueOf()) ? date : stamp.toLocaleDateString(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' });
}
function Collection({ api, view, open, review, onMissingLikes, onRediscovery, missing, requestsEnabled, play }: {
  api: DiscoveryApi; view: DiscoveryView; open: (view: DiscoveryView) => void; review: (release: SuggestedRelease) => void;
  onMissingLikes?: () => void;
  missing?: { api:RecordingReviewApi; rediscovery:boolean; heading:(back:()=>void)=>React.ReactNode; back:()=>void; showSongs:()=>void };
  onRediscovery?: () => void;
  requestsEnabled: boolean; play: Props['play'];
}) {
  const { colors, material } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const [browser] = useState(() => new DiscoveryBrowser(view, api));
  const state = useSyncExternalStore(browser.subscribe, browser.getSnapshot);
  const alive = useRef(true), preparing = useRef(false);
  const [playing, setPlaying] = useState(false), [playError, setPlayError] = useState(false);
  const [failedLink, setFailedLink] = useState<string>();
  useEffect(() => {
    alive.current = true;
    void browser.load();
    const sub = AppState.addEventListener('change', value => { if (value === 'active') void browser.refresh(); });
    // Refresh at the first New York date change while the weekly screen is open.
    const nyDate = () => new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York' });
    let date = nyDate();
    const timer = view.kind === 'weekly' || view.kind === 'suggestions' || view.kind === 'mood' ? setInterval(() => {
      const next = nyDate();
      if (next !== date && AppState.currentState === 'active') { date = next; void browser.load(); }
    }, 60000) : undefined;
    return () => { alive.current = false; browser.dispose(); sub.remove(); if (timer) clearInterval(timer); };
  }, [browser, view.kind]);
  async function start(index: number) {
    if (preparing.current) return;
    const queue = discoveryQueue(state.rows, index);
    if (!queue.items.length) return;
    preparing.current = true; setPlaying(true); setPlayError(false);
    try { await play(queue, () => alive.current); } catch { if (alive.current) setPlayError(true); }
    finally { preparing.current = false; if (alive.current) setPlaying(false); }
  }
  const summary = state.summary;
  const weekly = view.kind === 'weekly', imported = view.kind === 'imports';
  const savedLikes = view.kind === 'playlist' && view.playlist.kind === 'savedTracks';
  const knownLikes = savedLikes && view.kind === 'playlist' ? view.playlist.trackCount : undefined;
  const [fetchedCount, setFetchedCount] = useState<number>();
  useEffect(() => {
    if (!savedLikes || knownLikes) return;
    let current = true;
    void api.discoveryPlaylists().then(page => {
      const collection = page.items.find(item => item.id === savedTracksId);
      if (current) setFetchedCount(collection?.trackCount);
    }).catch(() => {});
    return () => { current = false; };
  }, [api, knownLikes, savedLikes]);
  const likeCount = knownLikes || fetchedCount;
  const empty = view.kind === 'mood' ? 'No songs in your library match this mood yet. Try another mood or explore your weekly mix.' :
    weekly ? 'This mix needs playable music in your Cadence library. Add music and listen to your favorites.' :
    imported ? 'To bring your playlists into Cadence, import the playlist files from Spotify’s Account data export.' :
    state.playableOnly ? 'No liked songs are playable in your Cadence library yet.' :
    savedLikes ? 'No liked songs have been imported. Spotify includes your saved tracks in YourLibrary.json in its Account data export. Import that file on your Cadence server.' :
    view.kind === 'missing' ? 'No imported recordings are awaiting a match.' : view.kind === 'playlist' ? 'This playlist is empty.' :
    state.suggestionStatus === 'no_seeds' ? 'Listen to or favorite music in Cadence to give discovery a starting point.' :
    state.suggestionStatus === 'unavailable' ? 'The music catalog is unavailable. Refresh to try again.' : 'No new releases were found for this week.';
  function render({ item, index }: { item: DiscoveryRow; index: number }) {
    if (item.type === 'playlist') return <CollectionLink icon="queue" title={item.item.name} detail={item.item.trackCount + (item.item.trackCount === 1 ? ' song' : ' songs')}
      onPress={() => open({ kind: 'playlist', playlist: item.item })} />;
    const song = item.item;
    const trackId = item.type === 'pick' || item.type === 'slot' ? item.item.trackId : undefined;
    const reason = item.type === 'pick' || item.type === 'suggestion' ? item.item.reason :
      item.item.status === 'ambiguous' ? 'Multiple library matches' : item.item.status === 'missing' ? 'Missing from library' : undefined;
    const actionable = !!trackId || item.type === 'suggestion' && requestsEnabled;
    const spotifyUrl = likedSongLink(view, item);
    const album = 'album' in song ? song.album : undefined;
    const identity = <><Artwork title={song.title} entityId={trackId} size={48}
      release={album && song.artist ? {artist:song.artist, title:album} : undefined} />
      <View style={styles.copy}><Label style={styles.name} numberOfLines={2}>{song.title}</Label>
        <Label tone="secondary" numberOfLines={2}>{[song.artist,album].filter(Boolean).join(' · ')}</Label>
        {reason && <Label tone={trackId || item.type === 'suggestion' ? 'accent' : 'secondary'} style={styles.note}>{reason}</Label>}
        {spotifyUrl && failedLink === spotifyUrl && <Label accessibilityLiveRegion="polite" tone="error" style={styles.note}>Couldn’t open Spotify.</Label>}
      </View></>;
    if (actionable) return <MotionPressable accessibilityRole="button"
      accessibilityLabel={(trackId ? 'Play ' : 'Review release ') + song.title + ', ' + song.artist}
      disabled={!!trackId && playing} onPress={() => item.type === 'suggestion' ? review(item.item) : void start(index)}
      style={[styles.row, { borderBottomColor: colors.border }]}>{identity}
      {trackId ? <View style={[styles.playPill, {backgroundColor:colors.accent}]}><Icon name="play" size={14} color={colors.onAccent} />
        <Label style={[styles.playText, {color:colors.onAccent}]}>Play</Label></View> : <Icon name="chevron" size={18} color={colors.secondary} />}
    </MotionPressable>;
    const stackedLink = !!spotifyUrl && (fontScale >= 1.35 || width < 340);
    return <View style={[styles.row, stackedLink && styles.stackedRow, {borderBottomColor:colors.border}]}>
      {stackedLink ? <View style={styles.songIdentity}>{identity}</View> : identity}
      {spotifyUrl && <MotionPressable accessibilityRole="link" accessibilityLabel={`Open ${song.title} by ${song.artist} in Spotify`}
        style={[styles.spotifyLink, stackedLink && styles.stackedLink, {borderColor:colors.highlight}]} onPress={async () => {
          setFailedLink(undefined);
          try { await Linking.openURL(spotifyUrl); } catch { if (alive.current) setFailedLink(spotifyUrl); }
        }}><Label style={styles.linkText}>Open in Spotify ↗</Label></MotionPressable>}
    </View>;
  }
  function selectSongs(playable: boolean) {
    missing?.showSongs();
    void browser.selectPlayableOnly(playable, !!missing);
  }
  const likedHeader = savedLikes && <View style={styles.header}>
        <View style={[styles.likedHero, material.panel]}><View style={styles.copy}>
          <Label tone="secondary">From Spotify</Label>
          <Label style={styles.name}>{likeCount !== undefined ? likeCount.toLocaleString() + ' liked songs' : 'Liked Songs'}</Label>
        </View><Icon name="heart" color={colors.highlight} size={64} /></View>
        <View style={styles.likeFilters} accessibilityRole="radiogroup" accessibilityLabel="Filter liked songs">
          {([
            { label: 'All songs', icon: 'queue', selected: !missing && !state.playableOnly, press: () => selectSongs(false) },
            { label: 'Missing', icon: 'search', selected: !!missing, press: onMissingLikes },
            { label: 'Playable in Cadence', icon: 'play', selected: !missing && !!state.playableOnly, press: () => selectSongs(true) },
          ] as const).map(({ label, icon, selected, press }) => {
            if (!press) return null;
            return <MotionPressable key={label} accessibilityRole="radio" accessibilityState={{ checked: selected }}
              onPress={press} style={[styles.likeFilter, width < 560 && { flexBasis: label === 'Playable in Cadence' || width / fontScale < 275 ? '100%' : '45%' }, selected ? material.selectedPill : material.pill]}>
              <Icon name={icon} color={selected ? material.selectedText : colors.secondary} size={16} />
              <Label style={[styles.filterText, selected && {color: material.selectedText}]} tone={selected ? 'primary' : 'secondary'}>{label}</Label></MotionPressable>;
          })}
        </View>
      </View>;
  if (missing) {
    const backToCollection = () => {
      if (!missing.rediscovery) void browser.selectPlayableOnly(!!state.playableOnly, true);
      missing.back();
    };
    return <SpotifyLikesReview api={missing.api} supportsHistory={!!onRediscovery} rediscovery={missing.rediscovery}
      onBack={backToCollection} gallery={{heading:missing.heading(backToCollection), header:likedHeader, bodyStyle:styles.body}} />;
  }
  return <><FlatList key={state.playableOnly ? 'playable' : 'all'} data={state.rows} keyExtractor={(row, i) => row.type === 'playlist' ? row.item.id : row.type === 'suggestion' ? row.item.releaseGroupId :
    row.type === 'pick' ? row.item.trackId : String(i) + ':' + row.item.key} renderItem={render} contentContainerStyle={styles.body}
    refreshing={!!state.refreshing} onRefresh={() => void browser.refresh()}
    onEndReachedThreshold={0.4} onEndReached={() => { if (!state.playableOnly && !state.error && state.next !== undefined) void browser.load(true); }}
    ListHeaderComponent={<View style={styles.header}>
      {likedHeader}
      {view.kind === 'mood' ? <View style={[styles.feature, material.panel]}>
        <Title style={styles.featureTitle}>{moodLabels[view.mood]} mix</Title>
        {state.rows.length ? <><Label tone="secondary">{state.rows.length === 1 ? '1 song' : state.rows.length + ' songs'} from your library</Label>
          <ActionButton icon="play" label={'Play ' + moodLabels[view.mood] + ' mix'} busy={playing} onPress={() => void start(0)} /></> : null}
      </View> : null}
      {weekly ? <ImageBackground source={require('../../assets/monday-mix.jpg')} resizeMode="cover" imageStyle={{borderRadius:14}}
        style={styles.weekHero}><View style={styles.weekOverlay}>
        <Label style={[styles.name, styles.white]}>{state.week ? 'Week of ' + weekLabel(state.week) : 'Every Monday'}</Label>
        <Title style={[styles.featureTitle, styles.white]}>Your Monday mix</Title>
        {state.rows.length ? <ActionButton icon="play" label="Play this week’s mix" busy={playing} onPress={() => void start(0)} /> : null}
      </View></ImageBackground> : null}
      {(weekly||imported)&&onRediscovery?<CollectionLink icon="repeat" title={rediscoveryTitle} detail="Play old favorites from your Spotify history" onPress={onRediscovery}/>:null}
      {weekly ? <CollectionLink icon="search" title="Beyond your library" detail="Explore releases you could add" onPress={() => open({ kind: 'suggestions' })} /> : null}
      {view.kind === 'suggestions' && state.week ? <Label tone="secondary">Release suggestions for the week of {weekLabel(state.week)}.</Label> : null}
      {imported ? <><CollectionLink icon="heart" title="Liked Songs" detail={state.likedSongs ? state.likedSongs.trackCount.toLocaleString() + ' saved on Spotify' : 'Songs saved in your Spotify library'}
        onPress={() => open({ kind: 'playlist', playlist: state.likedSongs ?? { kind: 'savedTracks', id: savedTracksId, name: 'Liked Songs', trackCount: 0 } })} />
        {summary ? <View style={[styles.feature, material.panel]}>
        <SectionHeading title="Your import" /><Label>{summary.matched} matched · {summary.missing} missing · {summary.ambiguous} to review</Label>
        <Label tone="secondary">{summary.playlists.toLocaleString()} playlists · {summary.savedTracks.toLocaleString()} saved tracks · {summary.savedAlbums.toLocaleString()} saved albums · {summary.followedArtists.toLocaleString()} artists followed · {summary.history.toLocaleString()} listening events</Label>
      </View> : null}
        {state.summaryFailed ? <Notice message="Import totals could not be refreshed." actionLabel="Retry totals" action={() => void browser.loadSummary()} /> : null}
        <CollectionLink icon="search" title="Missing music" detail="Unmatched recordings and possible matches" onPress={() => open({ kind: 'missing' })} /><SectionHeading title="Playlists" /></> : null}
      {state.playableOnly && view.kind === 'playlist' ? <>
        {state.loaded || state.loading ? <Label tone="secondary">{state.loading || state.next !== undefined
          ? `${(state.checked ?? 0).toLocaleString()} of ${Math.max(state.checked ?? 0, likeCount ?? 0).toLocaleString()} likes checked · ${state.rows.length} playable`
          : `${state.rows.length.toLocaleString()} playable ${state.rows.length === 1 ? 'song' : 'songs'}`}</Label> : null}
        {state.rows.length > 0 && state.rows.length <= 100 && !state.loading && state.next === undefined && !state.error
          ? <ActionButton icon="play" label="Play all" busy={playing} onPress={() => void start(0)} /> : null}
      </> : view.kind === 'playlist' && view.playlist.description ? <Label tone="secondary">{view.playlist.description}</Label> : null}
      {view.kind === 'missing' && state.acquisition ? <View style={[styles.feature, material.panel]}>
        <SectionHeading title="Automatic requests" /><Label>{state.acquisition.enabled ? 'Enabled' : 'Off'}{state.acquisition.enabled ? (state.acquisition.allowAlbums ? ' · Full releases allowed' : ' · Tracks only') : ''}</Label>
        {state.acquisition.enabled && state.acquisition.likedOnly ? <Label tone="secondary">Only missing songs from your Spotify Liked Songs are requested automatically.</Label> : null}
        <Label tone="secondary">{state.acquisition.queued} queued · {state.acquisition.submitted} submitted · {state.acquisition.review} need review</Label>
      </View> : null}
      {playError ? <Notice error message="This recording could not be played. Refresh to check its current library match." /> : null}
    </View>}
    ListEmptyComponent={!state.loaded && !state.error ? <MediaRowsSkeleton label="Loading music" /> : state.loaded && !state.error && !state.loading && state.next === undefined ? <Label tone="secondary">{empty}</Label> : undefined}
    ListFooterComponent={state.error ? <Notice error message={state.error} actionLabel="Retry" action={() => void browser.load(state.failedMore)} /> :
      state.loading && state.loaded && !state.refreshing ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading music" /> :
      state.next !== undefined ? <ActionButton secondary label={state.playableOnly ? 'Find more playable songs' : 'Load more'} onPress={() => void browser.load(true)} /> : undefined} /></>;
}
const styles = StyleSheet.create({
  root: { flex: 1 }, heading: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 10 },
  title: { fontSize: 27, lineHeight: 34 }, copy: { flex: 1, minWidth: 0, gap: 2 }, name: { fontWeight: '600' },
  tabs: { flexDirection: 'row', marginHorizontal: 20 }, tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderBottomWidth: 2 },
  moods: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginHorizontal: 20, marginTop: 12 },
  moodOption: { minHeight: 48, minWidth: 48, justifyContent: 'center', paddingHorizontal: 15, paddingVertical: 8, borderRadius: 14, borderWidth: 1 },
  body: { padding: 20, gap: 8 }, header: { gap: 12 }, feature: { padding: 17, gap: 9, borderRadius: 16 },
  featureTitle: { fontSize: 26, lineHeight: 33 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  stackedRow: { flexDirection: 'column', alignItems: 'stretch' },
  songIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stackedLink: { maxWidth: '100%' },
  note: { fontSize: 13, lineHeight: 19 },
  likedHero: { minHeight: 106, borderRadius: 12, padding: 20, flexDirection:'row', alignItems:'center', gap:16 },
  likeFilters: { flexDirection:'row', flexWrap:'wrap', gap:8 }, likeFilter: {flexGrow:1, minHeight:48, minWidth:48, flexDirection:'row', alignItems:'center', justifyContent:'center', gap:7, paddingHorizontal:9, borderRadius:8, borderWidth:1},
  filterText:{fontSize:13,fontWeight:'600'}, weekHero:{overflow:'hidden',borderRadius:14}, weekOverlay:{minHeight:170,justifyContent:'flex-end',alignItems:'flex-start',gap:7,padding:16,backgroundColor:'#0007'}, white:{color:'#fff'},
  playPill:{flexDirection:'row',alignItems:'center',gap:3,paddingVertical:6,paddingHorizontal:9,borderRadius:6}, playText:{fontSize:12,fontWeight:'700'},
  spotifyLink: { justifyContent:'center', alignItems:'center', minHeight:48, minWidth:48, maxWidth:90, paddingHorizontal:7, borderWidth:1, borderRadius:7 }, linkText:{fontSize:12,fontWeight:'600',textAlign:'center'},
});
