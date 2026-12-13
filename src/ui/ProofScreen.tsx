import { BlurTargetView } from 'expo-blur';
import { DockFilterHost, SearchFilterRow, type DockFilterRegistration } from './DockSearchFilters';
import { DockClearance } from './DockScroll';
import { DockStage, DockUpper, DockGlass, FloatingPlayer } from './LiquidDock';
import { BookCoverRoute, type CoverOrigin } from './BookCoverRoute';
import { CadenceBackdrop } from './CadenceBackdrop';
import { ThemePicker } from './ThemePicker';
import { SharedMusic } from './SharedMusic';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { MixedLibrary } from './MixedLibrary';
import type { RecentListen } from '../listening/recent';
import type { SpokenEntry } from '../session/spoken';
import { CadenceTabBar, type Destination } from './CadenceTabBar';
import { SheetConfirmation } from './SheetConfirmation';
import { youtubeVideoId, youtubeWatchUrl } from '../music-requests/youtube';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, BackHandler, KeyboardAvoidingView, Platform, Pressable, StatusBar, StyleSheet, TextInput, useWindowDimensions, View,
} from 'react-native';
import { FlatList, ScrollView } from './DockScroll';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';
import { ActionButton, Artwork, durationLabel, IconButton, Label, Notice, Title } from './components';
import { CadenceMark, Icon, type IconName } from './Icons';
import { MotionScene, MotionPressable } from './Motion';
import { LiveMiniPlayer, PlayerModal, type PlayerCommands } from './Player';
import { type ThemePreference, useCadenceTheme } from './theme';
import { palettes } from './palettes';
import { mediaRailWidth } from './layout';
import { LibraryBrowser, type LibraryBrowserNavigation } from './LibraryBrowser';
import { SpokenBrowser, type SpokenBrowserActions, type SpokenDestination } from './SpokenBrowser';
import type { ListeningPresentation } from '../listening/use-spoken-progress';
import type { Album } from '../session/catalog';
import { HomePane, MusicStartupSkeleton, mediaSections as destinations, type LibraryKind } from './HomePane';

import { PlaybackOptions } from './PlaybackOptions';
import type { GatefoldAdapter } from './gatefold-model';

type SettingsCategory = 'Appearance' | 'Server connection';
export type ToolPage = 'downloads' | 'saved' | 'liked' | 'weekly' | 'imports' | 'rediscovery' | 'timedMix';
type ActionResult = void | Promise<void>;

export interface ProofScreenProps {
  gatefold?: GatefoldAdapter;
  canBuildTimedMix?: boolean;
  libraryScope?: string;
  libraryRevision?: number;
  onPlayImported?: (trackId: string, assetId: string) => Promise<void>;
  onViewImported?: (trackId: string) => Promise<void>;
  onMusicCredit?: (item: QueueItem, credit: 'artist' | 'album') => Promise<void>;
  onDiscoverPodcasts?: () => void;
  connection: {
    offlineMix?: boolean;
    reapproval?: boolean;
    phase: 'restoring' | 'disconnected' | 'connecting' | 'approval' | 'connected' | 'error';
    serverLabel?: string;
    serverUrl?: string;
    message?: string;
    deviceName?: string;
    deviceReference?: string;
  };
  catalog: {
    tracks: readonly QueueItem[];
    homeSongs?: readonly QueueItem[];
    homeLoading?: boolean;
    recentLoading?: boolean;
    albumsLoading?: boolean;
    recentListens?: readonly RecentListen[];
    onPlayRecent?: (item: RecentListen) => ActionResult;
    onPlayHomeSong?: (id: string) => ActionResult;
    albums?: readonly Album[];
    loading: boolean;
    refreshing?: boolean;
    loadingMore?: boolean;
    hasMore?: boolean;
    error?: string;
  };
  playback: { snapshot: PlaybackSnapshot; commands: PlayerCommands };
  queueRestore?: { retrying: boolean; network: boolean; onRetry: () => Promise<void> };
  openingBook?: string;
  browser?: LibraryBrowserNavigation;
  spoken?: SpokenBrowserActions;
  downloads?: { available: boolean; open: () => void; enqueue: (id: string) => Promise<void> };
  listening?: ListeningPresentation;
  savedMusic?: { open: () => void; save: (id: string) => void };
  onDiscovery?: () => void;
  onRediscovery?: () => void;
  renderTool?: (page: ToolPage, back: () => void, open: (page: ToolPage) => void, trackId?: string, openPlayer?: () => void) => React.ReactNode;
  themePreference: ThemePreference;
  onThemePreferenceChange: (value: ThemePreference) => ActionResult;
  onConnect: (url: string) => ActionResult;
  onEnroll: (code: string, deviceName: string) => ActionResult;
  onCancelReapproval?: () => ActionResult;
  onRefresh: () => ActionResult;
  onLoadMore: () => ActionResult;
  onPlayTrack: (id: string) => ActionResult;
  onDisconnect: () => ActionResult;
}

// Keep tab scroll and navigation state while avoiding offscreen reconciliation on player updates.
const RetainedContent = memo(function RetainedContent({ children }: { visible: boolean; children: React.ReactNode }) {
  return <>{children}</>;
}, (_, next) => !next.visible);

const LibraryPanel = memo(function LibraryPanel({ visible, warm = false, retainOnHide, children }: {
  visible: boolean; warm?: boolean; retainOnHide?: boolean; children: React.ReactNode;
}) {
  const [visited, setVisited] = useState(visible || warm);
  useEffect(() => { if ((visible || warm) && !visited) setVisited(true); }, [visible, warm, visited]);
  if (!visible && !visited && !warm) return null;
  return <View collapsable={false} style={visible ? StyleSheet.absoluteFill : styles.parked} pointerEvents={visible ? 'auto' : 'none'}
    accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'} aria-hidden={!visible}>
    {retainOnHide ? <RetainedContent visible={visible}>{children}</RetainedContent> : children}
  </View>;
}, (previous, next) => !previous.visible && !next.visible && previous.warm === next.warm);

/** Presentation-only app shell. The root owns sessions/catalog and one native
 * playback lifetime; changing theme, route or window size cannot create a player. */
