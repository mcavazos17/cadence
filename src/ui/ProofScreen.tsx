import { MidnightBackdrop } from './MidnightBackdrop';
import { BookCoverRoute, type CoverOrigin } from './BookCoverRoute';
import { CadenceBackdrop } from './CadenceBackdrop';
import { glassMaterial } from './glass';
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
  ActivityIndicator, BackHandler, FlatList, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StatusBar, StyleSheet, TextInput, useWindowDimensions, View,
} from 'react-native';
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

type SettingsCategory = 'Appearance' | 'Server connection';
export type ToolPage = 'downloads' | 'saved' | 'liked' | 'weekly' | 'imports' | 'rediscovery';
type ActionResult = void | Promise<void>;

export interface ProofScreenProps {
  libraryScope?: string;
  onPlayImported?: (trackId: string, assetId: string) => Promise<void>;
  onViewImported?: (trackId: string) => Promise<void>;
  onMusicCredit?: (item: QueueItem, credit: 'artist' | 'album') => Promise<void>;
  onDiscoverPodcasts?: () => void;
  connection: {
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
  openingBook?: string;
  browser?: LibraryBrowserNavigation;
  spoken?: SpokenBrowserActions;
  downloads?: { available: boolean; open: () => void; enqueue: (id: string) => Promise<void> };
  listening?: ListeningPresentation;
  savedMusic?: { open: () => void; save: (id: string) => void };
  onDiscovery?: () => void;
  onRediscovery?: () => void;
  renderTool?: (page: ToolPage, back: () => void, open: (page: ToolPage) => void, trackId?: string) => React.ReactNode;
  themePreference: ThemePreference;
  onThemePreferenceChange: (value: ThemePreference) => ActionResult;
  onConnect: (url: string) => ActionResult;
  onEnroll: (code: string, deviceName: string) => ActionResult;
  onRefresh: () => ActionResult;
  onLoadMore: () => ActionResult;
  onPlayTrack: (id: string) => ActionResult;
  onDisconnect: () => ActionResult;
}

// Keep tab scroll and navigation state while avoiding offscreen reconciliation on player updates.
const LibraryPanel = memo(function LibraryPanel({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  const [visited, setVisited] = useState(visible);
  useEffect(() => { if (visible && !visited) setVisited(true); }, [visible, visited]);
  if (!visible && !visited) return null;
  return <View style={[styles.page, !visible && styles.hidden]}>{children}</View>;
}, (previous, next) => !previous.visible && !next.visible);

/** Presentation-only app shell. The root owns sessions/catalog and one native
 * playback lifetime; changing theme, route or window size cannot create a player. */
export function ProofScreen(props: ProofScreenProps) {

  const { colors, appearance, solidSurfaces } = useCadenceTheme();
  const glass = glassMaterial(colors, appearance, solidSurfaces);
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
  const [searchSection, setSearchSection] = useState<'library' | 'discover' | 'requests'>('discover');
  const searchLibraryOrigin = useRef<LibraryKind | undefined>(undefined);
  const [signals, setSignals] = useState({ books: 0, podcasts: 0, requests: 0 });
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
  const [openEntry, setOpenEntry] = useState<{ entry: SpokenEntry; scope?: string }>();
  const [libraryKind, setLibraryKind] = useState<LibraryKind>('music');
  const [spokenDetails, setSpokenDetails] = useState<Record<'books' | 'podcasts', SpokenDestination>>({ books: 'shelf', podcasts: 'shelf' });
  const onSpokenDetail = useCallback((kind: 'books' | 'podcasts', destination: SpokenDestination) => {
    setSpokenDetails(previous => previous[kind] === destination ? previous : { ...previous, [kind]: destination });
  }, []);
  const libraryDetail = libraryKind === 'music' ? !!props.browser?.canGoBack : spokenDetails[libraryKind] !== 'shelf';
  const libraryBookOpen = section === 'library' && !mixed && libraryKind === 'books' && spokenDetails.books === 'book';
  const [visited, setVisited] = useState({ library: false, books: false, podcasts: false });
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
    selectQueueItem: (index, expectedId) => run(() => props.playback.commands.selectQueueItem?.(index, expectedId)),
  }), [props.playback.commands, run]);
  const playTrack = useCallback((id: string) => { void run(() => props.onPlayTrack(id)); }, [props.onPlayTrack, run]);
  const openCredit = props.onMusicCredit ? (item: QueueItem, credit: 'artist' | 'album') => void run(async () => {
    await props.onMusicCredit!(item, credit);
    setMixed(false); setLibraryKind('music'); setVisited(value => ({ ...value, library: true }));
    setTools([]); setPlayerOpen(false); setSection('library');
  }) : undefined;
  const refresh = useCallback(() => { void run(props.onRefresh); }, [props.onRefresh, run]);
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
    if (next === 'more' && !inMore) previousSection.current = section;
    if (next === 'search' && section !== 'search') {
      searchLibraryOrigin.current = section === 'library' ? libraryKind : undefined;
      setSearchSection(section === 'library' ? 'library' : 'discover');
      setLibraryKind('music');
    }
    if (next === 'library' && section !== 'more') setMixed(true);
    setSection(next);
  };
  const playRecent = (item: RecentListen) => {
    const sameItem = current?.mediaKind === item.mediaKind && (current.id === item.id ||
      (item.mediaKind === 'audiobook' && current.artworkRef?.kind === 'books' && current.artworkRef.id === item.id));
    if (sameItem && props.playback.snapshot.status === 'playing') setPlayerOpen(true);
    else void run(() => props.catalog.onPlayRecent?.(item));
  };
  const openAlbum = (album: Album) => {
    if (!props.browser) return;
    setMixed(false); setSection('library'); setLibraryKind('music');
    setVisited(previous => ({ ...previous, library: true }));
    void run(() => props.browser!.onBrowse({ kind: 'albumTracks', id: album.id }, album.title));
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
      if (!mixed && libraryKind === 'music' && props.browser?.canGoBack) void run(props.browser.onBack);
      else if (!mixed) setMixed(true);
      else setSection('home');
      return true;
    }
    return false;
  };
  const backAction = useRef(back);
  backAction.current = back;
  useEffect(() => {
    if (!focused || activeBookRoute || (!mixed && libraryKind !== 'music' && libraryDetail && section === 'library' && !tool) || (tool && tool.page !== 'downloads')) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => backAction.current());
    return () => listener.remove();
  }, [focused, section, libraryKind, libraryDetail, mixed, tool, activeBookRoute]);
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
  const showLibrary = props.connection.phase === 'connected'
    || (props.connection.phase !== 'approval' && (props.catalog.tracks.length > 0 || !!props.catalog.recentListens?.length || !!current));
  const animateBackdrop = focused && !playerOpen && !activeBookRoute;

  if (props.connection.phase === 'restoring') return <View style={screenStyle}>
    <CadenceBackdrop animate={focused} />
    <StatusBar barStyle={appearance === 'dark' ? 'light-content' : 'dark-content'} />
    <View style={[styles.brandBar, { borderBottomColor: colors.border }]}><View style={styles.brand}>
      <CadenceMark size={24} color="#F68A2F" /><Label style={styles.brandName}>Cadence</Label>
    </View></View>
    <View style={styles.page}><MusicStartupSkeleton /></View>
    {props.downloads && <View style={styles.restoreDownloads}><ActionButton label="Open Downloads" secondary onPress={props.downloads.open} /></View>}
  </View>;

  if (!showLibrary) return <View style={screenStyle}>
    <CadenceBackdrop animate={focused} />
    <StatusBar barStyle={appearance === 'dark' ? 'light-content' : 'dark-content'} />
    <ConnectionForm connection={props.connection} onConnect={url => run(() => props.onConnect(url))} onEnroll={(code, name) => run(() => props.onEnroll(code, name))} onCancelApproval={() => run(props.onDisconnect)} onDiscoverPodcasts={props.onDiscoverPodcasts} onDownloads={props.downloads?.open} actionError={actionError}>
      <ThemePicker preference={props.themePreference} onChange={value => void run(() => props.onThemePreferenceChange(value))} />
    </ConnectionForm>
  </View>;

  return <View style={screenStyle}>
    {!tool && (libraryBookOpen || (section === 'home' && props.catalog.recentListens?.length))
      ? <MidnightBackdrop animate={animateBackdrop} /> : <CadenceBackdrop animate={animateBackdrop} />}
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
    <View style={styles.page} collapsable={false} aria-hidden={!!activeBookRoute} accessibilityElementsHidden={!!activeBookRoute} importantForAccessibility={activeBookRoute ? 'no-hide-descendants' : 'auto'} pointerEvents={activeBookRoute ? 'none' : 'auto'}>
    <View style={styles.appBody}>
      <View style={styles.singlePane}>
        {!tool && <View style={[styles.brandBar, { borderBottomColor: colors.border }]}>
          <View style={styles.brand}>{((inMore && category) || (section === 'library' && !mixed && libraryKind === 'music' && libraryDetail)) && !tool
            ? <IconButton name="back" label={inMore ? 'Back to More' : artistDetail ? 'Back in your library' : 'Back to music or library'} onPress={back} />
            : <CadenceMark size={24} color="#F68A2F" />}
            <Label numberOfLines={1} style={styles.brandName}>{inMore ? category ?? 'More' : artistDetail ? 'Artist' : 'Cadence'}</Label></View>
          {!inMore && <IconButton name="search" label={section === 'library' ? mixed ? 'Search my library' : `Search ${destinations.find(item => item.kind === libraryKind)?.label}` : 'Search Music'} onPress={() => search()} />}
        </View>}
        {actionError ? <View style={styles.banner}><Notice error message={actionError} /></View> : null}
        {props.connection.phase === 'connected' && props.connection.message ? <View style={styles.banner}><Notice message={props.connection.message} /></View> : null}
        {props.listening?.message ? <View style={styles.banner}><Notice message={props.listening.message} /></View> : null}
        {playbackMessage ? <View style={styles.banner}><Notice error message={playbackMessage}
          action={playbackRecoveryLabel ? refresh : undefined} actionLabel={playbackRecoveryLabel} /></View> : null}
        {props.connection.phase !== 'connected' && !(inMore && category === 'Server connection') ? <View style={styles.banner}><Notice message={props.connection.message || 'Can’t reach your server. Your library stays here while you reconnect.'} action={refresh} actionLabel="Try again" /></View> : null}
        <View style={[styles.page, !!tool && styles.hidden]}><MotionScene variant="media" direction={direction} style={styles.page} destination={tab}>
        <LibraryPanel visible={section === 'home' && !tool}><HomePane onOpenBook={props.spoken ? source => setBookRoute({source,scope:props.libraryScope}) : undefined} onSaveTrack={props.savedMusic && (id => openTool('saved', id))} recentListens={props.catalog.recentListens} onShowRecent={() => changeTab('library')} onPlayRecent={props.catalog.onPlayRecent ? playRecent : undefined} tracks={props.catalog.homeSongs ?? props.catalog.tracks} albums={props.catalog.albums ?? props.browser?.snapshot.items.filter((item): item is Album => item.kind === 'album' && item.available)} loading={props.catalog.homeLoading ?? props.catalog.loading} recentLoading={props.catalog.recentLoading} albumsLoading={props.catalog.albumsLoading} snapshot={props.playback.snapshot} onLibrary={openLibrary} onPlayTrack={props.catalog.onPlayHomeSong ? id => void run(() => props.catalog.onPlayHomeSong!(id)) : playTrack} onOpenAlbum={props.browser ? openAlbum : undefined} onOpenPlayer={() => setPlayerOpen(true)} onToggle={() => void (props.playback.snapshot.status === 'playing' ? commands.pause() : commands.play())} onDownloads={props.downloads && (() => openTool('downloads'))} onSaved={props.savedMusic && (() => openTool('saved'))} onDiscovery={props.onDiscovery && (() => openTool('weekly'))} onRediscovery={props.onRediscovery && (() => openTool('rediscovery'))} onLikedSongs={props.onDiscovery && (() => openTool('liked'))} /></LibraryPanel>
        <View style={[styles.page, section !== 'library' && section !== 'search' && styles.hidden]}>
          {section === 'library' && (mixed || !libraryDetail) && <>
            <Title style={styles.pageTitle}>Library</Title>
            <View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
              {(['all', 'music', 'podcasts', 'books'] as const).map(kind => {
                const label = { all: 'All', music: 'Music', podcasts: 'Podcasts', books: 'Books' }[kind];
                const selected = mixed ? kind === 'all' : libraryKind === kind;
                return <MotionPressable key={kind} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }}
                  onPress={() => { if (kind === 'all') setMixed(true); else openLibrary(kind); }}
                  style={[styles.chip, selected ? glass.selectedPill : glass.pill]}>
                  <Label style={{ fontWeight: '600', color: selected ? glass.selectedText : colors.text }}>{label}</Label>
                </MotionPressable>;
              })}
            </ScrollView></View>
          </>}
          {section === 'library' && mixed && !tool && <MixedLibrary key={(props.libraryScope ?? '') + (props.spoken?.deletedBook?.revision ?? 0)} recents={props.catalog.recentListens ?? []}
            onRecent={playRecent} bookDeletion={props.spoken?.bookDeletion} musicDeletion={props.browser?.musicDeletion}
            request={props.spoken?.request} capabilities={props.spoken?.capabilities ?? []} online={props.connection.phase === 'connected'}
            onAlbum={openAlbum} onLiked={props.onDiscovery ? () => openTool('liked') : undefined}
            onSpoken={entry => { openLibrary(entry.kind === 'book' ? 'books' : 'podcasts'); setOpenEntry({ entry, scope: props.libraryScope }); }} />}
          <LibraryPanel visible={(section === 'library' && !mixed || section === 'search') && libraryKind === 'music' && !tool}>{props.browser
            ? <LibraryBrowser {...props.browser} artistBackInHeader={artistDetail} onPlayArtist={props.browser.onPlayArtist ? (id, shuffle) => run(() => props.browser!.onPlayArtist!(id, shuffle)) : undefined} initialSearchSection={searchSection} onOpenRequests={() => search(true)} searchMode={section === 'search'} currentId={current?.id} playing={props.playback.snapshot.status === 'playing'} onPlay={playTrack} onRefresh={refresh} onLoadMore={more} onDownload={props.downloads?.available ? props.downloads.enqueue : undefined} onOpenDownloads={props.downloads && (() => openTool('downloads'))} onOpenSaved={props.savedMusic && (() => openTool('saved'))} onSave={props.savedMusic && (id => openTool('saved', id))} />
            : <LibraryPane catalog={props.catalog} currentId={current?.id} playing={props.playback.snapshot.status === 'playing'} onPlay={playTrack} onRefresh={refresh} onLoadMore={more} />}</LibraryPanel>
          {(['books', 'podcasts'] as const).map(kind => visited[kind] ? <LibraryPanel key={kind + (props.libraryScope ?? '') + (kind === 'books' ? props.spoken?.deletedBook?.revision ?? 0 : '')} visible={section === 'library' && !mixed && libraryKind === kind && !tool}>{props.spoken ? <SpokenBrowser kind={kind} openEntry={openEntry && openEntry.scope === props.libraryScope && (openEntry.entry.kind !== 'book' || openEntry.entry.id !== props.spoken.deletedBook?.id) && kind === (openEntry.entry.kind === 'book' ? 'books' : 'podcasts') ? openEntry : undefined} onExitRequests={exitBookRequests} onDetailChange={onSpokenDetail} active={focused && !tool && section === 'library' && !mixed && libraryKind === kind} searchSignal={signals[kind]} requestsSignal={kind === 'books' ? signals.requests : undefined} actions={{ ...props.spoken, openDownloads: props.downloads && (() => openTool('downloads')), checkServer: refresh }} /> : <View style={styles.banner}><Notice message={`${kind === 'books' ? 'Audiobooks' : 'Podcasts'} need an updated Cadence Server. Your existing music library remains available.`} action={refresh} actionLabel="Check server again" />{props.downloads ? <ActionButton label="Open Downloads" icon="download" secondary onPress={props.downloads.open} /> : null}</View>}</LibraryPanel> : null)}
        </View>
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
        {tool && props.renderTool ? <MotionScene destination={tool.page} variant="push" animateOnMount style={styles.page}>{props.renderTool(tool.page, closeTool, openTool, tool.trackId)}</MotionScene> : null}
      </View>
    </View>
    {props.openingBook ? <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`Opening audiobook. ${props.openingBook}`}
      style={[styles.openingBook, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <ActivityIndicator color={colors.accent} /><View style={{ flex: 1 }}><Label numberOfLines={1}>{props.openingBook}</Label>
        <Label tone="secondary">Opening audiobook…</Label></View>
    </View> : <LiveMiniPlayer expanded={expanded} commands={commands} onExpand={() => setPlayerOpen(true)} />}
    <CadenceTabBar value={tab} onChange={changeTab} />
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
    <PlayerModal bookDeletion={props.spoken?.bookDeletion} musicDeletion={props.browser?.musicDeletion} onSave={props.savedMusic && (id => { setPlayerOpen(false); openTool('saved', id); })} onDownload={props.downloads?.available ? id => void run(() => props.downloads!.enqueue(id)) : undefined} onCredit={openCredit} visible={playerOpen} onClose={() => setPlayerOpen(false)} snapshot={props.playback.snapshot} commands={commands} book={props.listening?.book} chapter={props.listening?.chapter} bookmarks={props.listening?.bookmarks} savedPlaces={props.listening?.savedPlaces} onMarkComplete={props.listening?.markComplete ? () => run(props.listening!.markComplete!) : undefined} />
  </View>;
}

