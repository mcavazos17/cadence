import { ThemePicker } from './ThemePicker';
import { SharedMusic } from './SharedMusic';
import { GlassSheet } from './GlassSheet';
import { CadenceTabBar } from './CadenceTabBar';
import { SheetConfirmation } from './SheetConfirmation';
import { youtubeVideoId, youtubeWatchUrl } from '../music-requests/youtube';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, FlatList, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StatusBar, StyleSheet, TextInput, useWindowDimensions, View,
} from 'react-native';
import { usePathname } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';
import { ActionButton, Artwork, durationLabel, IconButton, Label, Notice, Title } from './components';
import { CadenceMark, Icon, type IconName } from './Icons';
import { MotionScene, MotionPressable } from './Motion';
import { LiveMiniPlayer, PlayerModal, type PlayerCommands } from './Player';
import { type ThemePreference, useCadenceTheme } from './theme';
import { mediaRailWidth } from './layout';
import { LibraryBrowser, type LibraryBrowserNavigation } from './LibraryBrowser';
import { SpokenBrowser, type SpokenBrowserActions } from './SpokenBrowser';
import type { ListeningPresentation } from '../listening/use-spoken-progress';
import type { Album } from '../session/catalog';
import { HomePane, mediaSections as destinations, type LibraryKind } from './HomePane';

import { PlaybackOptions } from './PlaybackOptions';

type SettingsCategory = 'Appearance' | 'Playback' | 'Downloads' | 'Server connection';
export type ToolPage = 'downloads' | 'saved' | 'liked' | 'weekly' | 'imports';
type ActionResult = void | Promise<void>;

export interface ProofScreenProps {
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
  };
  catalog: {
    tracks: readonly QueueItem[];
    homeSongs?: readonly QueueItem[];
    recentSongs?: readonly QueueItem[];
    onPlayRecentSong?: (id: string) => ActionResult;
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
  return <View style={[styles.page, !visible && styles.hidden]}>{children}</View>;
}, (previous, next) => !previous.visible && !next.visible);

/** Presentation-only app shell. The root owns sessions/catalog and one native
 * playback lifetime; changing theme, route or window size cannot create a player. */