export function ProofScreen(props: ProofScreenProps) {

  const { colors, appearance, cyberpunk, material: glass } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const screenStyle = [styles.root, {
    backgroundColor: colors.background,
    paddingTop: insets.top, paddingBottom: insets.bottom,
    paddingLeft: insets.left, paddingRight: insets.right,
  }];
  const railWidth = mediaRailWidth(Math.max(0, width - insets.left - insets.right), fontScale);
  const expanded = !!railWidth;
  const focused = usePathname() === '/';
  const [videoLink, setVideoLink] = useState<string>();
  const [manualImport, setManualImport] = useState<{ url: string; scope: string }>();
  const importScope = props.browser?.musicRequests?.scopeKey;
  const pastedVideo = videoLink ? youtubeVideoId(videoLink.trim()) : undefined;
  useEffect(() => { setVideoLink(undefined); setManualImport(undefined); }, [importScope]);
  const closeImport = () => setVideoLink(undefined);
  const reviewLink = () => {
    if (!pastedVideo || !importScope) return;
    closeImport();
    setManualImport({ url: youtubeWatchUrl(pastedVideo), scope: importScope });
  };
  const [tools, setTools] = useState<{ page: ToolPage; trackId?: string }[]>([]);
  const tool = tools[tools.length - 1];
  useEffect(() => {
    setTools(stack => stack.some(entry => entry.page === 'timedMix') ? stack.filter(entry => entry.page !== 'timedMix') : stack);
  }, [props.libraryScope, props.canBuildTimedMix]);
  const [searchSection, setSearchSection] = useState<'library' | 'discover' | 'requests'>('discover');
  const [libraryDraft, setLibraryDraft] = useState({scope:'', text:''});
  const searchReturn = useRef<{kind:'albumTracks'|'artistTracks'; id:string; scope:string} | undefined>(undefined);
  const searchLibraryOrigin = useRef<LibraryKind | undefined>(undefined);
  const [signals, setSignals] = useState({ books: 0, podcasts: 0, requests: 0, addBooks: 0, addPodcasts: 0 });
  const [direction, setDirection] = useState<1 | -1>(1);
  const openTool = (page: ToolPage, trackId?: string) => {
    if (props.renderTool) setTools(previous => [...previous, { page, trackId }]);
    else if (page === 'downloads') props.downloads?.open();
    else if (page === 'saved') trackId ? props.savedMusic?.save(trackId) : props.savedMusic?.open();
    else if (page === 'rediscovery') props.onRediscovery?.();
    else props.onDiscovery?.();
  };
  const closeTool = () => setTools(previous => previous.slice(0, -1));
  const [section, setSection] = useState<'home' | 'search' | 'library' | 'more'>('home');
  const [category, setCategory] = useState<SettingsCategory>();
  const previousSection = useRef<'home' | 'search' | 'library'>('home');
  const inMore = section === 'more';
  const [mixed, setMixed] = useState(true);
  const [allMedia, setAllMedia] = useState(false);
  const [openEntry, setOpenEntry] = useState<{ entry: SpokenEntry; scope?: string }>();
  const [libraryKind, setLibraryKind] = useState<LibraryKind>('music');
  const [spokenShelves, setSpokenShelves] = useState({books:0, podcasts:0});
  const [spokenDetails, setSpokenDetails] = useState<Record<'books' | 'podcasts', SpokenDestination>>({ books: 'shelf', podcasts: 'shelf' });
  const onSpokenDetail = useCallback((kind: 'books' | 'podcasts', destination: SpokenDestination) => {
    setSpokenDetails(previous => previous[kind] === destination ? previous : { ...previous, [kind]: destination });
  }, []);
  const libraryDetail = libraryKind === 'music' ? !!props.browser?.canGoBack : spokenDetails[libraryKind] !== 'shelf';
  const [visited, setVisited] = useState({ library: false, books: false, podcasts: false });
  const [registeredFilters,setRegisteredFilters] = useState<DockFilterRegistration | null>(null);
  const blurTarget = useRef<React.ComponentRef<typeof View>>(null);
  const [upperHeight, setUpperHeight] = useState(72);
  const [navHeight, setNavHeight] = useState(58);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [bookRoute, setBookRoute] = useState<{source:CoverOrigin; scope?:string}>();
  const activeBookRoute = bookRoute?.scope === props.libraryScope ? bookRoute : undefined;
  useEffect(() => {
    const removed = props.spoken?.deletedBook;
    if (!removed) return;
    setBookRoute(previous => previous?.source.item.id === removed.id ? undefined : previous);
    setOpenEntry(previous => previous?.entry.kind === 'book' && previous.entry.id === removed.id ? undefined : previous);
  }, [props.spoken?.deletedBook]);
  const routeRef = useRef(activeBookRoute); routeRef.current = activeBookRoute;
  useEffect(() => { setBookRoute(undefined); }, [props.libraryScope]);

  const [actionError, setActionError] = useState<string>();
  const current = props.playback.snapshot.queue[props.playback.snapshot.index];

  const run = useCallback(async (operation: () => ActionResult) => {
    setActionError(undefined);
    try { await operation(); } catch {
      // The integration layer owns detailed/redacted diagnostics. Never expose
      // an arbitrary thrown URL, header, platform path or credential in UI.
      setActionError('That action didn’t complete. Please try again.');
    }
  }, []);
  const commands = useMemo<PlayerCommands>(() => ({
    play: () => run(() => props.playback.commands.play()), pause: () => run(() => props.playback.commands.pause()),
    seek: seconds => run(() => props.playback.commands.seek(seconds)),
    next: () => run(() => props.playback.commands.next()), previous: () => run(() => props.playback.commands.previous()),
    setRate: value => run(() => props.playback.commands.setRate?.(value)),
    setSkipIntervals: (backward, forward) => run(() => props.playback.commands.setSkipIntervals?.(backward, forward)),
    skipBackward: () => run(() => props.playback.commands.skipBackward?.()), skipForward: () => run(() => props.playback.commands.skipForward?.()),
    setRepeat: value => run(() => props.playback.commands.setRepeat?.(value)), setShuffle: value => run(() => props.playback.commands.setShuffle?.(value)),
    setSleepTimer: value => run(() => props.playback.commands.setSleepTimer?.(value)),
    selectQueueItem: (index, expectedId, play, startSeconds) => run(() => props.playback.commands.selectQueueItem?.(index, expectedId, play, startSeconds)),
  }), [props.playback.commands, run]);
  const playTrack = useCallback((id: string) => { void run(() => props.onPlayTrack(id)); }, [props.onPlayTrack, run]);
  const openCredit = props.onMusicCredit ? (item: QueueItem, credit: 'artist' | 'album') => void run(async () => {
    await props.onMusicCredit!(item, credit);
    setMixed(false); setLibraryKind('music'); setVisited(value => ({ ...value, library: true }));
    setTools([]); setPlayerOpen(false); setSection('library');
  }) : undefined;
  const refresh = useCallback(() => run(props.onRefresh), [props.onRefresh, run]);
  const more = useCallback(() => { void run(props.onLoadMore); }, [props.onLoadMore, run]);
  const openLibrary = (kind: LibraryKind) => {
    setMixed(false); setSection('library'); setLibraryKind(kind);
    setVisited(previous => ({ ...previous, library: previous.library || kind === 'music', ...(kind === 'books' ? { books: true } : kind === 'podcasts' ? { podcasts: true } : {}) }));
    if (kind === 'music' && !visited.library && props.browser) void run(() => props.browser!.onBrowse({ kind: 'albums' }, 'Your music', true));
  };
  const tab = section;
  const tabOrder: readonly Destination[] = ['home', 'search', 'library', 'more'];
  const requestsOrigin = useRef<LibraryKind | undefined>(undefined);
  const changeTab = (next: Destination) => {
    setDirection(tabOrder.indexOf(next) < tabOrder.indexOf(section) ? -1 : 1);
    setTools([]); setCategory(undefined); requestsOrigin.current = undefined;
    searchReturn.current = undefined;
    if (next === 'more' && !inMore) previousSection.current = section;
    if (next === 'search' && section !== 'search') {
      searchLibraryOrigin.current = section === 'library' ? libraryKind : undefined;
      setSearchSection(section === 'library' ? 'library' : 'discover');
      setLibraryKind('music');
    }
    if (next === 'library' && section !== 'more') { setMixed(true); setAllMedia(false); setLibraryKind('music'); }
    setSection(next);
  };
  const playRecent = (item: RecentListen) => {
    const sameItem = current?.mediaKind === item.mediaKind && (current.id === item.id ||
      (item.mediaKind === 'audiobook' && current.artworkRef?.kind === 'books' && current.artworkRef.id === item.id));
    if (sameItem && props.playback.snapshot.status === 'playing') setPlayerOpen(true);
    else void run(() => props.catalog.onPlayRecent?.(item));
  };
  const openAlbum = (album: Album, origin?: 'mixedLibrary') => {
    if (!props.browser) return;
    setMixed(false); setSection('library'); setLibraryKind('music');
    setVisited(previous => ({ ...previous, library: true }));
    void run(() => props.browser!.onBrowse({ kind: 'albumTracks', id: album.id }, album.title, false, origin));
  };
  const exitBookRequests = useCallback((openedBook: boolean) => {
    if (requestsOrigin.current !== 'books') return;
    requestsOrigin.current = undefined;
    if (!openedBook) { setDirection(1); setSection('more'); }
  }, []);
  const search = (requests = false) => {
    if (inMore && requests) requestsOrigin.current = libraryKind;
    setTools([]);
    if ((inMore || section === 'library' && !mixed) && (libraryKind === 'books' || (libraryKind === 'podcasts' && !requests))) {
      openLibrary(libraryKind);
      const key = requests ? 'requests' : libraryKind;
      setSignals(previous => ({ ...previous, [key]: previous[key] + 1 }));
    } else {
      if (section !== 'search') searchLibraryOrigin.current = section === 'library' ? libraryKind : undefined;
      setLibraryKind('music');
      setSearchSection(requests ? 'requests' : searchLibraryOrigin.current ? 'library' : 'discover');
      setSection('search');
    }
  };
  const back = () => {
    if (props.connection.phase === 'approval' && props.connection.reapproval) {
      void props.onCancelReapproval?.();
      return true;
    }
    if (tool) { closeTool(); return true; }
    if (inMore && category) {
      setCategory(undefined);
      return true;
    }
    if (inMore) { setDirection(-1); setSection(previousSection.current); return true; }
    if (requestsOrigin.current !== undefined) {
      setLibraryKind(requestsOrigin.current); requestsOrigin.current = undefined;
      setSection('more'); return true;
    }
    if (section === 'search') {
      const origin = searchLibraryOrigin.current;
      if (origin) setLibraryKind(origin);
      setSection(origin ? 'library' : 'home'); return true;
    }
    if (section === 'library') {
      if (!mixed && libraryKind === 'music' && props.browser?.canGoBack) void run(backFromCatalog);
      else if (!mixed) { setMixed(true); setAllMedia(false); setLibraryKind('music'); }
      else setSection('home');
      return true;
    }
    return false;
  };
  function backFromCatalog() {
    const origin = searchReturn.current, detail = props.browser?.snapshot.scope;
    if (section === 'library' && origin && origin.scope === props.browser?.localSearch?.scope && detail?.kind === origin.kind && detail.id === origin.id) {
      searchReturn.current = undefined; setSearchSection('library'); setSection('search');
      return props.browser?.onBack();
    }
    if (section === 'library' && !mixed && libraryKind === 'music' && props.browser?.backToMixedLibrary) setMixed(true);
    return props.browser?.onBack();
  }
  const backAction = useRef(back);
  backAction.current = back;
  const renewalForm = props.connection.phase === 'approval' && props.connection.reapproval;
  useEffect(() => {
    if (!focused || !renewalForm && (activeBookRoute || (!mixed && libraryKind !== 'music' && libraryDetail && section === 'library' && !tool) || (tool && tool.page !== 'downloads'))) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => backAction.current());
    return () => listener.remove();
  }, [focused, section, libraryKind, libraryDetail, mixed, tool, activeBookRoute, renewalForm]);
  const playbackError = props.playback.snapshot.error;
  // Native failures may arrive after the initiating action has completed. Surface
  // them outside the full player, using fixed copy rather than exception details.
  const playbackMessage = playbackError?.code === 'reauth_required'
    ? 'Playback stopped. Check your connection before listening again.'
    : playbackError?.code === 'access_denied'
      ? 'Playback stopped. This device no longer has permission to play this track.'
      : playbackError ? 'Audio could not be played. Check your connection or choose the track again.' : undefined;
  const playbackRecoveryLabel = playbackError?.code === 'reauth_required' ? 'Check connection'
    : playbackError?.code === 'access_denied' ? 'Refresh library' : undefined;
  const artistDetail = section === 'library' && !mixed && libraryKind === 'music' && props.browser?.snapshot.scope.kind === 'artistTracks';
  const showLibrary = props.connection.phase !== 'approval' && (props.connection.phase === 'connected' || !!props.canBuildTimedMix
    || props.catalog.tracks.length > 0 || !!props.catalog.recentListens?.length || !!current);
  const animateBackdrop = focused && !playerOpen && !activeBookRoute;
  const mixedKey = JSON.stringify([props.libraryScope]);
  const [warmShelf, setWarmShelf] = useState<string>();
  const canWarmShelf = !!props.libraryScope && props.connection.phase === 'connected' && animateBackdrop && section === 'home' && !tool
    && !props.catalog.recentLoading && !(props.catalog.homeLoading ?? props.catalog.loading);
  useEffect(() => {
    if (!canWarmShelf || warmShelf === mixedKey) return;
    let current = true;
    const idle = requestIdleCallback(() => {
      if (current && AppState.currentState === 'active') setWarmShelf(mixedKey);
    });
    return () => { current = false; cancelIdleCallback(idle); };
  }, [canWarmShelf, warmShelf, mixedKey]);

  const localSearch = section === 'search' && searchSection === 'library';
  const musicLibrary = section === 'library' && !mixed && libraryKind === 'music' && !tool;
  const tabVisit = useMemo(() => ({ settled:false }), [tab]);
  const queueSearchWarmup = useRef<(() => void) | undefined>(undefined);
  const [warmSearchScope, setWarmSearchScope] = useState<string>();
  const sceneSettled = useCallback(() => { tabVisit.settled = true; queueSearchWarmup.current?.(); }, [tabVisit]);
  const catalogPage = props.browser?.snapshot;
  const libraryScope = props.libraryScope;
  const warmFromHome = canWarmShelf && warmShelf === mixedKey;
  const canWarmSearch = !!libraryScope && props.connection.phase === 'connected' && (warmFromHome || section === 'library' && mixed)
    && !tool && animateBackdrop && videoLink === undefined && !manualImport && !props.openingBook && !catalogPage?.loading && !catalogPage?.loadingMore
    && (catalogPage?.scope.kind === 'tracks' || catalogPage?.scope.kind === 'albums' || catalogPage?.scope.kind === 'artists');
  useEffect(() => {
    if (!canWarmSearch || warmSearchScope === libraryScope) return;
    let current = true;
    let idle: number | undefined;
    let dwell: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      if (dwell !== undefined) clearTimeout(dwell);
      if (idle !== undefined) cancelIdleCallback(idle);
      dwell = undefined;
      idle = undefined;
    };
    const enqueue = () => {
      dwell = undefined;
      if (!current || AppState.currentState !== 'active') return;
      idle = requestIdleCallback(() => {
        idle = undefined;
        if (current && AppState.currentState === 'active') setWarmSearchScope(libraryScope);
      });
    };
    const schedule = () => {
      cancel();
      if (!tabVisit.settled || AppState.currentState !== 'active') return;
      // Let Home and its newly mounted mixed shelf paint before staging another list.
      if (warmFromHome) dwell = setTimeout(enqueue, 700);
      else enqueue();
    };
    queueSearchWarmup.current = schedule;
    schedule();
    const lifecycle = AppState.addEventListener('change', schedule);
    return () => {
      current = false;
      queueSearchWarmup.current = undefined;
      lifecycle.remove();
      cancel();
    };
  }, [canWarmSearch, warmFromHome, libraryScope, warmSearchScope, tabVisit]);
  function musicBrowser(searchMode: boolean, initial = searchSection, active = true) {
    return props.browser ? <LibraryBrowser {...props.browser}
      musicRequests={props.browser.musicRequests && { ...props.browser.musicRequests, onPlayImported: props.onPlayImported, onYouTubeVideo: id => {
        if (importScope) setManualImport({ url: youtubeWatchUrl(id), scope: importScope });
      } }} onBack={backFromCatalog} artistBackInHeader={artistDetail && !searchMode}
      onPlayArtist={props.browser.onPlayArtist ? (id, shuffle) => run(() => props.browser!.onPlayArtist!(id, shuffle)) : undefined}
      localDraft={libraryDraft.scope === props.browser.localSearch?.scope ? libraryDraft.text : ''}
      onLocalDraft={text => setLibraryDraft({scope:props.browser?.localSearch?.scope ?? '',text})}
      onSearchSelection={item => {
        const local = props.browser?.localSearch;
        if (!local) return;
        if (item.kind === 'track') { void run(() => local.play(item)); return; }
        const detail = {kind: item.kind === 'album' ? 'albumTracks' as const : 'artistTracks' as const, id:item.id};
        searchReturn.current = {...detail,scope:local.scope}; setMixed(false); setSection('library'); setLibraryKind('music');
        setVisited(previous => ({...previous,library:true}));
        void run(() => props.browser!.onBrowse(detail,item.kind === 'artist' ? item.name : item.title));
      }}
      initialSearchSection={initial} onOpenRequests={() => search(true)} searchMode={searchMode} active={active} tabVisible={section === 'search'} currentId={current?.id}
      playing={props.playback.snapshot.status === 'playing'} onPlay={playTrack} onRefresh={refresh} onLoadMore={more}
      onDownload={props.downloads?.available ? props.downloads.enqueue : undefined} onOpenDownloads={props.downloads && (() => openTool('downloads'))}
      onOpenSaved={props.savedMusic && (() => openTool('saved'))} onSave={props.savedMusic && (id => openTool('saved', id))} />
      : <LibraryPane catalog={props.catalog} currentId={current?.id} playing={props.playback.snapshot.status === 'playing'} onPlay={playTrack} onRefresh={refresh} onLoadMore={more} />;
  }

  if (props.connection.phase === 'restoring') return <View style={screenStyle}>
    <CadenceBackdrop animate={focused} />
    <StatusBar barStyle={appearance === 'dark' ? 'light-content' : 'dark-content'} />
    <View style={[styles.brandBar, { borderBottomColor: colors.border }]}><View style={styles.brand}>
      <CadenceMark size={24} color={colors.accent} /><Label style={styles.brandName}>Cadence</Label>
    </View></View>
    <View style={styles.page}><MusicStartupSkeleton /></View>
    {props.downloads && <View style={styles.restoreDownloads}><ActionButton label="Open Downloads" secondary onPress={props.downloads.open} /></View>}
  </View>;

  const queueRestore = props.queueRestore;
  const queueMessage = queueRestore?.retrying ? 'Restoring your saved queue…' : queueRestore?.network
    ? 'The server could not be reached while restoring your saved queue.' : 'Your saved queue could not be restored.';
  const connectionMessage = props.connection.message || 'Can’t reach your server. Your library stays here while you reconnect.';
  if (!showLibrary) return <View style={screenStyle}>
    <CadenceBackdrop animate={focused} />
    <StatusBar barStyle={appearance === 'dark' ? 'light-content' : 'dark-content'} />
    <ConnectionForm connection={props.connection} queueMessage={!props.connection.reapproval && queueRestore ? queueMessage : undefined} onConnect={url => run(() => props.onConnect(url))} onEnroll={(code, name) => run(() => props.onEnroll(code, name))} onCancelApproval={() => props.connection.reapproval ? props.onCancelReapproval?.() : run(props.onDisconnect)} onDiscoverPodcasts={props.onDiscoverPodcasts} onDownloads={props.downloads?.open} actionError={actionError}>
      <ThemePicker preference={props.themePreference} onChange={value => void run(() => props.onThemePreferenceChange(value))} />
    </ConnectionForm>
  </View>;

  const contextFilters = !current && !props.openingBook && !tool && section === 'library' && (mixed || !libraryDetail);
  const selectedShelf = mixed ? allMedia ? 'all' : 'music' : libraryKind;
  const selectShelf = (kind: LibraryKind | 'all') => {
    if (kind === 'music' || kind === 'all') {
      setSection('library'); setLibraryKind('music'); setMixed(true); setAllMedia(kind === 'all');
    } else {
      if (spokenDetails[kind] !== 'shelf') {
        setOpenEntry(undefined);
        setSpokenDetails(previous => ({...previous, [kind]:'shelf'}));
        setSignals(previous => kind === 'books' ? {...previous, books:0, addBooks:0, requests:0} : {...previous, podcasts:0, addPodcasts:0});
        setSpokenShelves(previous => ({...previous, [kind]:previous[kind] + 1}));
      }
      openLibrary(kind);
    }
  };
  const addToShelf = () => {
    if (selectedShelf === 'books' || selectedShelf === 'podcasts') {
      const signal = selectedShelf === 'books' ? 'addBooks' : 'addPodcasts';
      setSignals(previous => ({...previous, [signal]: previous[signal] + 1}));
    } else { search(); setSearchSection('discover'); }
  };
  const shortcuts = activeBookRoute ? [] : contextFilters && mixed ? [
    {label:allMedia ? 'Songs' : 'All media',press:() => setAllMedia(!allMedia)},
    ...(props.onDiscovery ? [{label:'Liked Songs',press:() => openTool('liked')}] : []),
    ...(props.downloads ? [{label:'Downloads',press:() => openTool('downloads')}] : []),
  ] : contextFilters && props.downloads ? [{label:'Downloads',press:() => openTool('downloads')}]
    : section === 'home' && !tool ? destinations.map(item => ({label:item.label,press:() => selectShelf(item.kind)}))
    : section === 'search' && !tool && searchSection !== 'requests' ? [{label:'Requests',press:() => search(true)}]
    : section === 'more' && !category && !tool && props.savedMusic ? [{label:'Favorites & playlists',press:() => openTool('saved')}]
    : [];
  const filters = section === 'search' && !tool && !activeBookRoute ? registeredFilters : null;
  const hasUpper = !!(filters || current || props.openingBook || shortcuts.length);
  const selectDockTab = (next: Destination) => {
    if (playerOpen) {
      setPlayerOpen(false);
      if (next === tab) return;
    }
    if (activeBookRoute) setBookRoute(undefined);
    changeTab(next);
  };
  const homeRoot = !tool && section === 'home';
  const moreRoot = !tool && inMore && !category;
  return <View style={[styles.root, {backgroundColor:colors.background}]}>
    {props.browser?.musicRequests?.scopeKey && props.onPlayImported && props.onViewImported ? <SharedMusic
      key={props.browser.musicRequests.scopeKey} scope={props.browser.musicRequests.scopeKey} refresh={refresh}
      manualVideoUrl={manualImport?.scope === importScope ? manualImport?.url : undefined}
      onCloseManual={() => setManualImport(undefined)}
      onPlayImported={async (trackId, assetId) => {
        await props.onPlayImported!(trackId, assetId);
        setPlayerOpen(true);
      }}
      onViewImported={async trackId => {
        await props.onViewImported!(trackId);
        setVisited(value => ({ ...value, library: true }));
        setTools([]); setPlayerOpen(false); setMixed(false); setLibraryKind('music'); setSection('library');
      }} /> : null}
    <StatusBar barStyle={appearance === 'dark' ? 'light-content' : 'dark-content'} />
    <DockFilterHost.Provider value={setRegisteredFilters}><DockClearance.Provider value={navHeight + (hasUpper ? upperHeight : 0) + insets.bottom + 20}>
    <BlurTargetView ref={blurTarget} style={styles.page} accessibilityElementsHidden={playerOpen}
      importantForAccessibility={playerOpen ? 'no-hide-descendants' : 'auto'} pointerEvents={playerOpen ? 'none' : 'auto'}>
    {/* The blur must sample the page background as well as the scrolling rows. */}
    <CadenceBackdrop animate={animateBackdrop && (cyberpunk || homeRoot)} />
    <View style={[styles.page, {paddingTop:insets.top,paddingLeft:insets.left,paddingRight:insets.right}]} collapsable={false}
      aria-hidden={!!activeBookRoute} accessibilityElementsHidden={!!activeBookRoute} importantForAccessibility={activeBookRoute ? 'no-hide-descendants' : 'auto'}
      pointerEvents={activeBookRoute ? 'none' : 'auto'}>
    <View style={styles.appBody}>
      <View style={styles.singlePane}>
        {moreRoot && <View style={styles.collectionHeading}><Title masthead style={styles.libraryName}>More</Title></View>}
        {!tool && (homeRoot || (inMore && category) || (musicLibrary && libraryDetail)) && <View style={homeRoot ? styles.collectionHeading : styles.brandBar}>
          <View style={styles.brand}>{((inMore && category) || (section === 'library' && !mixed && libraryKind === 'music' && libraryDetail)) && !tool
            ? <IconButton name="back" label={inMore ? 'Back to More' : artistDetail ? 'Back in your library' : 'Back to music or library'} onPress={back} />
            : <CadenceMark size={26} color={colors.accent} />}
            <Label accessibilityRole="header" numberOfLines={1} style={homeRoot ? styles.homeName : styles.brandName}>{inMore ? category ?? 'More' : artistDetail ? 'Artist' : 'Cadence'}</Label></View>
          {!inMore && <IconButton name="search" size={20} style={[styles.libraryAction,{backgroundColor:colors.soft}]} label={section === 'library' ? mixed ? 'Search my library' : `Search ${destinations.find(item => item.kind === libraryKind)?.label}` : 'Search Music'} onPress={() => search()} />}
        </View>}
        {actionError ? <View style={styles.banner}><Notice error message={actionError} /></View> : null}
        {props.connection.phase === 'connected' && props.connection.message ? <View style={styles.banner}><Notice message={props.connection.message} /></View> : null}
        {queueRestore && props.connection.phase === 'connected' && <View style={styles.banner}><Notice error={!queueRestore.retrying} message={queueMessage}
          action={queueRestore.retrying ? undefined : () => void run(queueRestore.onRetry)} actionLabel="Retry saved queue" /></View>}
        {props.listening?.message ? <View style={styles.banner}><Notice message={props.listening.message} /></View> : null}
        {playbackMessage ? <View style={styles.banner}><Notice error message={playbackMessage}
          action={playbackRecoveryLabel ? refresh : undefined} actionLabel={playbackRecoveryLabel} /></View> : null}
        {props.connection.phase !== 'connected' && (props.connection.reapproval || !(inMore && category === 'Server connection')) ? <View style={styles.banner}>
          <Notice message={queueRestore && !props.connection.reapproval ? connectionMessage + ' ' + queueMessage : connectionMessage} action={refresh}
            actionLabel={props.connection.reapproval ? 'Approve this device' : queueRestore ? 'Retry connection and queue' : 'Try again'} /></View> : null}
        <View style={[styles.page, !!tool && styles.hidden]}><MotionScene variant="media" direction={direction} style={styles.page} destination={tab}
          onSettled={tab === 'library' || tab === 'home' ? sceneSettled : undefined}>
        <LibraryPanel retainOnHide visible={section === 'home' && !tool}><HomePane onTimedMix={props.canBuildTimedMix ? () => openTool('timedMix') : undefined} onOpenBook={props.spoken ? source => setBookRoute({source,scope:props.libraryScope}) : undefined} onSaveTrack={props.savedMusic && (id => openTool('saved', id))} recentListens={props.catalog.recentListens} onShowRecent={() => { changeTab('library'); setAllMedia(true); }} onPlayRecent={props.catalog.onPlayRecent ? playRecent : undefined} tracks={props.catalog.homeSongs ?? props.catalog.tracks} albums={props.catalog.albums ?? props.browser?.snapshot.items.filter((item): item is Album => item.kind === 'album' && item.available)} loading={props.catalog.homeLoading ?? props.catalog.loading} recentLoading={props.catalog.recentLoading} albumsLoading={props.catalog.albumsLoading} snapshot={props.playback.snapshot} onLibrary={selectShelf} onPlayTrack={props.catalog.onPlayHomeSong ? id => void run(() => props.catalog.onPlayHomeSong!(id)) : playTrack} onOpenAlbum={props.browser ? openAlbum : undefined} onOpenPlayer={() => setPlayerOpen(true)} onToggle={() => void (props.playback.snapshot.status === 'playing' ? commands.pause() : commands.play())} onDownloads={props.downloads && (() => openTool('downloads'))} onSaved={props.savedMusic && (() => openTool('saved'))} onDiscovery={props.onDiscovery && (() => openTool('weekly'))} onRediscovery={props.onRediscovery && (() => openTool('rediscovery'))} onLikedSongs={props.onDiscovery && (() => openTool('liked'))} /></LibraryPanel>
        <View collapsable={false} style={section === 'library' ? StyleSheet.absoluteFill : styles.parked} pointerEvents={section === 'library' ? 'auto' : 'none'}
          accessibilityElementsHidden={section !== 'library'} importantForAccessibility={section === 'library' ? 'auto' : 'no-hide-descendants'} aria-hidden={section !== 'library'}>
          {(mixed || !libraryDetail) && <View style={styles.libraryHeader}>
            <View style={styles.collectionHeading}>
              <Title masthead style={styles.libraryName}>Library</Title>
              <IconButton name="search" size={20} label={mixed ? 'Search my library' : `Search ${destinations.find(item => item.kind === libraryKind)?.label}`}
                onPress={() => search()} style={[styles.libraryAction, {backgroundColor: colors.soft}]} />
              {(mixed || libraryKind === 'music' || props.spoken) && <IconButton name="plus" size={20}
                label={selectedShelf === 'books' ? 'Add an audiobook' : selectedShelf === 'podcasts' ? 'Add a podcast' : 'Find music to add'}
                onPress={addToShelf} style={[styles.libraryAction, {backgroundColor: colors.soft}]} />}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={styles.libraryTypes}>
              {(['music', 'books', 'podcasts', 'all'] as const).map(kind => {
                const selected = kind === selectedShelf;
                const label = {music:'Music',books:'Audiobooks',podcasts:'Podcasts',all:'All'}[kind];
                return <MotionPressable key={kind} accessibilityRole="tab" accessibilityLabel={label}
                  accessibilityState={{selected}} onPress={() => selectShelf(kind)}
                  style={[styles.libraryType, selected ? glass.selectedPill : glass.pill]}>
                  <Label style={{fontWeight:'600',fontSize:14,lineHeight:19,color:selected ? colors.onAccent : colors.text}}>{label}</Label>
                </MotionPressable>;
              })}
            </ScrollView>
          </View>}
          <View style={styles.page}><LibraryPanel key={mixedKey} warm={warmShelf === mixedKey} visible={section === 'library' && mixed && !tool}>
            <MixedLibrary intelligence={props.browser?.intelligence} revision={props.libraryRevision} active={section === 'library' && mixed && !tool} recents={props.catalog.recentListens ?? []}
            onRecent={playRecent} bookDeletion={props.spoken?.bookDeletion} musicDeletion={props.browser?.musicDeletion}
            request={props.spoken?.request} capabilities={props.spoken?.capabilities ?? []} online={props.connection.phase === 'connected'}
            onAlbum={album => openAlbum(album, 'mixedLibrary')} onLiked={props.onDiscovery ? () => openTool('liked') : undefined}
            onSpoken={entry => { openLibrary(entry.kind === 'book' ? 'books' : 'podcasts'); setOpenEntry({ entry, scope: props.libraryScope }); }} currentId={current?.mediaKind === 'music' ? current.id : undefined}
            playing={props.playback.snapshot.status === 'playing'} showAll={allMedia} setShowAll={setAllMedia}
            onBrowseMusic={() => {
              openLibrary('music');
              if (visited.library && props.browser) void run(() => props.browser!.onBrowse({ kind:'albums' }, 'Your music', true));
            }} /></LibraryPanel>
          <LibraryPanel key={props.libraryScope} visible={musicLibrary}>{musicBrowser(false, searchSection, musicLibrary && focused && !activeBookRoute && !playerOpen)}</LibraryPanel>
          {(['books', 'podcasts'] as const).map(kind => visited[kind] ? <LibraryPanel key={JSON.stringify([kind,props.libraryScope,spokenShelves[kind],kind === 'books' ? props.spoken?.deletedBook?.revision : undefined])} visible={section === 'library' && !mixed && libraryKind === kind && !tool}>{props.spoken ? <SpokenBrowser kind={kind} openEntry={openEntry && openEntry.scope === props.libraryScope && (openEntry.entry.kind !== 'book' || openEntry.entry.id !== props.spoken.deletedBook?.id) && kind === (openEntry.entry.kind === 'book' ? 'books' : 'podcasts') ? openEntry : undefined} onExitRequests={exitBookRequests} onDetailChange={onSpokenDetail} active={focused && !tool && section === 'library' && !mixed && libraryKind === kind} searchSignal={signals[kind]} addSignal={kind === 'books' ? signals.addBooks : signals.addPodcasts} requestsSignal={kind === 'books' ? signals.requests : undefined} actions={{ ...props.spoken, openDownloads: props.downloads && (() => openTool('downloads')), checkServer: refresh }} /> : <View style={styles.banner}><Notice message={`${kind === 'books' ? 'Audiobooks' : 'Podcasts'} need an updated Cadence Server. Your existing music library remains available.`} action={refresh} actionLabel="Check server again" />{props.downloads ? <ActionButton label="Open Downloads" icon="download" secondary onPress={props.downloads.open} /> : null}</View>}</LibraryPanel> : null)}
        </View>
        </View>
        <LibraryPanel key={'search-library:' + (props.libraryScope ?? '')} visible={localSearch && !tool}
          warm={!!libraryScope && warmSearchScope === libraryScope}>
          {musicBrowser(true, 'library', localSearch && focused && !tool && !activeBookRoute && !playerOpen)}
        </LibraryPanel>
        {section === 'search' && !localSearch && <LibraryPanel key={props.libraryScope} visible={!tool}>
          {musicBrowser(true, searchSection, focused && !tool && !activeBookRoute && !playerOpen)}
        </LibraryPanel>}
        {inMore && !category && <ScrollView contentContainerStyle={[styles.moreContent, expanded && styles.moreWide]}>
          <View style={[glass.panel, styles.moreGroup]}>
            <Label accessibilityRole="header" style={styles.moreHeading}>Your library</Label>
            {props.downloads && <MenuRow label="Downloads" icon="download" onPress={() => openTool('downloads')} />}
            <MenuRow label="Requests" detail={libraryKind === 'books' ? 'Audiobooks' : 'Music'} icon="queue" onPress={() => search(true)} />
            {props.browser?.musicRequests?.enabled && <MenuRow label="Import from YouTube" icon="play" onPress={() => setVideoLink('')} />}
          </View>
          <View style={[glass.panel, styles.moreGroup]}>
            <Label accessibilityRole="header" style={styles.moreHeading}>Preferences</Label>
            <MenuRow label="Appearance" detail={props.themePreference === 'system' ? 'Follow device' : palettes[props.themePreference].name} icon="grid" onPress={() => setCategory('Appearance')} />
            <PlaybackOptions snapshot={props.playback.snapshot} commands={commands} trigger={open =>
              <MenuRow label="Playback" detail="Speed, timer and controls" icon="settings" onPress={open} />} />
            <MenuRow label="Server connection" detail={props.connection.serverLabel || (props.connection.phase === 'connected' ? 'Connected' : 'Offline')} icon="server" onPress={() => setCategory('Server connection')} />
          </View>
        </ScrollView>}
        {inMore && category && <SettingsPane category={category} connection={props.connection} preference={props.themePreference} onPreferenceChange={value => void run(() => props.onThemePreferenceChange(value))} onDisconnect={() => void run(props.onDisconnect)} />}
        </MotionScene></View>
        {tool && props.renderTool ? <MotionScene destination={tool.page} variant="push" animateOnMount style={styles.page}>{props.renderTool(tool.page, closeTool, openTool, tool.trackId, current ? () => { closeTool(); setPlayerOpen(true); } : undefined)}</MotionScene> : null}
      </View>
    </View>
    </View>
    {activeBookRoute && props.spoken && <BookCoverRoute source={activeBookRoute.source} animateBackdrop={focused && !playerOpen} onClose={() => setBookRoute(undefined)}
      actions={{...props.spoken,
        play: async selection => {
          await props.spoken!.play(selection);
          if (routeRef.current === activeBookRoute) setPlayerOpen(true);
        },
        playRecent: props.catalog.onPlayRecent ? async item => {
          await props.catalog.onPlayRecent!(item);
          if (routeRef.current === activeBookRoute) setPlayerOpen(true);
        } : props.spoken.playRecent,
        playOfflineChapter: props.spoken.playOfflineChapter && (async (item, selection) => {
          await props.spoken!.playOfflineChapter!(item, selection);
          if (routeRef.current === activeBookRoute) setPlayerOpen(true);
        }),
        openDownloads: props.downloads && (() => {setBookRoute(undefined); openTool('downloads');}),
      }} />}
    </BlurTargetView>
    </DockClearance.Provider></DockFilterHost.Provider>
    <GlassSheet visible={videoLink !== undefined} onRequestClose={closeImport} accessibilityLabel="Dismiss YouTube link entry">
      <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pasteContent}>
            <View style={styles.menuTitle}><Title>Import from YouTube</Title><IconButton name="close" label="Close import" onPress={closeImport} /></View>
            <TextInput accessibilityLabel="YouTube video link" placeholder="Paste a YouTube video link" value={videoLink}
              placeholderTextColor={colors.secondary} autoFocus autoCorrect={false} autoCapitalize="none" keyboardType="url"
              returnKeyType="go" onSubmitEditing={reviewLink} onChangeText={setVideoLink} maxLength={2048}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]} />
            {!!videoLink?.trim() && !pastedVideo && <Label tone="secondary">Use a link to a single YouTube video.</Label>}
            <ActionButton label="Preview video" disabled={!pastedVideo} onPress={reviewLink} />
        </SheetScrollView>
    </GlassSheet>
    <DockStage open={playerOpen} onClose={() => setPlayerOpen(false)}>
    <FloatingPlayer open={playerOpen} onClose={() => setPlayerOpen(false)} target={blurTarget} fromMini={!filters && !props.openingBook} item={current} playing={props.playback.snapshot.status==='playing'} navHeight={navHeight} upperHeight={hasUpper ? upperHeight : 0}>
    <PlayerModal intelligence={props.browser?.intelligence} gatefold={props.gatefold} atPosition={props.listening?.atPosition} bookDeletion={props.spoken?.bookDeletion} musicDeletion={props.browser?.musicDeletion} onSave={props.savedMusic && (id => { setPlayerOpen(false); openTool('saved', id); })} onDownload={props.downloads?.available ? id => void run(() => props.downloads!.enqueue(id)) : undefined} onCredit={openCredit} visible={playerOpen} onClose={() => setPlayerOpen(false)} snapshot={props.playback.snapshot} commands={commands} book={props.listening?.book} chapter={props.listening?.chapter} bookmarks={props.listening?.bookmarks} savedPlaces={props.listening?.savedPlaces} onMarkComplete={props.listening?.markComplete ? () => run(props.listening!.markComplete!) : undefined} />
    </FloatingPlayer>
    <DockGlass target={blurTarget}>
      {hasUpper && <DockUpper open={playerOpen} height={upperHeight} onHeight={setUpperHeight}>
      {filters ? <SearchFilterRow value={filters.value} onChange={filters.onChange} /> : props.openingBook ? <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`Opening audiobook. ${props.openingBook}`}
      style={[styles.openingBook, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <ActivityIndicator color={colors.accent} /><View style={{ flex: 1 }}><Label numberOfLines={1}>{props.openingBook}</Label>
        <Label tone="secondary">Opening audiobook…</Label></View>
    </View> : current ? <LiveMiniPlayer visible={focused && !playerOpen} expanded={expanded} commands={commands} onExpand={() => setPlayerOpen(true)} /> : <View style={styles.dockShortcuts}>{shortcuts.map(action =>
        <MotionPressable key={action.label} accessibilityRole="button" accessibilityLabel={action.label} onPress={action.press} style={styles.dockAction}>
          <Label numberOfLines={1} style={[styles.dockActionLabel,{color:colors.text}]}>{action.label}</Label>
        </MotionPressable>)}</View>}

        <View style={[styles.seam, {backgroundColor:colors.secondary + '80'}]} />
      </DockUpper>}
      <View onLayout={event => setNavHeight(event.nativeEvent.layout.height + 16)}><CadenceTabBar value={tab} onChange={selectDockTab} /></View>
    </DockGlass>
    </DockStage>
  </View>;
}

