import type { IntelligenceApi } from '../session/intelligence';
import { LunaSwitch, useSearchPreference } from './SearchHelp';
import { RecordingComparison } from './CadenceIntelligence';
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { FlatList, ScrollView } from './DockScroll';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import type { Album, CatalogEntry, CatalogScope, CatalogSnapshot } from '../session/catalog';
import { ActionButton, Artwork, CollectionLink, durationLabel, IconButton, Label, Notice, Title } from './components';
import { MediaRowsSkeleton } from './LoadingSkeleton';
import { ArtistAlbumTile } from './ArtistAlbumTile';
import { artistAlbumLayout, albumGridGap } from './layout';
import { Icon } from './Icons';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';
import type { MusicRequestActions } from '../music-requests/types';
import { MusicRequestsPanel } from './MusicRequestsPanel';
import { AlbumProfile, ArtistProfile, type ArtistTab } from './ArtistProfile';
import { DockSearchFilters, type DockSearchKind } from './DockSearchFilters';
import { LocalSearchResults } from './LocalSearchResults';
import type { LibrarySearchFeed } from '../library/search';
import { DeleteTrackAction, type MusicDeletion } from './DeleteTrackAction';

export interface LibraryBrowserNavigation {
  snapshot: CatalogSnapshot;
  title: string;
  canGoBack: boolean;
  backToMixedLibrary?: boolean;
  localSearch?: { scope: string; feed: LibrarySearchFeed; online: boolean; play: (track: Extract<CatalogEntry, {kind:'track'}>) => Promise<void> };
  localDraft?: string;
  onLocalDraft?: (value: string) => void;
  onSearchSelection?: (item: CatalogEntry) => void;
  onBrowse: (scope: CatalogScope, title: string, reset?: boolean, origin?: 'mixedLibrary') => void | Promise<void>;
  onBack: () => void | Promise<void>;
  intelligence?: IntelligenceApi;
  musicRequests?: MusicRequestActions;
  musicDeletion?: MusicDeletion;
  artistShelf?: { albums: Album[]; total: number; loading?: boolean; loadingMore?: boolean; nextCursor?: string; error?: string; refresh?: () => void | Promise<void>; more?: () => void };
  artistTab?: ArtistTab;
  onArtistTab?: (tab: ArtistTab) => void;
  onPlayArtist?: (id: string, shuffle: boolean) => void | Promise<void>;
}
const albumViewability = { itemVisiblePercentThreshold: 1 };
type BrowserRow = CatalogEntry | Album[];
const rowKey = (row: BrowserRow) => Array.isArray(row) ? 'albums:' + row[0]!.id : row.id;
const counted = (value: number, noun: string) => `${value.toLocaleString()} ${noun}${value === 1 ? '' : 's'}`;

interface Props extends LibraryBrowserNavigation {
  artistBackInHeader?: boolean;
  searchMode?: boolean;
  active?: boolean;
  tabVisible?: boolean;
  initialSearchSection?: 'library' | 'discover' | 'requests';
  onOpenRequests?: () => void;
  currentId?: string;
  playing: boolean;
  onPlay: (id: string) => void;
  onRefresh: () => void | Promise<void>;
  onLoadMore: () => void;
  onDownload?: (id: string) => Promise<void>;
  onOpenDownloads?: () => void;
  onSave?: (id: string) => void;
  onOpenSaved?: () => void;
}

