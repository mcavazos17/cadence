import React, { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import type { Album, CatalogEntry, CatalogScope, CatalogSnapshot } from '../session/catalog';
import { ActionButton, Artwork, CollectionLink, durationLabel, IconButton, Label, Notice, Title } from './components';
import { ArtistAlbumTile } from './ArtistAlbumTile';
import { artistAlbumLayout, albumGridGap } from './layout';
import { Icon } from './Icons';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';
import type { MusicRequestActions } from '../music-requests/types';
import { MusicRequestsPanel } from './MusicRequestsPanel';
import { AlbumProfile, ArtistProfile, type ArtistTab } from './ArtistProfile';
import { DeleteTrackAction, type MusicDeletion } from './DeleteTrackAction';

export interface LibraryBrowserNavigation {
  snapshot: CatalogSnapshot;
  title: string;
  canGoBack: boolean;
  onBrowse: (scope: CatalogScope, title: string, reset?: boolean) => void | Promise<void>;
  onBack: () => void | Promise<void>;
  musicRequests?: MusicRequestActions;
  musicDeletion?: MusicDeletion;
  artistShelf?: { albums: Album[]; total: number; loading?: boolean; loadingMore?: boolean; nextCursor?: string; error?: string; refresh?: () => void; more?: () => void };
  artistTab?: ArtistTab;
  onArtistTab?: (tab: ArtistTab) => void;
  onPlayArtist?: (id: string, shuffle: boolean) => void | Promise<void>;
}
const albumViewability = { itemVisiblePercentThreshold: 1 };
const counted = (value: number, noun: string) => `${value.toLocaleString()} ${noun}${value === 1 ? '' : 's'}`;

interface Props extends LibraryBrowserNavigation {
  artistBackInHeader?: boolean;
  searchMode?: boolean;
  initialSearchSection?: 'library' | 'discover' | 'requests';
  onOpenRequests?: () => void;
  currentId?: string;
  playing: boolean;
  onPlay: (id: string) => void;
  onRefresh: () => void;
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
  return <BrowserContent key={JSON.stringify([destination, props.musicRequests?.scopeKey, scope.kind === 'artistTracks' ? scope.id : null])} {...props} />;
}
function BrowserContent({ snapshot, title, canGoBack, onBrowse, onBack, currentId, playing, onPlay, onPlayArtist, artistShelf, artistTab: savedTab, onArtistTab, artistBackInHeader, onRefresh: refreshCatalog, onLoadMore: moreCatalog, onDownload, onOpenDownloads, onSave, onOpenSaved, searchMode = false, initialSearchSection = 'library', onOpenRequests, musicRequests, musicDeletion }: Props) {
  const { colors, material } = useCadenceTheme();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(340);
  const { scope } = snapshot;
  const [localTab, setLocalTab] = useState<ArtistTab>('Tracks'), [allTracks, setAllTracks] = useState(false);
  const tab = savedTab ?? localTab;
  const selectTab = (next: ArtistTab) => { setLocalTab(next); onArtistTab?.(next); };
  const isArtist = scope.kind === 'artistTracks';
  const artistAlbums = isArtist && tab === 'Albums', artistAbout = isArtist && tab === 'About';
  const preview = isArtist && tab === 'Tracks' && !allTracks;
  const { total, loading, loadingMore, error, nextCursor } = artistAlbums ? artistShelf ?? { total: 0 } : snapshot;
  const items = artistAlbums ? artistShelf?.albums ?? [] : snapshot.items;
  const onRefresh = artistAlbums && artistShelf?.refresh ? artistShelf.refresh : refreshCatalog;
  const onLoadMore = artistAlbums && artistShelf?.more ? artistShelf.more : moreCatalog;
  const rows = isArtist && artistAbout ? [] : preview ? items.slice(0, 5) : items;
  const firstTrack = isArtist ? snapshot.items.find(item => item.kind === 'track' && item.available) : undefined;
  const openArtistAlbums = () => selectTab('Albums');
  const artistGrid = artistAlbumLayout(width, fontScale);
  const columns = artistAlbums ? artistGrid.columns : scope.kind === 'albums' ? width >= 720 && fontScale < 1.4 ? 3 : width >= 300 && fontScale < 1.4 ? 2 : 1 : 1;
  const coverSize = artistAlbums ? artistGrid.size : Math.max(100, (width - 40 - (columns - 1) * 16) / columns);
  const query = scope.kind === 'tracks' ? scope.query : '';
  const catalogSearch = !searchMode || initialSearchSection === 'library';
  const [draft, setDraft] = useState(catalogSearch ? query : '');
  const [searchSection, setSearchSection] = useState(initialSearchSection);
  const [requestQuery, setRequestQuery] = useState('');
  const [albumLookup, setAlbumLookup] = useState<{ groupId: string; song: string }>();
  const [requestAttempt, setRequestAttempt] = useState(0);
  useEffect(() => {
    if (!searchMode || searchSection !== 'discover' || albumLookup) return;
    const timer = setTimeout(() => setRequestQuery(draft.trim()), 550);
    return () => clearTimeout(timer);
  }, [draft, searchMode, searchSection, albumLookup]);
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
  const submit = () => { Keyboard.dismiss(); if (searchMode && searchSection === 'discover') { setAlbumLookup(undefined); setRequestQuery(draft.trim()); setRequestAttempt(value => value + 1); } else void onBrowse({ kind: 'tracks', query: draft }, 'Your music', true); };
  const discover = () => { Keyboard.dismiss(); setSearchSection('discover'); setAlbumLookup(undefined); setRequestQuery(draft.trim()); };
  const open = useCallback((item: CatalogEntry) => {
    if (!item.available) return;
    if (item.kind === 'track') onPlay(item.id);
    else if (item.kind === 'album') void onBrowse({ kind: 'albumTracks', id: item.id }, item.title);
    else void onBrowse({ kind: 'artistTracks', id: item.id }, item.name);
  }, [onBrowse, onPlay]);
  const [visibleAlbums, setVisibleAlbums] = useState<ReadonlySet<string>>(() => new Set());
  const updateVisibleAlbums = useCallback(({ viewableItems }: { viewableItems: readonly { item: CatalogEntry }[] }) => {
    const ids = new Set(viewableItems.filter(token => token.item.kind === 'album').map(token => token.item.id));
    setVisibleAlbums(previous => previous.size === ids.size && [...ids].every(id => previous.has(id)) ? previous : ids);
  }, []);
  const renderItem = useCallback(({ item, index }: { item: CatalogEntry; index: number }) => item.kind === 'album'
    ? artistAlbums ? <ArtistAlbumTile title={item.title} detail={counted(item.trackCount, 'song')} size={coverSize} disabled={!item.available} onPress={() => open(item)}>
      <Artwork title={item.title} size={coverSize} entityId={item.id} kind="albums" visibleAlbum={visibleAlbums.has(item.id)} release={{ artist: title, title: item.title }} />
    </ArtistAlbumTile> : <MotionPressable accessibilityRole="button" accessibilityLabel={`Open ${item.title}${item.artist ? ` by ${item.artist}` : ''}. ${counted(item.trackCount, 'song')}`} accessibilityState={{ disabled: !item.available }} disabled={!item.available} onPress={() => open(item)} style={[styles.albumCard, { width: coverSize, opacity: item.available ? 1 : .5 }]}><Artwork title={item.title} size={coverSize} entityId={item.id} kind="albums" visibleAlbum={visibleAlbums.has(item.id)} release={item.artist ? { artist: item.artist, title: item.title } : undefined} /><Label numberOfLines={2} style={styles.albumTitle}>{item.title}</Label><Label tone="secondary" numberOfLines={2} style={styles.albumArtist}>{item.artist || 'Unknown artist'} · {counted(item.trackCount, 'song')}</Label></MotionPressable>
    : <CatalogRow artistTrackNumber={isArtist ? index + 1 : undefined} item={item} selected={item.id === currentId} playing={playing && item.id === currentId} onOpen={open} onDownload={onDownload ? download : undefined} onActions={onSave || musicDeletion ? () => setActionTrack(item) : undefined} downloading={downloading} />, [currentId, playing, open, onDownload, onSave, musicDeletion, download, downloading, coverSize, visibleAlbums, isArtist, artistAlbums, title]);
  const noun = scope.kind === 'artists' ? 'artists' : artistAlbums || scope.kind === 'albums' ? 'albums' : 'songs';
  const closeActions = () => setActionTrack(undefined);
  const songActions = actionTrack && <>
    {onSave && <ActionButton label="Save to Favorites or a playlist" secondary onPress={() => { onSave(actionTrack.id); closeActions(); }} />}
    {onDownload && <ActionButton label="Download" icon="download" secondary disabled={downloading} onPress={() => { void download(actionTrack.id); closeActions(); }} />}
  </>;
  return <View style={styles.root} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {!searchMode && !canGoBack ? <View style={styles.tabs} accessibilityRole="tablist">
      {([{ kind: 'albums', label: 'Albums' }, { kind: 'artists', label: 'Artists' }, { kind: 'tracks', label: 'Songs' }] as const).map(tab => <MotionPressable key={tab.kind} accessibilityRole="tab" accessibilityState={{ selected: selectedTab === tab.kind }} onPress={() => {
        Keyboard.dismiss(); setDraft(''); void onBrowse(tab.kind === 'tracks' ? { kind: 'tracks', query: '' } : { kind: tab.kind }, 'Your music', true);
      }} style={[styles.tab, selectedTab === tab.kind ? material.selectedPill : material.pill]}><Label style={[styles.tabLabel, { color: selectedTab === tab.kind ? material.selectedText : colors.text }]}>{tab.label}</Label></MotionPressable>)}
      {onOpenSaved ? <IconButton name="heart" label="Open Favorites and playlists" onPress={onOpenSaved} /> : null}
    </View> : null}
    {canGoBack && !showingRequests && !(isArtist && artistBackInHeader) ? <View style={styles.heading}>
      <IconButton name="back" label="Back in your library" onPress={() => void onBack()} />
      <View style={styles.headingCopy}>{isArtist ? <Label tone="secondary">Artists</Label> : <><Title style={styles.detailTitle}>{title}</Title>
        <Label tone="secondary" style={styles.subtitle}>{loading ? 'Loading your library…' : counted(total, noun.slice(0, -1))}</Label></>}</View>
      <IconButton name="refresh" label="Refresh library" onPress={onRefresh} disabled={loading || loadingMore} />
    </View> : null}
    {(scope.kind === 'tracks' || searchMode) && !(searchMode && searchSection === 'requests') ? <View style={[styles.search, material.pill]}>
      <View style={styles.searchGlyph}><Icon name="search" size={20} color={colors.secondary} /></View>
      <TextInput value={draft} onChangeText={value => { setDraft(value); if (albumLookup) setAlbumLookup(undefined); }} onSubmitEditing={submit} maxLength={160} returnKeyType="search" autoCorrect={false} accessibilityLabel={showingRequests ? 'Find albums or tracks by title or artist' : 'Search songs by title, artist or album'} placeholder={showingRequests ? 'Artists, albums and songs' : 'Search your music'} placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.searchInput, { color: colors.text }]} />
      {draft ? <IconButton name="close" label="Clear search" onPress={() => { setDraft(''); if (showingRequests) { setRequestQuery(''); setAlbumLookup(undefined); } else void onBrowse({ kind: 'tracks', query: '' }, 'Your music', true); }} /> : null}
      <MotionPressable accessibilityRole="button" accessibilityLabel="Search music" onPress={submit} style={styles.searchButton}><Label tone="accent" style={styles.tabLabel}>Search</Label></MotionPressable>
    </View> : null}
    {searchMode && initialSearchSection !== 'requests' ? <View style={styles.scopeTabs} accessibilityRole="tablist">
      {([{ key: 'discover', label: 'Find music' }, { key: 'library', label: 'My library' }, ...(!onOpenRequests ? [{ key: 'requests', label: 'Requests' } as const] : [])] as const).map(tab =>
        <MotionPressable key={tab.key} accessibilityRole="tab" accessibilityLabel={tab.label} accessibilityState={{ selected: searchSection === tab.key }}
          onPress={() => { if (tab.key === 'discover') discover(); else { Keyboard.dismiss(); setSearchSection(tab.key); if (tab.key === 'library') setDraft(query); } }}
          style={[styles.scopeTab, { borderBottomColor: searchSection === tab.key ? colors.highlight : 'transparent' }]}>
          <Label style={[styles.tabLabel, { color: searchSection === tab.key ? colors.text : colors.secondary }]}>{tab.label}</Label>
        </MotionPressable>)}</View> : null}
    {!showingRequests && error ? <View style={styles.notice}><Notice error message={error} action={items.length && nextCursor ? onLoadMore : onRefresh} actionLabel="Try again" /></View> : null}
    {downloadNotice ? <View style={styles.notice}><Notice error={downloadNotice.error} message={downloadNotice.message} action={onOpenDownloads} actionLabel="Open Downloads" /></View> : null}
    {showingRequests ? <MusicRequestsPanel libraryItems={items} actions={musicRequests} mode={searchSection === 'requests' ? 'requests' : 'discover'} query={requestQuery} albumLookup={albumLookup?.groupId} preferredSong={albumLookup?.song} onSongAlbum={release => {
      setDraft(release.album); setRequestQuery(release.album); setAlbumLookup({ groupId:release.groupId, song:release.song }); setRequestAttempt(n => n + 1);
    }} searchAttempt={requestAttempt} onRequests={onOpenRequests ?? (() => setSearchSection('requests'))} /> : <FlatList<CatalogEntry> key={`${JSON.stringify(scope)}:${columns}:${isArtist ? tab : ''}`} data={rows} renderItem={renderItem} keyExtractor={item => item.id} numColumns={columns} columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
      contentContainerStyle={styles.list} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      onViewableItemsChanged={updateVisibleAlbums} viewabilityConfig={albumViewability}
      initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7}
      onRefresh={onRefresh} refreshing={!!loading && items.length > 0}
      onEndReachedThreshold={.5} onEndReached={() => { if (!preview && !artistAbout && nextCursor && !loading && !loadingMore && !error) onLoadMore(); }}
      ListEmptyComponent={artistAbout ? undefined : loading ? <View style={styles.empty}><ActivityIndicator color={colors.accent} accessibilityLabel="Loading your library" /></View> : <View style={styles.empty}>
        <Icon name="library" size={42} color={colors.accent} /><Title style={styles.emptyTitle}>{error ? 'Your music will be here.' : query ? 'No matching songs.' : `No ${noun} here yet.`}</Title>
        <Label tone="secondary" style={styles.centered}>{error ? 'Try again when your server is available. Your saved connection stays in place.' : query ? 'Try another title, artist or album.' : 'Refresh after adding music to your server.'}</Label>
        <ActionButton secondary label={query ? 'Clear search' : 'Refresh library'} onPress={query ? () => { setDraft(''); void onBrowse({ kind: 'tracks', query: '' }, 'Your music', true); } : onRefresh} />
        {searchMode && query && !error ? <ActionButton label="Find music to request" icon="search" onPress={discover} /> : null}
      </View>}
      ListHeaderComponent={scope.kind === 'artistTracks' ? <ArtistProfile library={{
        tab, selectTab,
        counts: [snapshot.loading ? 'Loading tracks…' : counted(snapshot.total, 'track'), artistShelf && !artistShelf.loading && !artistShelf.error && counted(artistShelf.total, 'album')].filter(Boolean).join(' · '),
        onPlay: firstTrack ? () => onPlayArtist ? void onPlayArtist(firstTrack.id, false) : onPlay(firstTrack.id) : undefined,
        onShuffle: firstTrack && onPlayArtist ? () => void onPlayArtist(firstTrack.id, true) : undefined,
      }} artistId={scope.id} name={title} knownAlbums={[...new Set(snapshot.items.flatMap(item => item.kind === 'track' && item.album?.trim() ? [item.album.trim()] : []))].slice(0, 3)} /> : scope.kind === 'albumTracks' && items.length ? <View style={styles.albumDetail}><AlbumProfile albumId={scope.id} title={title} artist={items.flatMap(item => item.kind === 'track' && item.artist?.trim() ? [item.artist.trim()] : [])[0] || ''} hasEmbeddedArtwork={items.some(item => item.kind === 'track' && item.hasArtwork === true)} size={Math.min(220, width - 80)} /><ActionButton label="Play album" icon="play" onPress={() => { const first = items.find(item => item.kind === 'track' && item.available); if (first) onPlay(first.id); }} /></View> : !canGoBack && items.length ? <Label tone="secondary" style={styles.resultCount}>{counted(total, noun.slice(0, -1))}</Label> : undefined}
      ListFooterComponent={<View>{isArtist && tab === 'Tracks' ? <>
        {preview && total > 5 ? <ActionButton label={`Show all ${counted(total, 'track')}`} secondary onPress={() => setAllTracks(true)} /> : null}
        {artistShelf?.albums.length ? <View style={{ gap: 10, marginTop: 24 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Title style={styles.collectionTitle}>Discography</Title><IconButton name="chevron" label="See all artist albums" onPress={openArtistAlbums} /></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
            {artistShelf.albums.slice(0, 5).map(album => <MotionPressable key={album.id} accessibilityRole="button" accessibilityLabel={`Open ${album.title}`} onPress={() => open(album)} style={{ width: 116, gap: 5 }}>
              <Artwork title={album.title} kind="albums" entityId={album.id} visibleAlbum size={116} release={{ artist: title, title: album.title }} />
              <Label numberOfLines={2} style={styles.albumTitle}>{album.title}</Label><Label tone="secondary" style={styles.albumArtist}>{counted(album.trackCount, 'track')}</Label>
            </MotionPressable>)}
          </ScrollView>
        </View> : null}
      </> : null}{items.length > 0 && (!canGoBack || (isArtist && artistBackInHeader)) ? <ActionButton label="Refresh library" secondary icon="refresh" onPress={onRefresh} disabled={loading || loadingMore} /> : null}{searchMode && query && items.length > 0 && !loading && musicRequests?.enabled ? <ActionButton secondary icon="search" label="Find more music to request" onPress={discover} style={styles.footer} /> : null}{loadingMore ? <View style={styles.footer}><ActivityIndicator color={colors.accent} accessibilityLabel="Loading more music" /></View> : !preview && !artistAbout && nextCursor && !error ? <ActionButton label={`Load more ${noun}`} secondary onPress={onLoadMore} style={styles.footer} /> : null}{!searchMode && !canGoBack && onOpenSaved ? <View style={styles.collectionFooter}><Title style={styles.collectionTitle}>Your collection</Title><CollectionLink icon="heart" title="Favorites & playlists" detail="Your own arrangements, always close" onPress={onOpenSaved} />{onOpenDownloads ? <CollectionLink icon="download" title="Downloads" detail="Manage the audio saved on this device" onPress={onOpenDownloads} /> : null}</View> : null}</View>}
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

const CatalogRow = memo(function CatalogRow({ item, artistTrackNumber, selected, playing, onOpen, onDownload, onActions, downloading }: { artistTrackNumber?: number; item: CatalogEntry; selected: boolean; playing: boolean; onOpen: (item: CatalogEntry) => void; onDownload?: (id: string) => Promise<void>; onActions?: () => void; downloading: boolean }) {
  const { colors } = useCadenceTheme();
  const title = item.kind === 'artist' ? item.name : item.title;
  const detail = item.kind === 'track' ? [item.artist || 'Unknown artist', item.album].filter(Boolean).join(' · ') : item.kind === 'album'
    ? `${item.artist || 'Unknown artist'} · ${counted(item.trackCount, 'song')}` : `${counted(item.albumCount, 'album')} · ${counted(item.trackCount, 'song')}`;
  return <View style={[styles.row, !!artistTrackNumber && styles.artistTrack, { backgroundColor: selected ? colors.soft : 'transparent', borderBottomColor: colors.border, opacity: item.available ? 1 : .5 }]}><MotionPressable accessibilityRole="button" accessibilityLabel={`${item.kind === 'track' ? 'Play' : 'Open'} ${title}. ${detail}${selected ? '. Current track' : ''}`} accessibilityState={{ selected, disabled: !item.available }} disabled={!item.available} onPress={() => onOpen(item)}
    style={[styles.rowMain, !!artistTrackNumber && styles.artistTrackMain]}>
    {artistTrackNumber ? <View style={styles.trackNumber}>{playing ? <Icon name="music" size={16} color={colors.accent} /> : <Label tone={selected ? 'accent' : 'secondary'} style={styles.ordinal}>{artistTrackNumber}</Label>}</View> : <Artwork title={title} size={52} entityId={item.id} kind={item.kind === 'artist' ? 'artists' : item.kind === 'album' ? 'albums' : 'tracks'} release={item.kind === 'track' && item.artist && item.album ? { artist: item.artist, title: item.album } : undefined} />}
    <View style={styles.rowCopy}><Label numberOfLines={2} tone={selected ? 'accent' : 'primary'} style={styles.rowTitle}>{title}</Label>{artistTrackNumber ? null : <Label numberOfLines={2} tone="secondary" style={styles.subtitle}>{detail}</Label>}</View>
    {item.kind !== 'track' ? <Icon name="chevron" color={colors.secondary} size={20} /> : playing && !artistTrackNumber ? <Icon name="music" color={colors.accent} size={20} /> : <Label tone="secondary" style={styles.duration}>{durationLabel(item.durationMs === undefined ? undefined : item.durationMs / 1000)}</Label>}
  </MotionPressable>{item.kind === 'track' && onActions ? <IconButton name="more" label={`Actions for ${title}`} onPress={onActions} /> : item.kind === 'track' && onDownload ? <IconButton name="download" label={`Download ${title}`} disabled={downloading || !item.available} onPress={() => void onDownload(item.id)} /> : null}</View>;
});

const styles = StyleSheet.create({
  artistTrack: { minHeight: 50, borderRadius: 6, paddingHorizontal: 2 }, artistTrackMain: { minHeight: 50, paddingVertical: 6, gap: 8 }, trackNumber: { width: 30, alignItems: 'center' }, ordinal: { fontSize: 13, fontVariant: ['tabular-nums'] },
  resultCount: { fontSize: 13, lineHeight: 18, marginVertical: 6 },
  scopeTabs: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 20, marginBottom: 6, columnGap: 18 },
  scopeTab: { minHeight: 44, borderBottomWidth: 2, justifyContent: 'center', paddingHorizontal: 2 },
  saved: { marginHorizontal: 20, marginBottom: 12 }, menu: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24, gap: 16 },
  root: { flex: 1, minHeight: 0 }, heading: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 20, paddingVertical: 5 }, headingCopy: { flex: 1, minWidth: 0 }, detailTitle: { fontSize: 24, lineHeight: 30 }, subtitle: { fontSize: 13, lineHeight: 20, marginTop: 3 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 20, marginTop: 12, gap: 8, marginBottom: 10 }, tab: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 10 }, tabLabel: { fontSize: 14, fontWeight: '600' },
  gridRow: { gap: albumGridGap }, albumCard: { paddingBottom: 24 }, albumTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', marginTop: 10 }, albumArtist: { fontSize: 12, lineHeight: 18, marginTop: 4 }, albumDetail: { alignItems: 'center', gap: 20, paddingTop: 8, paddingBottom: 24 }, collectionFooter: { marginTop: 24 }, collectionTitle: { fontSize: 22, lineHeight: 28 }, searchGlyph: { marginLeft: 14 },
  search: { marginHorizontal: 20, marginBottom: 2, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center' }, searchInput: { flex: 1, minWidth: 0, minHeight: 50, paddingHorizontal: 12, fontSize: 16 }, searchButton: { minHeight: 48, paddingHorizontal: 12, justifyContent: 'center' }, artistAlbums: { minHeight: 48, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 2 }, notice: { marginHorizontal: 20, marginBottom: 12 },
  list: { paddingHorizontal: 20, paddingBottom: 20 }, row: { flexDirection: 'row', alignItems: 'center', minHeight: 84, paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 8 }, rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }, rowCopy: { flex: 1, minWidth: 0 }, rowTitle: { fontWeight: '600', fontSize: 15, lineHeight: 22 }, duration: { fontSize: 12, minWidth: 36, textAlign: 'right' },
  empty: { paddingHorizontal: 12, paddingVertical: 40, alignItems: 'center', gap: 18 }, emptyTitle: { fontSize: 25, lineHeight: 32, textAlign: 'center' }, centered: { textAlign: 'center' }, footer: { marginTop: 16, paddingVertical: 16 },
});