function ConnectionForm({ children, connection, onConnect, onEnroll, onCancelApproval, onDownloads, onDiscoverPodcasts, actionError, queueMessage }: React.PropsWithChildren<{
  connection: ProofScreenProps['connection']; queueMessage?: string; onConnect: (url: string) => ActionResult;
  onEnroll: (code: string, name: string) => ActionResult; onCancelApproval: () => ActionResult; onDownloads?: () => void; onDiscoverPodcasts?: () => void; actionError?: string;
}>) {
  const { colors } = useCadenceTheme();
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [url, setUrl] = useState(connection.serverUrl || 'https://cadence.michaelcav.com');
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(connection.deviceName || 'My phone');
  const [validation, setValidation] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const approval = connection.phase === 'approval';
  const busy = submitting || connection.phase === 'connecting';

  async function submit() {
    if (busy) return;
    setValidation(undefined);
    if (approval) {
      if (!code.trim() || !deviceName.trim()) { setValidation('Enter the approval code and a name for this device.'); return; }
      setSubmitting(true);
      try { await onEnroll(code.trim(), deviceName.trim()); } finally { setSubmitting(false); }
      return;
    }
    if (connection.reapproval) {
      if (connection.serverUrl) await onConnect(connection.serverUrl);
      return;
    }
    let origin: string;
    try {
      const parsed = new URL(url.trim());
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) throw new Error('invalid');
      origin = parsed.origin;
    } catch { setValidation('Enter your server’s HTTPS address, without a path, username or password.'); return; }
    setSubmitting(true);
    try { await onConnect(origin); } finally { setSubmitting(false); }
  }

  return <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.connectionScroll}>
      <View style={styles.menuTitle}>
        <View style={styles.formBrand}><CadenceMark color={colors.accent} /><Label style={styles.brandName}>Cadence</Label></View>
        <IconButton name="settings" label="Appearance settings" onPress={() => setAppearanceOpen(true)} />
      </View>
      <View style={styles.connectionHero}>
        {approval ? <Icon name="lock" color={colors.accent} size={48} /> : <CadenceMark color={colors.accent} size={62} />}
        <Title style={styles.connectionTitle}>{connection.reapproval ? 'Approve this device' : approval ? 'Make yourself at home.' : 'Your library.\nWherever you are.'}</Title>
        <Label tone="secondary" style={styles.connectionIntro}>{approval
          ? 'On your PC, run the Cadence Server mobile enrollment script in PowerShell. Enter the 32-character device approval code here within five minutes.'
          : connection.reapproval ? 'Reconnect to your server with a fresh device approval code.'
          : 'Bring your music, audiobooks and podcasts together. Start with your Cadence Server.'}</Label>
      </View>
      {connection.reapproval && connection.serverUrl ? <View>
        <Label style={styles.fieldLabel}>Your server</Label>
        <Label selectable tone="secondary">{connection.serverUrl}</Label>
      </View> : null}
      {approval ? <>
        <Label style={styles.fieldLabel}>Device name</Label>
        <TextInput value={deviceName} onChangeText={setDeviceName} maxLength={80} editable={!busy} autoCapitalize="words" returnKeyType="next" accessibilityLabel="Device name" placeholder="My phone" placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]} />
        <Label style={styles.fieldLabel}>Device approval code</Label>
        <TextInput value={code} onChangeText={setCode} maxLength={128} editable={!busy} autoCapitalize="none" autoCorrect={false} secureTextEntry autoComplete="off" returnKeyType="go" onSubmitEditing={() => void submit()} accessibilityLabel="Device approval code" placeholder="Code from your server" placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]} />
      </> : !connection.reapproval ? <>
        <Label style={styles.fieldLabel}>Your server URL</Label>
        <TextInput value={url} onChangeText={setUrl} editable={!busy} autoCapitalize="none" autoCorrect={false} autoComplete="off" keyboardType="url" returnKeyType="go" onSubmitEditing={() => void submit()} accessibilityLabel="Your server HTTPS address" placeholder="https://your-server-address" placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]} />
      </> : null}
      {validation || actionError || connection.message || queueMessage ? <View style={styles.formNotice}><Notice error={!!validation || !!actionError || connection.phase === 'error'} message={validation || actionError || [connection.message, queueMessage].filter(Boolean).join(' ')} /></View> : null}
      <ActionButton label={approval || connection.reapproval ? 'Approve this device' : queueMessage && url.trim() === connection.serverUrl ? 'Retry connection and queue' : 'Connect to server'} onPress={() => void submit()} busy={busy} style={styles.submit} />
      {!approval && onDiscoverPodcasts ? <ActionButton label="Browse podcasts" icon="podcast" secondary onPress={onDiscoverPodcasts} style={styles.changeServer} /> : null}
      {approval ? <ActionButton label={connection.reapproval ? 'Cancel' : 'Use a different server'} onPress={() => void onCancelApproval()} disabled={busy} secondary style={styles.changeServer} /> : null}
      <Label tone="secondary" style={styles.helpText}>{approval || connection.reapproval ? 'You can remove this device from your server at any time.' : 'Use the HTTPS address configured for your server. Once connected, Cadence remembers it.'}</Label>
      <View style={styles.privacy}><Icon name="lock" color={colors.secondary} size={17} /><Label tone="secondary" style={styles.small}>Your library stays on your server.</Label></View>
      {onDownloads ? <ActionButton label="Open Downloads" icon="download" secondary onPress={onDownloads} style={styles.changeServer} /> : null}
      {__DEV__ ? <Label tone="secondary" style={styles.development}>Development build · Music playback testing</Label> : null}
    </ScrollView>
    <GlassSheet visible={appearanceOpen} onRequestClose={() => setAppearanceOpen(false)} accessibilityLabel="Dismiss appearance settings">
      <SheetScrollView contentContainerStyle={styles.pasteContent}>
        <View style={styles.menuTitle}><Title>Appearance</Title><IconButton name="close" label="Close appearance settings" onPress={() => setAppearanceOpen(false)} /></View>
        {children}
      </SheetScrollView>
    </GlassSheet>
  </KeyboardAvoidingView>;
}