function ConnectionForm({ children, connection, onConnect, onEnroll, onCancelApproval, onDownloads, onDiscoverPodcasts, actionError }: React.PropsWithChildren<{
  connection: ProofScreenProps['connection']; onConnect: (url: string) => ActionResult;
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
        <Title style={styles.connectionTitle}>{approval ? 'Make yourself at home.' : 'Your library.\nWherever you are.'}</Title>
        <Label tone="secondary" style={styles.connectionIntro}>{approval
          ? 'On your PC, run the Cadence pairing command in PowerShell. Enter the five-minute code here.'
          : 'Bring your music, audiobooks and podcasts together. Start with your Cadence Server.'}</Label>
      </View>
      {approval ? <>
        <Label style={styles.fieldLabel}>Device name</Label>
        <TextInput value={deviceName} onChangeText={setDeviceName} maxLength={80} editable={!busy} autoCapitalize="words" returnKeyType="next" accessibilityLabel="Device name" placeholder="My phone" placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]} />
        <Label style={styles.fieldLabel}>Device approval code</Label>
        <TextInput value={code} onChangeText={setCode} maxLength={128} editable={!busy} autoCapitalize="none" autoCorrect={false} secureTextEntry autoComplete="off" returnKeyType="go" onSubmitEditing={() => void submit()} accessibilityLabel="Device approval code" placeholder="Code from your server" placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]} />
      </> : <>
        <Label style={styles.fieldLabel}>Your server URL</Label>
        <TextInput value={url} onChangeText={setUrl} editable={!busy} autoCapitalize="none" autoCorrect={false} autoComplete="off" keyboardType="url" returnKeyType="go" onSubmitEditing={() => void submit()} accessibilityLabel="Your server HTTPS address" placeholder="https://your-server-address" placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]} />
      </>}
      {validation || actionError || connection.message ? <View style={styles.formNotice}><Notice error={!!validation || !!actionError || connection.phase === 'error'} message={validation || actionError || connection.message || ''} /></View> : null}
      <ActionButton label={approval ? 'Approve this device' : 'Connect to server'} onPress={() => void submit()} busy={busy} style={styles.submit} />
      {!approval && onDiscoverPodcasts ? <ActionButton label="Browse podcasts" icon="podcast" secondary onPress={onDiscoverPodcasts} style={styles.changeServer} /> : null}
      {approval ? <ActionButton label="Use a different server" onPress={() => void onCancelApproval()} disabled={busy} secondary style={styles.changeServer} /> : null}
      <Label tone="secondary" style={styles.helpText}>{approval ? 'You can remove this device from your server at any time.' : 'Use the HTTPS address configured for your server. Once connected, Cadence remembers it.'}</Label>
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
  moreContent: { width: '100%', maxWidth: 860, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 32, gap: 28 },
  moreWide: { flexDirection: 'row', alignItems: 'flex-start', columnGap: 36 },
  moreGroup: { padding: 14, borderRadius: 20, flexGrow: 1, flexBasis: 'auto', minWidth: 0, flexShrink: 1 },
  moreHeading: { fontSize: 19, lineHeight: 25, fontWeight: '700', marginBottom: 6 },
  menuCopy: { flex: 1, minWidth: 0 }, moreCopy: { paddingVertical: 9, gap: 2 },
  rowDetail: { fontSize: 14, lineHeight: 20 },
  menuLabel: { fontWeight: '600' },
  page: { flex: 1, minHeight: 0 }, hidden: { display: 'none' }, libraryBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 4 },
  mediaKinds: { flexDirection: 'row', marginHorizontal: 20, gap: 4, marginBottom: 8 }, mediaKind: { flex: 1, minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  root: { flex: 1 }, restoreDownloads: { paddingHorizontal: 18, paddingVertical: 8 },
  appBody: { flex: 1, flexDirection: 'row' }, mainPane: { flexGrow: 0, flexShrink: 0, minWidth: 0 }, singlePane: { flex: 1, flexGrow: 1 },
  pageTitle: { marginHorizontal: 18, marginBottom: 9, fontSize: 35, lineHeight: 43, fontWeight: '800', letterSpacing: -1 },
  filters: { paddingHorizontal: 18, gap: 8, paddingBottom: 4 },
  chip: { borderRadius: 24, paddingHorizontal: 17, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  brandBar: { paddingHorizontal: 14, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  brand: { flexDirection: 'row', gap: 8, alignItems: 'center' }, brandName: { fontSize: 23, lineHeight: 30, fontWeight: '700', letterSpacing: -.7 },
  connectionState: { maxWidth: '48%', minHeight: 48, flexDirection: 'row', gap: 6, alignItems: 'center' }, connectionDot: { width: 6, height: 6, borderRadius: 3 }, connectionLabel: { fontSize: 12, lineHeight: 18, flexShrink: 1 },
  banner: { paddingHorizontal: 20, paddingBottom: 14 },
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