/** Catalog navigation never owns audio or credentials. The root fences all requests. */
export function LibraryBrowser(props: Props) {
  // Enter each destination with its own tab and query before Android paints a frame.
  const scope = props.snapshot.scope;
  const destination = props.searchMode ? props.initialSearchSection ?? 'library' : 'browse';
  const offsets = useMemo(() => new Map<string, number>(), [props.musicRequests?.scopeKey]);
  return <BrowserContent key={JSON.stringify([destination, props.musicRequests?.scopeKey, !props.searchMode && scope.kind === 'artistTracks' ? scope.id : null])} {...props} offsets={offsets} />;
}
function BrowserContent({ snapshot, title, canGoBack, onBrowse, onBack, currentId, playing, onPlay, onPlayArtist, artistShelf, artistTab: savedTab, onArtistTab, artistBackInHeader, onRefresh: refreshCatalog, onLoadMore: moreCatalog, onDownload, onOpenDownloads, onSave, onOpenSaved, localSearch, localDraft, onLocalDraft, onSearchSelection, searchMode = false, active = true, tabVisible = true, initialSearchSection = 'library', onOpenRequests, musicRequests, musicDeletion, intelligence, offsets }: Props & {offsets: Map<string, number>}) {
  const { colors, material, appearance, cyberpunk } = useCadenceTheme();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(windowWidth);
  const { scope } = snapshot;
  const [localTab, setLocalTab] = useState<ArtistTab>('Tracks'), [allTracks, setAllTracks] = useState(false);
  const tab = savedTab ?? localTab;
  const selectTab = (next: ArtistTab) => { setLocalTab(next); onArtistTab?.(next); };
  const isArtist = scope.kind === 'artistTracks';
  const artistAlbums = isArtist && tab === 'Albums', artistAbout = isArtist && tab === 'About';
  const preview = isArtist && tab === 'Tracks' && !allTracks;
  const { total, loading, loadingMore, error, nextCursor } = artistAlbums ? artistShelf ?? { total: 0 } : snapshot;
  const items = artistAlbums ? artistShelf?.albums ?? [] : snapshot.items;
  const refreshPage = artistAlbums && artistShelf?.refresh ? artistShelf.refresh : refreshCatalog;
  const refreshPending = useRef(false);
  const [pulling, setPulling] = useState(false);
  async function onRefresh() {
    if (!active || loading || loadingMore || refreshPending.current) return;
    refreshPending.current = true;
    setPulling(true);
    try { await refreshPage(); }
    finally { refreshPending.current = false; setPulling(false); }
  }
  const refreshAccessibility = {
    accessibilityActions: [{name:'refresh',label:'Refresh library'}],
    onAccessibilityAction: (event: {nativeEvent:{actionName:string}}) => { if (event.nativeEvent.actionName === 'refresh') void onRefresh(); },
  };
  const onLoadMore = artistAlbums && artistShelf?.more ? artistShelf.more : moreCatalog;
  const knownAlbums = useMemo(() => {
    const names = new Set<string>();
    if (isArtist) for (const item of snapshot.items) {
      if (item.kind === 'track' && item.album?.trim()) names.add(item.album.trim());
      if (names.size === 3) break;
    }
    return [...names];
  }, [isArtist, snapshot.items]);
  const firstTrack = isArtist ? snapshot.items.find(item => item.kind === 'track' && item.available) : undefined;
  const openArtistAlbums = () => selectTab('Albums');
  const artistGrid = artistAlbumLayout(width, fontScale);
  // The profile and its decoded portrait live in the list header. Keep that list
  // mounted when tabs switch or the Fold changes width by grouping artist albums into rows.
  const columns = scope.kind === 'albums' ? width >= 720 && fontScale < 1.4 ? 3 : width >= 300 && fontScale < 1.4 ? 2 : 1 : 1;
  const listKey = JSON.stringify([scope, columns, searchMode]);
  const albums = artistShelf?.albums;
  const rows = useMemo<BrowserRow[]>(() => {
    if (artistAbout) return [];
    if (!artistAlbums) return preview ? snapshot.items.slice(0, 5) : snapshot.items;
    if (!albums) return [];
    const groups: Album[][] = [];
    for (let i = 0; i < albums.length; i += artistGrid.columns) {
      groups.push(albums.slice(i, i + artistGrid.columns));
    }
    return groups;
  }, [artistAbout, artistAlbums, preview, snapshot.items, albums, artistGrid.columns]);
  const initialOffset = useMemo(() => ({x: 0, y: offsets.get(listKey) ?? 0}), [listKey, offsets]);
  const coverSize = artistAlbums ? artistGrid.size : Math.max(100, (width - 40 - (columns - 1) * 16) / columns);
  const query = scope.kind === 'tracks' ? scope.query : '';
  const catalogSearch = !searchMode || initialSearchSection === 'library';
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  useEffect(() => { if (!active && input.current?.isFocused()) input.current.blur(); }, [active]);
  const [draft, setDraft] = useState(catalogSearch ? query : '');
  const [searchSection, setSearchSection] = useState(initialSearchSection);
  useEffect(() => {
    if (!tabVisible && searchMode && initialSearchSection === 'library') setSearchSection('library');
  }, [tabVisible, searchMode, initialSearchSection]);
  const [savedFilter,setSavedFilter] = useState<DockSearchKind>('all');
  const screenInk=cyberpunk?'#f7fbff':colors.text;
  const secondaryInk=cyberpunk?'#c1cfdb':colors.secondary;
  const [requestQuery, setRequestQuery] = useState('');
  const [albumLookup, setAlbumLookup] = useState<{ groupId: string; song: string }>();
  const [requestAttempt, setRequestAttempt] = useState(0);
  useEffect(() => {
    if (!active || !searchMode || searchSection !== 'discover' || albumLookup) return;
    const timer = setTimeout(() => setRequestQuery(draft.trim()), 550);
    return () => clearTimeout(timer);
  }, [draft, active, searchMode, searchSection, albumLookup]);
  const liveSearch = searchMode && searchSection === 'library' && localSearch;
  const searchValue = liveSearch ? localDraft ?? draft : draft;
  const changeDraft = (value: string) => {
    setDraft(value);
    if (liveSearch) onLocalDraft?.(value);
    if (albumLookup) setAlbumLookup(undefined);
  };
  const canHelp = searchMode && active && tabVisible && !!intelligence && !albumLookup &&
    searchSection !== 'requests' && localSearch?.online !== false;
  const assist = useSearchPreference(canHelp);
  const help = canHelp && assist && intelligence ? { api: intelligence, choose: (term: string) => {
    changeDraft(term);
    if (searchSection === 'discover') setRequestQuery(term);
  }} : undefined;
  const showingRequests = searchMode && searchSection !== 'library';
  const [downloading, setDownloading] = useState(false);
  const [actionTrack, setActionTrack] = useState<CatalogEntry>();
  const [downloadNotice, setDownloadNotice] = useState<{ message: string; error: boolean }>();
  const download = useCallback(async (id: string) => {
    if (!onDownload || downloading) return;
    setDownloading(true); setDownloadNotice(undefined);
    try { await onDownload(id); setDownloadNotice({ message: 'Added to Downloads. Check progress and storage there.', error: false }); }
    catch { setDownloadNotice({ message: 'Could not add this download. Check your connection and available storage.', error: true }); }
    finally { setDownloading(false); }
  }, [onDownload, downloading]);
  useEffect(() => { if (!searchMode || searchSection === 'library') setDraft(query); }, [query, searchMode, searchSection]);
  const selectedTab = scope.kind === 'tracks' ? 'tracks' : scope.kind === 'albums' || scope.kind === 'albumTracks' ? 'albums' : 'artists';
  const submit = () => { Keyboard.dismiss(); if (liveSearch) return; if (searchMode && searchSection === 'discover') { setAlbumLookup(undefined); setRequestQuery(draft.trim()); setRequestAttempt(value => value + 1); } else void onBrowse({ kind: 'tracks', query: draft }, 'Your music', true); };
  const discover = () => { Keyboard.dismiss(); setDraft(searchValue); setSearchSection('discover'); setAlbumLookup(undefined); setRequestQuery(searchValue.trim()); };
  // Keep memoized rows independent of the shell callbacks that change on navigation.
  const navigation = useRef({ onBrowse, onPlay });
  useLayoutEffect(() => { navigation.current = { onBrowse, onPlay }; }, [onBrowse, onPlay]);
  const open = useCallback((item: CatalogEntry) => {
    const { onBrowse, onPlay } = navigation.current;
    if (!item.available) return;
    if (item.kind === 'track') onPlay(item.id);
    else if (item.kind === 'album') void onBrowse({ kind: 'albumTracks', id: item.id }, item.title);
    else void onBrowse({ kind: 'artistTracks', id: item.id }, item.name);
  }, []);
  const [visibleAlbums, setVisibleAlbums] = useState<ReadonlySet<string>>(() => new Set());
  const updateVisibleAlbums = useCallback(({ viewableItems }: { viewableItems: readonly { item: BrowserRow }[] }) => {
    const ids = new Set(viewableItems.flatMap(({ item }) =>
      Array.isArray(item) ? item.map(album => album.id) : item.kind === 'album' ? [item.id] : []));
    setVisibleAlbums(previous => previous.size === ids.size && [...ids].every(id => previous.has(id)) ? previous : ids);
  }, []);
  const warmCovers = searchMode && initialSearchSection === 'library' && !tabVisible && !active;
  const renderItem = useCallback(({ item, index }: { item: BrowserRow; index: number }) => Array.isArray(item)
    ? <View style={styles.artistAlbumRow}>{item.map(album =>
      <ArtistAlbumTile key={album.id} title={album.title} detail={counted(album.trackCount, 'song')} size={coverSize} disabled={!album.available} onPress={() => open(album)}>
        <Artwork title={album.title} size={coverSize} entityId={album.id} kind="albums" cacheOnly={warmCovers} visibleAlbum={active && visibleAlbums.has(album.id)} release={{ artist: title, title: album.title }} />
      </ArtistAlbumTile>)}</View>
    : item.kind === 'album' ? <MotionPressable accessibilityRole="button" accessibilityLabel={`Open ${item.title}${item.artist ? ` by ${item.artist}` : ''}. ${counted(item.trackCount, 'song')}`} accessibilityState={{ disabled: !item.available }} disabled={!item.available} onPress={() => open(item)} style={[styles.albumCard, { width: coverSize, opacity: item.available ? 1 : .5 }]}><Artwork title={item.title} size={coverSize} entityId={item.id} kind="albums" cacheOnly={warmCovers} visibleAlbum={active && visibleAlbums.has(item.id)} release={item.artist ? { artist: item.artist, title: item.title } : undefined} /><Label numberOfLines={2} style={styles.albumTitle}>{item.title}</Label><Label tone="secondary" numberOfLines={2} style={styles.albumArtist}>{item.artist || 'Unknown artist'} · {counted(item.trackCount, 'song')}</Label></MotionPressable>
    : <CatalogRow active={active} warmCovers={warmCovers} artistTrackNumber={isArtist ? index + 1 : undefined} item={item} selected={item.id === currentId} playing={playing && item.id === currentId} onOpen={open} onDownload={onDownload && !onSave && !musicDeletion && !intelligence ? download : undefined} onActions={onSave || musicDeletion || intelligence ? setActionTrack : undefined} downloading={downloading} />, [active, warmCovers, currentId, playing, open, onDownload, onSave, musicDeletion, intelligence, download, downloading, coverSize, visibleAlbums, isArtist, title]);
  const noun = scope.kind === 'artists' ? 'artists' : artistAlbums || scope.kind === 'albums' ? 'albums' : 'songs';
  const closeActions = () => setActionTrack(undefined);
  const songActions = actionTrack && <>
    {onSave && <ActionButton label="Save to Favorites or a playlist" secondary onPress={() => { onSave(actionTrack.id); closeActions(); }} />}
    {onDownload && <ActionButton label="Download" icon="download" secondary disabled={downloading} onPress={() => { void download(actionTrack.id); closeActions(); }} />}
    {intelligence && actionTrack.kind === 'track' &&
      <RecordingComparison key={actionTrack.id} api={intelligence} kind="track" id={actionTrack.id} />}
  </>;
  return <View style={styles.root} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {!searchMode && !canGoBack ? <View style={styles.tabs} accessibilityRole="tablist">
      {([{ kind: 'albums', label: 'Albums' }, { kind: 'artists', label: 'Artists' }, { kind: 'tracks', label: 'Songs' }] as const).map(tab => <MotionPressable key={tab.kind} accessibilityRole="tab" accessibilityState={{ selected: selectedTab === tab.kind }} onPress={() => {
        Keyboard.dismiss(); setDraft(''); void onBrowse(tab.kind === 'tracks' ? { kind: 'tracks', query: '' } : { kind: tab.kind }, 'Your music', true);
      }} style={[styles.tab, selectedTab === tab.kind ? material.selectedPill : material.pill]}><Label style={[styles.tabLabel, { color: selectedTab === tab.kind ? material.selectedText : colors.text }]}>{tab.label}</Label></MotionPressable>)}
      {onOpenSaved ? <IconButton name="heart" label="Open Favorites and playlists" onPress={onOpenSaved} /> : null}
    </View> : null}
    {canGoBack && !showingRequests && !liveSearch && !(isArtist && artistBackInHeader) ? <View style={styles.heading}>
      <IconButton name="back" label="Back in your library" onPress={() => void onBack()} />
      <View style={styles.headingCopy}>{isArtist ? <Label tone="secondary">Artists</Label> : <><Title style={styles.detailTitle}>{title}</Title>
        <Label tone="secondary" style={styles.subtitle}>{loading ? 'Loading your library…' : counted(total, noun.slice(0, -1))}</Label></>}</View>
      <IconButton name="refresh" label="Refresh library" onPress={onRefresh} disabled={loading || loadingMore} />
    </View> : null}
    {searchMode && <View style={styles.searchHeading}>
      <Title masthead style={[styles.searchTitle,{color:screenInk}]}>Search</Title>
      {canHelp && assist !== undefined && <LunaSwitch on={assist}/>}
    </View>}
    {(scope.kind === 'tracks' || searchMode) && !(searchMode && searchSection === 'requests') && <View style={searchMode
      ? [styles.searchPill,{backgroundColor:appearance==='dark'?'rgba(27,48,65,0.72)':colors.surface,borderColor:appearance==='dark'?'rgba(224,242,255,0.22)':colors.border}]
      : [styles.search,material.pill]}>
      {searchMode ? <MotionPressable accessibilityRole="button" accessibilityLabel="Search music" onPress={submit} style={styles.searchLens}>
        <Icon name="search" size={20} color={colors.text}/></MotionPressable> : <View style={styles.searchGlyph}><Icon name="search" size={20} color={colors.secondary}/></View>}
      <TextInput ref={input} value={searchValue} onChangeText={changeDraft} onSubmitEditing={submit} maxLength={160} returnKeyType="search" autoCorrect={false}
        accessibilityLabel={showingRequests ? 'Find albums or tracks by title or artist' : liveSearch ? 'Search your songs, albums and artists' : 'Search songs by title, artist or album'}
        placeholder={showingRequests ? 'Artists, albums and songs' : 'Search your music'} placeholderTextColor={colors.secondary} selectionColor={colors.accent}
        style={[styles.searchInput, searchMode && styles.searchText, {color:searchMode?screenInk:colors.text}]} />
      {!!searchValue && <MotionPressable accessibilityRole="button" accessibilityLabel="Clear search" style={styles.clear} onPress={()=>{
        changeDraft(''); if(liveSearch) return; if(showingRequests){setRequestQuery(''); setAlbumLookup(undefined);}
        else void onBrowse({kind:'tracks',query:''},'Your music',true);
      }}><Icon name="close" size={21} color={colors.text}/></MotionPressable>}
      {!searchMode && <MotionPressable accessibilityRole="button" accessibilityLabel="Search music" onPress={submit} style={styles.searchButton}><Label tone="accent" style={styles.tabLabel}>Search</Label></MotionPressable>}
    </View>}
    {canHelp && assist && !searchValue.trim() &&
      <Label tone="secondary" style={styles.assistNote}>Luna checks missed searches with OpenAI.</Label>}
    {searchMode && <View style={styles.searchScopes} accessibilityRole="tablist">
      {([{key:'discover',label:'Find music'},{key:'library',label:'My library'},{key:'requests',label:'Requests'}] as const).map(scopeTab =>
        <MotionPressable key={scopeTab.key} accessibilityRole="tab" accessibilityLabel={scopeTab.label} accessibilityState={{selected:searchSection===scopeTab.key}}
          onPress={()=>{if(scopeTab.key==='discover') discover(); else {Keyboard.dismiss();if(scopeTab.key==='library'){const text=searchValue.trim()?searchValue:(localDraft ?? query);setDraft(text);onLocalDraft?.(text);}setSearchSection(scopeTab.key);}}} style={styles.searchScope}>
          <Label style={[styles.scopeText,{color:searchSection===scopeTab.key?colors.accent:secondaryInk}]}>{scopeTab.label}</Label>
        </MotionPressable>)}
    </View>}
    {liveSearch && !searchValue.trim() && <DockSearchFilters active={active} value={savedFilter} onChange={setSavedFilter}/>}
    {!showingRequests && !liveSearch && error ? <View style={styles.notice}><Notice error message={error} action={items.length && nextCursor ? onLoadMore : onRefresh} actionLabel="Try again" /></View> : null}
    {downloadNotice ? <View style={styles.notice}><Notice error={downloadNotice.error} message={downloadNotice.message} action={onOpenDownloads} actionLabel="Open Downloads" /></View> : null}
    {showingRequests ? active && <MusicRequestsPanel help={requestQuery === searchValue.trim() ? help : undefined} libraryItems={items} actions={musicRequests} mode={searchSection === 'requests' ? 'requests' : 'discover'} query={requestQuery} albumLookup={albumLookup?.groupId} preferredSong={albumLookup?.song} onSongAlbum={release => {
      setDraft(release.album); setRequestQuery(release.album); setAlbumLookup({ groupId:release.groupId, song:release.song }); setRequestAttempt(n => n + 1);
    }} searchAttempt={requestAttempt} onRequests={onOpenRequests ?? (() => setSearchSection('requests'))} /> : liveSearch && searchValue.trim() && onSearchSelection ? <LocalSearchResults help={help} key={liveSearch.scope} query={searchValue} feed={liveSearch.feed} online={liveSearch.online}
      active={active} currentId={currentId} playing={playing} select={onSearchSelection} filter={savedFilter} changeFilter={setSavedFilter}/> : <FlatList<BrowserRow> key={listKey} data={rows} renderItem={renderItem} keyExtractor={rowKey} numColumns={columns} columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
      contentOffset={initialOffset} scrollEventThrottle={64} onScroll={event => {
        offsets.delete(listKey); offsets.set(listKey, Math.max(0, event.nativeEvent.contentOffset.y));
        if (offsets.size > 24) offsets.delete(offsets.keys().next().value!);
      }}
      contentContainerStyle={styles.list} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      onViewableItemsChanged={updateVisibleAlbums} viewabilityConfig={albumViewability}
      initialNumToRender={columns > 1 ? 6 : 10} maxToRenderPerBatch={4} windowSize={5}
      onRefresh={onRefresh} refreshing={pulling}
      onEndReachedThreshold={.5} onEndReached={() => { if (active && !preview && !artistAbout && nextCursor && !loading && !loadingMore && !error) onLoadMore(); }}
      ListEmptyComponent={artistAbout ? undefined : loading ? <MediaRowsSkeleton label="Loading your library" /> : <View style={styles.empty}>
        <Icon name="library" size={42} color={colors.accent} /><Title style={styles.emptyTitle}>{error ? 'Your music will be here.' : query ? 'No matching songs.' : `No ${noun} here yet.`}</Title>
        <Label tone="secondary" style={styles.centered}>{error ? 'Try again when your server is available. Your saved connection stays in place.' : query ? 'Try another title, artist or album.' : 'Refresh after adding music to your server.'}</Label>
        <ActionButton secondary label={query ? 'Clear search' : 'Refresh library'} onPress={query ? () => { setDraft(''); void onBrowse({ kind: 'tracks', query: '' }, 'Your music', true); } : onRefresh} />
        {searchMode && query && !error ? <ActionButton label="Find music to request" icon="search" onPress={discover} /> : null}
      </View>}
      ListHeaderComponent={scope.kind === 'artistTracks' ? <ArtistProfile library={{
        tab, selectTab, onRefresh,
        counts: [snapshot.loading && !snapshot.items.length ? 'Loading tracks…' : counted(snapshot.total, 'track'), artistShelf && (!artistShelf.loading || artistShelf.albums.length > 0) && !artistShelf.error && counted(artistShelf.total, 'album')].filter(Boolean).join(' · '),
        onPlay: firstTrack ? () => onPlayArtist ? void onPlayArtist(firstTrack.id, false) : onPlay(firstTrack.id) : undefined,
        onShuffle: firstTrack && onPlayArtist ? () => void onPlayArtist(firstTrack.id, true) : undefined,
      }} artistId={scope.id} name={title} knownAlbums={knownAlbums} /> : scope.kind === 'albumTracks' && items.length ? <View style={styles.albumDetail}><AlbumProfile albumId={scope.id} title={title} artist={items.flatMap(item => item.kind === 'track' && item.artist?.trim() ? [item.artist.trim()] : [])[0] || ''} hasEmbeddedArtwork={items.some(item => item.kind === 'track' && item.hasArtwork === true)} size={Math.min(220, width - 80)} /><ActionButton label="Play album" icon="play" onPress={() => { const first = items.find(item => item.kind === 'track' && item.available); if (first) onPlay(first.id); }} /></View> : !canGoBack && items.length ? <Label {...refreshAccessibility} tone="secondary" style={styles.resultCount}>{counted(total, noun.slice(0, -1))}</Label> : undefined}
      ListFooterComponent={<View>{isArtist && tab === 'Tracks' ? <>
        {preview && total > 5 ? <ActionButton label={`Show all ${counted(total, 'track')}`} secondary onPress={() => setAllTracks(true)} /> : null}
        {artistShelf?.albums.length ? <View style={{ gap: 10, marginTop: 24 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Title style={styles.collectionTitle}>Discography</Title><IconButton name="chevron" label="See all artist albums" onPress={openArtistAlbums} /></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
            {artistShelf.albums.slice(0, 5).map(album => <MotionPressable key={album.id} accessibilityRole="button" accessibilityLabel={`Open ${album.title}`} onPress={() => open(album)} style={{ width: 116, gap: 5 }}>
              <Artwork title={album.title} kind="albums" entityId={album.id} visibleAlbum={active} size={116} release={{ artist: title, title: album.title }} />
              <Label numberOfLines={2} style={styles.albumTitle}>{album.title}</Label><Label tone="secondary" style={styles.albumArtist}>{counted(album.trackCount, 'track')}</Label>
            </MotionPressable>)}
          </ScrollView>
        </View> : null}
      </> : null}{searchMode && query && items.length > 0 && !loading && musicRequests?.enabled ? <ActionButton secondary icon="search" label="Find more music to request" onPress={discover} style={styles.footer} /> : null}{loadingMore ? <View style={styles.footer}><ActivityIndicator color={colors.accent} accessibilityLabel="Loading more music" /></View> : !preview && !artistAbout && nextCursor && !error ? <ActionButton label={`Load more ${noun}`} secondary onPress={onLoadMore} style={styles.footer} /> : null}{!searchMode && !canGoBack && onOpenSaved ? <View style={styles.collectionFooter}><Title style={styles.collectionTitle}>Your collection</Title><CollectionLink icon="heart" title="Favorites & playlists" detail="Your own arrangements, always close" onPress={onOpenSaved} />{onOpenDownloads ? <CollectionLink icon="download" title="Downloads" detail="Manage the audio saved on this device" onPress={onOpenDownloads} /> : null}</View> : null}</View>}
    />}
    <GlassSheet visible={!!actionTrack} accessibilityLabel="Dismiss song actions" onRequestClose={() => setActionTrack(undefined)}>
      <SheetScrollView contentContainerStyle={styles.menu}>
        <Title style={styles.detailTitle}>{actionTrack && 'title' in actionTrack ? actionTrack.title : 'Song actions'}</Title>
        {musicDeletion && actionTrack?.kind === 'track' ? <DeleteTrackAction key={actionTrack.id} track={actionTrack} deletion={musicDeletion}
          onDone={() => setActionTrack(current => current?.id === actionTrack.id ? undefined : current)} onCancel={closeActions}>{songActions}</DeleteTrackAction>
          : <>{songActions}<ActionButton label="Cancel" secondary onPress={closeActions} /></>}
      </SheetScrollView>
    </GlassSheet>
  </View>;
}

const CatalogRow = memo(function CatalogRow({ active, warmCovers, item, artistTrackNumber, selected, playing, onOpen, onDownload, onActions, downloading }: { active: boolean; warmCovers: boolean; artistTrackNumber?: number; item: CatalogEntry; selected: boolean; playing: boolean; onOpen: (item: CatalogEntry) => void; onDownload?: (id: string) => Promise<void>; onActions?: (item: CatalogEntry) => void; downloading: boolean }) {
  const { colors } = useCadenceTheme();
  const title = item.kind === 'artist' ? item.name : item.title;
  const detail = item.kind === 'track' ? [item.artist || 'Unknown artist', item.album].filter(Boolean).join(' · ') : item.kind === 'album'
    ? `${item.artist || 'Unknown artist'} · ${counted(item.trackCount, 'song')}` : `${counted(item.albumCount, 'album')} · ${counted(item.trackCount, 'song')}`;
  return <View style={[styles.row, !!artistTrackNumber && styles.artistTrack, { backgroundColor: selected ? colors.soft : 'transparent', borderBottomColor: colors.border, opacity: item.available ? 1 : .5 }]}><MotionPressable accessibilityRole="button" accessibilityLabel={`${item.kind === 'track' ? 'Play' : 'Open'} ${title}. ${detail}${selected ? '. Current track' : ''}`} accessibilityState={{ selected, disabled: !item.available }} disabled={!item.available} onPress={() => onOpen(item)}
    style={[styles.rowMain, !!artistTrackNumber && styles.artistTrackMain]}>
    {artistTrackNumber ? <View style={styles.trackNumber}>{playing ? <Icon name="music" size={16} color={colors.accent} /> : <Label tone={selected ? 'accent' : 'secondary'} style={styles.ordinal}>{artistTrackNumber}</Label>}</View> : <Artwork cacheOnly={warmCovers} visibleAlbum={active ? undefined : false} title={title} size={52} entityId={item.id} kind={item.kind === 'artist' ? 'artists' : item.kind === 'album' ? 'albums' : 'tracks'} release={item.kind === 'track' && item.artist && item.album ? { artist: item.artist, title: item.album } : undefined} />}
    <View style={styles.rowCopy}><Label numberOfLines={2} tone={selected ? 'accent' : 'primary'} style={styles.rowTitle}>{title}</Label>{artistTrackNumber ? null : <Label numberOfLines={2} tone="secondary" style={styles.subtitle}>{detail}</Label>}</View>
    {item.kind !== 'track' ? <Icon name="chevron" color={colors.secondary} size={20} /> : playing && !artistTrackNumber ? <Icon name="music" color={colors.accent} size={20} /> : <Label tone="secondary" style={styles.duration}>{durationLabel(item.durationMs === undefined ? undefined : item.durationMs / 1000)}</Label>}
  </MotionPressable>{item.kind === 'track' && onActions ? <IconButton name="more" label={`Actions for ${title}`} onPress={() => onActions(item)} /> : item.kind === 'track' && onDownload ? <IconButton name="download" label={`Download ${title}`} disabled={downloading || !item.available} onPress={() => void onDownload(item.id)} /> : null}</View>;
});

const styles = StyleSheet.create({
  assistNote:{marginHorizontal:24,marginTop:6,fontSize:13,lineHeight:18},
  searchHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:28},
  searchTitle:{marginHorizontal:20,flexShrink:1,transform:[{translateY:2.5}],fontSize:33,lineHeight:44,fontWeight:'700',letterSpacing:-1.4,includeFontPadding:false},
  searchPill:{minHeight:53,marginHorizontal:20,marginTop:20,borderRadius:28,borderWidth:1,flexDirection:'row',alignItems:'center',paddingLeft:10,paddingRight:6},
  searchLens:{width:34,minHeight:48,alignItems:'center',justifyContent:'center'},clear:{width:40,minHeight:48,alignItems:'center',justifyContent:'center'},
  searchText:{fontSize:16,fontWeight:'600',lineHeight:22,paddingHorizontal:4,paddingVertical:0,includeFontPadding:false},
  searchScopes:{flexDirection:'row',flexWrap:'wrap',columnGap:26,alignItems:'center',marginHorizontal:20,marginTop:10,marginBottom:10},
  searchScope:{minHeight:44,justifyContent:'center'},scopeText:{fontWeight:'600',fontSize:15,lineHeight:20,includeFontPadding:false},
  artistAlbumRow: { flexDirection: 'row', gap: albumGridGap },
  artistTrack: { minHeight: 50, borderRadius: 6, paddingHorizontal: 2 }, artistTrackMain: { minHeight: 50, paddingVertical: 6, gap: 8 }, trackNumber: { width: 30, alignItems: 'center' }, ordinal: { fontSize: 13, fontVariant: ['tabular-nums'] },
  resultCount: { fontSize: 13, lineHeight: 18, marginVertical: 6 },
  saved: { marginHorizontal: 20, marginBottom: 12 }, menu: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24, gap: 16 },
  root: { flex: 1, minHeight: 0 }, heading: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 20, paddingVertical: 5 }, headingCopy: { flex: 1, minWidth: 0 }, detailTitle: { fontSize: 24, lineHeight: 30 }, subtitle: { fontSize: 13, lineHeight: 20, marginTop: 3 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 20, marginTop: 12, gap: 8, marginBottom: 10 }, tab: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 10 }, tabLabel: { fontSize: 14, fontWeight: '600' },
  gridRow: { gap: albumGridGap }, albumCard: { paddingBottom: 24 }, albumTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', marginTop: 10 }, albumArtist: { fontSize: 12, lineHeight: 18, marginTop: 4 }, albumDetail: { alignItems: 'center', gap: 20, paddingTop: 8, paddingBottom: 24 }, collectionFooter: { marginTop: 24 }, collectionTitle: { fontSize: 22, lineHeight: 28 }, searchGlyph: { marginLeft: 14 },
  search: { marginHorizontal: 20, marginBottom: 2, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center' }, searchInput: { flex: 1, minWidth: 0, minHeight: 50, paddingHorizontal: 12, fontSize: 16 }, searchButton: { minHeight: 48, paddingHorizontal: 12, justifyContent: 'center' }, artistAlbums: { minHeight: 48, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 2 }, notice: { marginHorizontal: 20, marginBottom: 12 },
  list: { paddingHorizontal: 20, paddingBottom: 20 }, row: { flexDirection: 'row', alignItems: 'center', minHeight: 84, paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 8 }, rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }, rowCopy: { flex: 1, minWidth: 0 }, rowTitle: { fontWeight: '600', fontSize: 15, lineHeight: 22 }, duration: { fontSize: 12, minWidth: 36, textAlign: 'right' },
  empty: { paddingHorizontal: 12, paddingVertical: 40, alignItems: 'center', gap: 18 }, emptyTitle: { fontSize: 25, lineHeight: 32, textAlign: 'center' }, centered: { textAlign: 'center' }, footer: { marginTop: 16, paddingVertical: 16 },
});