const LibraryPane = memo(function LibraryPane({ catalog, currentId, playing, onPlay, onRefresh, onLoadMore }: {
  catalog: ProofScreenProps['catalog']; currentId?: string; playing: boolean;
  onPlay: (id: string) => void; onRefresh: () => void; onLoadMore: () => void;
}) {
  const { colors } = useCadenceTheme();
  const renderItem = useCallback(({ item }: { item: QueueItem }) => <TrackRow item={item} selected={item.id === currentId} playing={playing && item.id === currentId} onPlay={onPlay} />, [currentId, playing, onPlay]);
  return <View style={styles.library}>
    <View style={styles.libraryHeading}><View style={styles.libraryHeadingText}><Title>Your music</Title><Label tone="secondary" style={styles.librarySubtitle}>From your library, ready to play.</Label></View><IconButton name="refresh" label="Refresh library" onPress={onRefresh} disabled={catalog.loading || catalog.refreshing} /></View>
    {catalog.error ? <View style={styles.banner}><Notice error message={catalog.error} action={onRefresh} actionLabel="Try again" /></View> : null}
    <FlatList<QueueItem>
      data={catalog.tracks} renderItem={renderItem} keyExtractor={item => item.id}
      contentContainerStyle={styles.trackList} initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7}
      onRefresh={onRefresh} refreshing={!!catalog.refreshing}
      onEndReachedThreshold={.5} onEndReached={() => { if (catalog.hasMore && !catalog.loadingMore && !catalog.loading && !catalog.error) onLoadMore(); }}
      ListEmptyComponent={catalog.loading ? <LibrarySkeleton /> : <View style={styles.emptyLibrary}><Icon name="library" size={44} color={colors.accent} /><Title style={styles.emptyTitle}>{catalog.error ? 'Your music will be here.' : 'A home for your listening.'}</Title><Label tone="secondary" style={styles.centered}>{catalog.error ? 'Try again when your server is available. Your saved connection stays in place.' : 'No music is available from this server yet. Add a media folder in server administration, then refresh here.'}</Label><ActionButton label="Refresh library" onPress={onRefresh} secondary /></View>}
      ListFooterComponent={catalog.loadingMore ? <View style={styles.loadingMore}><ActivityIndicator color={colors.accent} accessibilityLabel="Loading more tracks" /></View> : undefined}
    />
  </View>;
});