export function ProofScreen(props: ProofScreenProps) {

  const { colors, appearance } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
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
  const [searchSection, setSearchSection] = useState<'discover' | 'requests'>('discover');
  const [signals, setSignals] = useState({ books: 0, podcasts: 0, requests: 0 });
  const [direction, setDirection] = useState<1 | -1>(1);
  const openTool = (page: ToolPage, trackId?: string) => {
    if (props.renderTool) setTools(previous => [...previous, { page, trackId }]);
    else if (page === 'downloads') props.downloads?.open();
    else if (page === 'saved') trackId ? props.savedMusic?.save(trackId) : props.savedMusic?.open();
    else props.onDiscovery?.();
  };
  const closeTool = () => setTools(previous => previous.slice(0, -1));
  const [section, setSection] = useState<'home' | 'search' | 'library' | 'more' | 'settings'>('home');
  const [category, setCategory] = useState<SettingsCategory>();
  const previousSection = useRef<'home' | 'search' | 'library'>('home');
  const inMore = section === 'more' || section === 'settings';
  const [musicPage, setMusicPage] = useState<'home'|'library'|'search'>('home');
  const [libraryKind, setLibraryKind] = useState<LibraryKind>('music');
  const [spokenDetails, setSpokenDetails] = useState({ books: false, podcasts: false });
  const onSpokenDetail = useCallback((kind: 'books' | 'podcasts', detail: boolean) => {
    setSpokenDetails(previous => previous[kind] === detail ? previous : { ...previous, [kind]: detail });
  }, []);
  const libraryDetail = libraryKind === 'music' ? !!props.browser?.canGoBack : spokenDetails[libraryKind];
  const [visited, setVisited] = useState({ library: false, books: false, podcasts: false });
  const [playerOpen, setPlayerOpen] = useState(false);

  const [actionError, setActionError] = useState<string>();
  const [conflictExpanded, setConflictExpanded] = useState(false);
  useEffect(() => { if (!props.listening?.conflict) setConflictExpanded(false); }, [!!props.listening?.conflict]);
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
    setLibraryKind('music'); setVisited(value => ({ ...value, library: true }));
    setTools([]); setPlayerOpen(false); setSection('library');
  }) : undefined;
  const refresh = useCallback(() => { void run(props.onRefresh); }, [props.onRefresh, run]);
  const more = useCallback(() => { void run(props.onLoadMore); }, [props.onLoadMore, run]);
  const openLibrary = (kind: LibraryKind) => {
    setSection('library'); setLibraryKind(kind);
    setVisited(previous => ({ ...previous, library: previous.library || kind === 'music', ...(kind === 'books' ? { books: true } : kind === 'podcasts' ? { podcasts: true } : {}) }));
    if (kind === 'music' && !visited.library && props.browser) void run(() => props.browser!.onBrowse({ kind: 'albums' }, 'Your music', true));
  };
  const tab = inMore ? 'more' : libraryKind;
  const tabOrder: readonly (LibraryKind | 'more')[] = ['music', 'podcasts', 'books', 'more'];
  const requestsOrigin = useRef<LibraryKind | undefined>(undefined);
  const changeMedia = (kind: LibraryKind | 'more') => {
    setDirection(tabOrder.indexOf(kind) < tabOrder.indexOf(tab) ? -1 : 1);
    setTools([]); setCategory(undefined); requestsOrigin.current = undefined;
    if (kind === 'more') {
      if (!inMore) {
        previousSection.current = section;
        if (libraryKind === 'music') setMusicPage(section);
      }
      setSection('more');
      return;
    }
    if (libraryKind === 'music' && !inMore) setMusicPage(section);
    if (inMore && kind === libraryKind) { setSection(previousSection.current); return; }
    if (kind === 'music') { setSection(kind === libraryKind ? 'home' : musicPage); setLibraryKind(kind); }
    else openLibrary(kind);
  };
  const exitBookRequests = useCallback((openedBook: boolean) => {
    if (requestsOrigin.current !== 'books') return;
    requestsOrigin.current = undefined;
    if (!openedBook) { setDirection(1); setSection('more'); }
  }, []);
  const search = (requests = false) => {
    if (inMore && requests) requestsOrigin.current = libraryKind;
    setTools([]);
    if (libraryKind === 'books' || (libraryKind === 'podcasts' && !requests)) {
      openLibrary(libraryKind);
      const key = requests ? 'requests' : libraryKind;
      setSignals(previous => ({ ...previous, [key]: previous[key] + 1 }));
    } else {
      setLibraryKind('music'); setSearchSection(requests ? 'requests' : 'discover'); setSection('search');
    }
  };
  const openSettings = () => {
    setCategory(undefined); setTools([]); setSection('settings');
  };
  const back = () => {
    if (tool) { closeTool(); return true; }
    if (section === 'settings') {
      if (category && !expanded) setCategory(undefined);
      else setSection('more');
      return true;
    }
    if (inMore) { setDirection(-1); setSection(previousSection.current); return true; }
    if (requestsOrigin.current !== undefined) {
      setLibraryKind(requestsOrigin.current); requestsOrigin.current = undefined;
      setSection('more'); return true;
    }
    if (section === 'search') {
      setSection(libraryKind === 'music' ? 'home' : 'library'); return true;
    }
    if (section === 'library' && libraryKind === 'music') {
      if (props.browser?.canGoBack) void run(props.browser.onBack);
      else setSection('home');
      return true;
    }
    return false;
  };
  const backAction = useRef(back);
  backAction.current = back;
  useEffect(() => {
    if (!focused || (libraryKind !== 'music' && libraryDetail && section === 'library' && !tool) || (tool && tool.page !== 'downloads')) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => backAction.current());
    return () => listener.remove();
  }, [focused, section, libraryKind, libraryDetail, tool]);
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
  const artistDetail = section === 'library' && libraryKind === 'music' && props.browser?.snapshot.scope.kind === 'artistTracks';
  const showLibrary = props.connection.phase === 'connected'
    || (props.connection.phase !== 'approval' && (props.catalog.tracks.length > 0 || !!current));

  if (props.connection.phase === 'restoring') return <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
    <StatusBar barStyle={appearance === 'dark' ? 'light-content' : 'dark-content'} />
    <View style={styles.restore}><CadenceMark size={50} color={colors.accent} /><Title>Cadence</Title><ActivityIndicator color={colors.accent} accessibilityLabel="Restoring your connection" /><Label tone="secondary">Getting your library ready…</Label>{props.downloads ? <ActionButton label="Open Downloads" secondary onPress={props.downloads.open} /> : null}</View>
  </SafeAreaView>;

  if (!showLibrary) return <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top', 'left', 'right', 'bottom']}>
    <StatusBar barStyle={appearance === 'dark' ? 'light-content' : 'dark-content'} />
    <ConnectionForm connection={props.connection} onConnect={url => run(() => props.onConnect(url))} onEnroll={(code, name) => run(() => props.onEnroll(code, name))} onCancelApproval={() => run(props.onDisconnect)} onDiscoverPodcasts={props.onDiscoverPodcasts} onDownloads={props.downloads?.open} actionError={actionError} />
  </SafeAreaView>;

  return <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top', 'left', 'right', 'bottom']}>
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
        setTools([]); setPlayerOpen(false); setLibraryKind('music'); setSection('library');
      }} /> : null}
    <StatusBar barStyle={appearance === 'dark' ? 'light-content' : 'dark-content'} />
    <View style={styles.appBody}>
      <View style={styles.singlePane}>
        {!tool && <View style={[styles.brandBar, { borderBottomColor: colors.border }]}>
          <View style={styles.brand}>{(section === 'settings' || (!inMore && libraryKind === 'music' && section !== 'home')) && !tool
            ? <IconButton name="back" label={section === 'settings' ? 'Back' : artistDetail ? 'Back in your library' : 'Back to music or library'} onPress={back} />
            : <CadenceMark size={26} />}
            <Label numberOfLines={1} style={styles.brandName}>{inMore ? 'More' : artistDetail ? 'Artist' : destinations.find(item => item.kind === libraryKind)?.label}</Label></View>
          {!inMore && <IconButton name="search" label={`Search ${destinations.find(item => item.kind === libraryKind)?.label}`} onPress={() => search()} />}
        </View>}
        {actionError ? <View style={styles.banner}><Notice error message={actionError} /></View> : null}
        {props.connection.phase === 'connected' && props.connection.message ? <View style={styles.banner}><Notice message={props.connection.message} /></View> : null}
        {props.listening?.message && !props.listening.conflict ? <View style={styles.banner}><Notice message={props.listening.message} /></View> : null}
        {props.listening?.conflict ? <View style={styles.banner}><Notice message="A saved listening state needs your review." action={() => setConflictExpanded(value => !value)} actionLabel={conflictExpanded ? 'Close listening review' : 'Review listening position'} />{conflictExpanded ? <View style={styles.conflictDetails}><Label tone="secondary">Choose which saved state to keep. Playback controls remain available.</Label><Label>This device: {props.listening.conflict.local}</Label><Label>Server: {props.listening.conflict.remote}</Label><ActionButton label="Use server position" onPress={() => void run(props.listening!.conflict!.useRemote)} /><ActionButton secondary label="Keep this device’s position" onPress={() => void run(props.listening!.conflict!.keepLocal)} /></View> : null}</View> : null}
        {playbackMessage ? <View style={styles.banner}><Notice error message={playbackMessage}
          action={playbackRecoveryLabel ? refresh : undefined} actionLabel={playbackRecoveryLabel} /></View> : null}
        {props.connection.phase !== 'connected' && section !== 'settings' ? <View style={styles.banner}><Notice message={props.connection.message || 'Can’t reach your server. Your library stays here while you reconnect.'} action={refresh} actionLabel="Try again" /></View> : null}
        <View style={[styles.page, !!tool && styles.hidden]}><MotionScene variant="media" direction={direction} style={styles.page} destination={tab}>
        <LibraryPanel visible={section === 'home' && !tool}><HomePane recentSongs={props.catalog.recentSongs} onPlayRecentSong={props.catalog.onPlayRecentSong ? id => void run(() => props.catalog.onPlayRecentSong!(id)) : undefined} tracks={props.catalog.homeSongs ?? props.catalog.tracks} albums={props.catalog.albums ?? props.browser?.snapshot.items.filter((item): item is Album => item.kind === 'album' && item.available)} loading={props.catalog.loading} snapshot={props.playback.snapshot} onLibrary={openLibrary} onPlayTrack={props.catalog.onPlayHomeSong ? id => void run(() => props.catalog.onPlayHomeSong!(id)) : playTrack} onOpenAlbum={props.browser ? album => { setSection('library'); setLibraryKind('music'); setVisited(value => ({ ...value, library: true })); void run(() => props.browser!.onBrowse({ kind: 'albumTracks', id: album.id }, album.title)); } : undefined} onOpenPlayer={() => setPlayerOpen(true)} onToggle={() => void (props.playback.snapshot.status === 'playing' ? commands.pause() : commands.play())} onDownloads={props.downloads && (() => openTool('downloads'))} onSaved={props.savedMusic && (() => openTool('saved'))} onDiscovery={props.onDiscovery && (() => openTool('weekly'))} onLikedSongs={props.onDiscovery && (() => openTool('liked'))} /></LibraryPanel>
        <View style={[styles.page, section !== 'library' && section !== 'search' && styles.hidden]}>
          <LibraryPanel visible={(section === 'library' || section === 'search') && libraryKind === 'music' && !tool}>{props.browser
            ? <LibraryBrowser {...props.browser} artistBackInHeader={artistDetail} onPlayArtist={props.browser.onPlayArtist ? (id, shuffle) => run(() => props.browser!.onPlayArtist!(id, shuffle)) : undefined} initialSearchSection={searchSection} onOpenRequests={() => search(true)} searchMode={section === 'search'} currentId={current?.id} playing={props.playback.snapshot.status === 'playing'} onPlay={playTrack} onRefresh={refresh} onLoadMore={more} onDownload={props.downloads?.available ? props.downloads.enqueue : undefined} onOpenDownloads={props.downloads && (() => openTool('downloads'))} onOpenSaved={props.savedMusic && (() => openTool('saved'))} onSave={props.savedMusic && (id => openTool('saved', id))} />
            : <LibraryPane catalog={props.catalog} currentId={current?.id} playing={props.playback.snapshot.status === 'playing'} onPlay={playTrack} onRefresh={refresh} onLoadMore={more} />}</LibraryPanel>
          {(['books', 'podcasts'] as const).map(kind => visited[kind] ? <View key={kind} style={[styles.page, libraryKind !== kind && styles.hidden]}>{props.spoken ? <SpokenBrowser kind={kind} onExitRequests={exitBookRequests} onDetailChange={onSpokenDetail} active={focused && !tool && section === 'library' && libraryKind === kind} searchSignal={signals[kind]} requestsSignal={kind === 'books' ? signals.requests : undefined} actions={{ ...props.spoken, openDownloads: props.downloads && (() => openTool('downloads')), checkServer: refresh }} /> : <View style={styles.banner}><Notice message={`${kind === 'books' ? 'Audiobooks' : 'Podcasts'} need an updated Cadence Server. Your existing music library remains available.`} action={refresh} actionLabel="Check server again" />{props.downloads ? <ActionButton label="Open Downloads" icon="download" secondary onPress={props.downloads.open} /> : null}</View>}</View> : null)}
        </View>
        {section === 'more' && <ScrollView contentContainerStyle={styles.moreContent}>
          <MenuRow label="Settings" detail="Appearance, playback and server connection" icon="settings" onPress={openSettings} />
          <MenuRow label="Requests" detail={libraryKind === 'books' ? 'Audiobook request activity' : 'Music request activity'} icon="queue" onPress={() => search(true)} />
          {props.browser?.musicRequests?.enabled && <MenuRow label="Import from YouTube" detail="Add a song from a video link" icon="play" onPress={() => setVideoLink('')} />}
          {props.downloads && <MenuRow label="Downloads" detail="Offline media and transfers" icon="download" onPress={() => openTool('downloads')} />}
        </ScrollView>}
        {section === 'settings' ? <SettingsPane category={category} setCategory={setCategory} connection={props.connection} preference={props.themePreference} onPreferenceChange={value => void run(() => props.onThemePreferenceChange(value))} onDisconnect={() => void run(props.onDisconnect)} onDownloads={props.downloads && (() => openTool('downloads'))} expanded={expanded} playback={{snapshot: props.playback.snapshot, commands}} /> : null}
        </MotionScene></View>
        {tool && props.renderTool ? <MotionScene destination={tool.page} variant="push" animateOnMount style={styles.page}>{props.renderTool(tool.page, closeTool, openTool, tool.trackId)}</MotionScene> : null}
      </View>
    </View>
    {props.openingBook ? <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`Opening audiobook. ${props.openingBook}`}
      style={[styles.openingBook, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <ActivityIndicator color={colors.accent} /><View style={{ flex: 1 }}><Label numberOfLines={1}>{props.openingBook}</Label>
        <Label tone="secondary">Opening audiobook…</Label></View>
    </View> : <LiveMiniPlayer expanded={expanded} commands={commands} onExpand={() => setPlayerOpen(true)} />}
    <CadenceTabBar value={tab} onChange={changeMedia} />
    <GlassSheet visible={videoLink !== undefined} onRequestClose={closeImport} accessibilityLabel="Dismiss YouTube link entry">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pasteContent}>
            <View style={styles.menuTitle}><Title>Import from YouTube</Title><IconButton name="close" label="Close import" onPress={closeImport} /></View>
            <TextInput accessibilityLabel="YouTube video link" placeholder="Paste a YouTube video link" value={videoLink}
              placeholderTextColor={colors.secondary} autoFocus autoCorrect={false} autoCapitalize="none" keyboardType="url"
              returnKeyType="go" onSubmitEditing={reviewLink} onChangeText={setVideoLink} maxLength={2048}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]} />
            {!!videoLink?.trim() && !pastedVideo && <Label tone="secondary">Use a link to a single YouTube video.</Label>}
            <ActionButton label="Preview video" disabled={!pastedVideo} onPress={reviewLink} />
        </ScrollView>
    </GlassSheet>
    <PlayerModal onSave={props.savedMusic && (id => { setPlayerOpen(false); openTool('saved', id); })} onDownload={props.downloads?.available ? id => void run(() => props.downloads!.enqueue(id)) : undefined} onCredit={openCredit} visible={playerOpen} onClose={() => setPlayerOpen(false)} snapshot={props.playback.snapshot} commands={commands} book={props.listening?.book} chapter={props.listening?.chapter} bookmarks={props.listening?.bookmarks} onMarkComplete={props.listening?.markComplete ? () => run(props.listening!.markComplete!) : undefined} />
  </SafeAreaView>;
}