const TrackRow = memo(function TrackRow({ item, selected, playing, onPlay }: { item: QueueItem; selected: boolean; playing: boolean; onPlay: (id: string) => void }) {
  const { colors } = useCadenceTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={`Play ${item.title}${item.artist ? `, ${item.artist}` : ''}${selected ? '. Current track' : ''}`} accessibilityState={{ selected }} onPress={() => onPlay(item.id)}
    style={({ pressed }) => [styles.trackRow, { backgroundColor: pressed || selected ? colors.surface : 'transparent', borderBottomColor: colors.border }]}>
    <Artwork uri={item.artworkUri} title={item.title} size={52} entityId={item.mediaKind === 'music' ? item.id : undefined} />
    <View style={styles.trackRowCopy}><Label tone={selected ? 'accent' : 'primary'} style={styles.trackRowTitle}>{item.title}</Label><Label tone="secondary" style={styles.trackRowArtist}>{item.artist || 'Unknown artist'}</Label></View>
    {playing ? <Icon name="music" color={colors.accent} size={20} /> : <Label tone="secondary" style={styles.trackDuration}>{durationLabel(item.durationSeconds)}</Label>}
  </Pressable>;
});

function LibrarySkeleton() {
  const { colors } = useCadenceTheme();
  return <View accessible accessibilityLabel="Loading your music" accessibilityLiveRegion="polite" style={styles.skeletonList}>
    {Array.from({ length: 5 }, (_, i) => <View key={i} style={styles.skeletonRow}><View style={[styles.skeletonArt, { backgroundColor: colors.raised }]} /><View style={styles.skeletonCopy}><View style={[styles.skeletonTitle, { backgroundColor: colors.raised }]} /><View style={[styles.skeletonArtist, { backgroundColor: colors.surface }]} /></View></View>)}
  </View>;
}

function SettingsPane({ category, connection, preference, onPreferenceChange, onDisconnect }: {
  category: SettingsCategory;
  connection: ProofScreenProps['connection']; preference: ThemePreference;
  onPreferenceChange: (value: ThemePreference) => void; onDisconnect: () => void;
}) {
  const { colors } = useCadenceTheme();
  let origin = '';
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  try { origin = connection.serverUrl ? new URL(connection.serverUrl).origin : ''; } catch { /* Never expose raw malformed/credential-bearing input. */ }
  return <MotionScene variant="push" destination={category} animateOnMount style={styles.page}><ScrollView contentContainerStyle={styles.settings}>
    {category === 'Appearance' && <ThemePicker preference={preference} onChange={onPreferenceChange} />}
    {category === 'Server connection' && <>
    <View style={[styles.settingsRow, { borderBottomColor: colors.border }]}><Icon name="server" color={colors.secondary} /><View style={styles.settingsCopy}><Label style={styles.settingsRowTitle}>{connection.serverLabel || 'Your server'}</Label>{origin ? <Label tone="secondary" style={styles.settingsRowDetail} selectable>{origin}</Label> : null}<Label tone="secondary" style={styles.settingsRowDetail}>{connection.phase === 'connected' ? 'Connected securely' : 'Connection interrupted'}</Label></View></View>
    <View style={[styles.settingsRow, { borderBottomColor: colors.border }]}><Icon name="lock" color={colors.secondary} /><View style={styles.settingsCopy}><Label style={styles.settingsRowTitle}>This device</Label><Label tone="secondary" style={styles.settingsRowDetail}>{connection.deviceName || 'Approved listening device'}</Label>
      {!!connection.deviceReference && <Label selectable tone="secondary" style={styles.settingsRowDetail}>Device ID · {connection.deviceReference}</Label>}</View></View>
    <ActionButton label="Sign out of this server" secondary onPress={() => setConfirmSignOut(true)} style={styles.signOut} />
    <SheetConfirmation visible={confirmSignOut} title="Sign out of this server?" message="Playback will stop. Downloads and this device’s saved connection will be removed."
      confirmLabel="Sign out" destructive onCancel={() => setConfirmSignOut(false)} onConfirm={() => { setConfirmSignOut(false); onDisconnect(); }} />
    </>}
    </ScrollView></MotionScene>;
}