function ConnectionForm({ connection, onConnect, onEnroll, onCancelApproval, onDownloads, onDiscoverPodcasts, actionError }: {
  connection: ProofScreenProps['connection']; onConnect: (url: string) => ActionResult;
  onEnroll: (code: string, name: string) => ActionResult; onCancelApproval: () => ActionResult; onDownloads?: () => void; onDiscoverPodcasts?: () => void; actionError?: string;
}) {
  const { colors } = useCadenceTheme();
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
      <View style={styles.formBrand}><CadenceMark color={colors.accent} /><Label style={styles.brandName}>Cadence</Label></View>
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

function SettingsPane({ category, setCategory, connection, preference, onPreferenceChange, onDisconnect, onDownloads, playback, expanded }: {
  category?: SettingsCategory; setCategory: (category?: SettingsCategory) => void;
  expanded: boolean; playback: ProofScreenProps['playback'];
  connection: ProofScreenProps['connection']; preference: ThemePreference;
  onPreferenceChange: (value: ThemePreference) => void; onDisconnect: () => void; onDownloads?: () => void;
}) {
  const { colors } = useCadenceTheme();
  let origin = '';
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  try { origin = connection.serverUrl ? new URL(connection.serverUrl).origin : ''; } catch { /* Never expose raw malformed/credential-bearing input. */ }
  const selected = category ?? (expanded ? 'Appearance' : undefined);
  const choices = (['Appearance', 'Playback', 'Downloads', 'Server connection'] as const).filter(item => item !== 'Downloads' || onDownloads);
  const icons = { Appearance: 'grid', Playback: 'play', Downloads: 'download', 'Server connection': 'server' } as const;
  return <View style={[styles.page, expanded && {flexDirection: 'row'}]}>
    {(!selected || expanded) && <ScrollView style={expanded ? { maxWidth: 205, flex: 1 } : styles.page} contentContainerStyle={styles.settings}>
      <Title>Settings</Title>
      {choices.map(choice => <MenuRow key={choice} selected={expanded && selected === choice} label={choice} icon={icons[choice]} onPress={() => setCategory(choice)} />)}
    </ScrollView>}
    {selected && <MotionScene variant="push" destination={selected} style={styles.page}><ScrollView contentContainerStyle={styles.settings}>
    <View style={styles.menuTitle}><Title>{selected}</Title>{!expanded && <IconButton name="back" label="All settings" onPress={() => setCategory(undefined)} />}</View>
    {selected === 'Appearance' && <ThemePicker preference={preference} onChange={onPreferenceChange} />}
    {selected === 'Playback' && <PlaybackOptions snapshot={playback.snapshot} commands={playback.commands} />}
    {selected === 'Downloads' && onDownloads && <ActionButton secondary icon="download" label="Manage Downloads" onPress={onDownloads} />}
    {selected === 'Server connection' && <>
    <View style={[styles.settingsRow, { borderBottomColor: colors.border }]}><Icon name="server" color={colors.secondary} /><View style={styles.settingsCopy}><Label style={styles.settingsRowTitle}>{connection.serverLabel || 'Your server'}</Label>{origin ? <Label tone="secondary" style={styles.settingsRowDetail} selectable>{origin}</Label> : null}<Label tone="secondary" style={styles.settingsRowDetail}>{connection.phase === 'connected' ? 'Connected securely' : 'Connection interrupted'}</Label></View></View>
    <View style={[styles.settingsRow, { borderBottomColor: colors.border }]}><Icon name="lock" color={colors.secondary} /><View style={styles.settingsCopy}><Label style={styles.settingsRowTitle}>This device</Label><Label tone="secondary" style={styles.settingsRowDetail}>{connection.deviceName || 'Approved listening device'}</Label></View></View>
    <ActionButton label="Sign out of this server" secondary onPress={() => setConfirmSignOut(true)} style={styles.signOut} />
    <SheetConfirmation visible={confirmSignOut} title="Sign out of this server?" message="Playback will stop. Downloads and this device’s saved connection will be removed."
      confirmLabel="Sign out" destructive onCancel={() => setConfirmSignOut(false)} onConfirm={() => { setConfirmSignOut(false); onDisconnect(); }} />
    </>}
    </ScrollView></MotionScene>}
  </View>;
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
  moreContent: { width: '100%', maxWidth: 650, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 12, paddingBottom: 32 },
  menuCopy: { flex: 1, minWidth: 0 }, moreCopy: { paddingVertical: 19, gap: 4 },
  rowDetail: { fontSize: 14, lineHeight: 20 },
  menuLabel: { fontWeight: '600' },
  page: { flex: 1, minHeight: 0 }, hidden: { display: 'none' }, libraryBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 4 },
  mediaKinds: { flexDirection: 'row', marginHorizontal: 20, gap: 4, marginBottom: 8 }, mediaKind: { flex: 1, minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  root: { flex: 1 }, restore: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 22, padding: 24 },
  appBody: { flex: 1, flexDirection: 'row' }, mainPane: { flexGrow: 0, flexShrink: 0, minWidth: 0 }, singlePane: { flex: 1, flexGrow: 1 },
  brandBar: { borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  brand: { flexDirection: 'row', gap: 8, alignItems: 'center' }, brandName: { fontSize: 23, lineHeight: 30, fontWeight: '700', letterSpacing: -.7 },
  connectionState: { maxWidth: '48%', minHeight: 48, flexDirection: 'row', gap: 6, alignItems: 'center' }, connectionDot: { width: 6, height: 6, borderRadius: 3 }, connectionLabel: { fontSize: 12, lineHeight: 18, flexShrink: 1 },
  banner: { paddingHorizontal: 20, paddingBottom: 14 },
  openingBook: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, marginHorizontal: 8, marginBottom: 4,
    paddingHorizontal: 14, paddingVertical: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16 },
  conflictDetails: { gap: 12, paddingTop: 14 },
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