function MenuRow({ label, detail, icon, onPress, selected }: { label: string; detail?: string; icon: IconName; onPress: () => void; selected?: boolean }) {
  const { colors } = useCadenceTheme();
  return <MotionPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={selected === undefined ? undefined : {selected}} onPress={onPress} style={[styles.menuRow, {borderBottomColor: colors.border}, selected && {backgroundColor: colors.soft, borderRadius: 9, paddingHorizontal: 8}]}>
    <Icon name={icon} color={colors.accent} size={20} /><View style={[styles.menuCopy, detail && styles.moreCopy]}><Label style={styles.menuLabel}>{label}</Label>{detail && <Label tone="secondary" style={styles.rowDetail}>{detail}</Label>}</View><Icon name="chevron" size={16} color={colors.secondary} />
  </MotionPressable>;
}

const styles = StyleSheet.create({
  pasteContent: { width: '100%', maxWidth: 580, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 16, paddingBottom: 24, gap: 8 },
  menuTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  menuRow: { minHeight: 54, flexDirection: 'row', gap: 14, alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  moreContent: { width: '100%', maxWidth: 860, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 32, gap: 16 },
  moreWide: { flexDirection: 'row', alignItems: 'flex-start', columnGap: 36 },
  moreGroup: { padding: 16, flexGrow: 1, flexBasis: 'auto', minWidth: 0, flexShrink: 1 },
  moreHeading: { fontSize: 19, lineHeight: 25, fontWeight: '700', marginBottom: 6 },
  menuCopy: { flex: 1, minWidth: 0 }, moreCopy: { paddingVertical: 9, gap: 2 },
  rowDetail: { fontSize: 14, lineHeight: 20 },
  menuLabel: { fontWeight: '600' },
  parked: { ...StyleSheet.absoluteFill, opacity: 0 }, page: { flex: 1, minHeight: 0 }, hidden: { display: 'none' }, libraryBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 4 },
  mediaKinds: { flexDirection: 'row', marginHorizontal: 20, gap: 4, marginBottom: 8 }, mediaKind: { flex: 1, minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  root: { flex: 1 }, restoreDownloads: { paddingHorizontal: 18, paddingVertical: 8 },
  libraryHeader: {flexShrink:0, paddingBottom:8},
  collectionHeading: { flexDirection:'row', alignItems:'center', gap:12, marginTop:20, marginHorizontal:20, minHeight:44 },
  libraryName: { flex:1, fontSize:33, letterSpacing:-.5, lineHeight:40, paddingTop:4, fontWeight:'700' },
  libraryAction: { minWidth:48, minHeight:48, borderRadius:24 },
  libraryTypes: { paddingHorizontal:20, paddingTop:12, gap:7 },
  libraryType: { paddingHorizontal:14, minHeight:44, paddingVertical:7, borderWidth:1, borderRadius:40, justifyContent:'center' },
  appBody: { flex: 1, flexDirection: 'row' }, mainPane: { flexGrow: 0, flexShrink: 0, minWidth: 0 }, singlePane: { flex: 1, flexGrow: 1 },
  brandBar: { paddingHorizontal: 14, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  brand: { flexDirection: 'row', flex:1, gap: 8, alignItems: 'center' }, brandName: { flexShrink:1, fontSize: 23, lineHeight: 30, fontWeight: '700', letterSpacing: -.7 },
  homeName: {flexShrink:1, fontSize:33, letterSpacing:-.5, lineHeight:40, fontWeight:'700'},
  connectionState: { maxWidth: '48%', minHeight: 48, flexDirection: 'row', gap: 6, alignItems: 'center' }, connectionDot: { width: 6, height: 6, borderRadius: 3 }, connectionLabel: { fontSize: 12, lineHeight: 18, flexShrink: 1 },
  banner: { paddingHorizontal: 20, paddingBottom: 14 },
  dockShortcuts: {flexDirection:'row', alignItems:'center', paddingHorizontal:5, paddingTop:2},
  dockAction: {flex:1, alignItems:'center', justifyContent:'center', minHeight:48, borderRadius:25, paddingHorizontal:3},
  dockActionLabel: {fontSize:14, lineHeight:19, fontWeight:'600'},
  seam: {alignSelf:'center', width:20, height:3, borderRadius:2, marginVertical:7},
  openingBook: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, marginHorizontal: 8, marginBottom: 4,
    paddingHorizontal: 14, paddingVertical: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16 },
  connectionScroll: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 36, maxWidth: 520, width: '100%', alignSelf: 'center', flexGrow: 1 }, formBrand: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  connectionHero: { marginTop: 48, marginBottom: 30, gap: 24 }, connectionTitle: { fontSize: 35, lineHeight: 42, letterSpacing: -.8 }, connectionIntro: { fontSize: 16, lineHeight: 25 },
  fieldLabel: { fontSize: 14, lineHeight: 21, fontWeight: '600', marginBottom: 9 }, input: { minHeight: 54, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 14, fontSize: 16, marginBottom: 20 },
  formNotice: { marginBottom: 16 }, submit: { marginTop: 4 }, changeServer: { marginTop: 12 }, helpText: { fontSize: 13, lineHeight: 21, marginTop: 18 }, privacy: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 32 }, small: { fontSize: 13, lineHeight: 20, flexShrink: 1 }, development: { fontSize: 12, lineHeight: 18, marginTop: 38 },
  library: { flex: 1, minHeight: 0 }, libraryHeading: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, flexDirection: 'row', gap: 8, alignItems: 'center' }, libraryHeadingText: { flex: 1 }, librarySubtitle: { fontSize: 13, lineHeight: 20, marginTop: 7 }, trackList: { paddingHorizontal: 12, paddingBottom: 18, flexGrow: 1 },
  trackRow: { minHeight: 80, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }, trackRowCopy: { flex: 1, minWidth: 0 }, trackRowTitle: { fontSize: 15, lineHeight: 22, fontWeight: '600' }, trackRowArtist: { fontSize: 13, lineHeight: 20, marginTop: 2 }, trackDuration: { fontSize: 12, lineHeight: 18, fontVariant: ['tabular-nums'] },
  emptyLibrary: { paddingHorizontal: 16, paddingVertical: 48, alignItems: 'center', gap: 20 }, emptyTitle: { fontSize: 26, lineHeight: 33, textAlign: 'center' }, centered: { textAlign: 'center' }, loadingMore: { paddingVertical: 24 },
  skeletonList: { padding: 10 }, skeletonRow: { flexDirection: 'row', gap: 14, alignItems: 'center', marginBottom: 28 }, skeletonArt: { width: 52, height: 52, borderRadius: 10 }, skeletonCopy: { flex: 1, gap: 10 }, skeletonTitle: { width: '85%', height: 15, borderRadius: 5 }, skeletonArtist: { width: '55%', height: 11, borderRadius: 5 },
  settings: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 32 }, groupTitle: { fontSize: 13, lineHeight: 20, fontWeight: '600', marginTop: 30, marginBottom: 12 }, themeOptions: { flexDirection: 'row', padding: 5, borderRadius: 13, gap: 4 }, themeOption: { flex: 1, minHeight: 48, padding: 8, justifyContent: 'center', alignItems: 'center', borderRadius: 9 }, themeOptionLabel: { fontSize: 14, lineHeight: 21, textAlign: 'center' },
  settingsRow: { flexDirection: 'row', gap: 14, alignItems: 'center', paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth }, settingsCopy: { flex: 1, gap: 4 }, settingsRowTitle: { fontSize: 15, lineHeight: 22, fontWeight: '600' }, settingsRowDetail: { fontSize: 13, lineHeight: 20 }, signOut: { marginTop: 24 }, settingsFootnote: { fontSize: 13, lineHeight: 21, marginTop: 20 },
});
