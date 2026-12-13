import type { IntelligenceApi } from '../session/intelligence';
import { DuplicateLibrary, RecordingComparison } from './CadenceIntelligence';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { FlatList } from './DockScroll';
import type { RecentListen } from '../listening/recent';
import { CatalogPager, type Album } from '../session/catalog';
import { trackItem } from '../session/client';
import { recentlyAddedAlbums, requestLibraryPage } from '../library/native';
import { type SpokenEntry } from '../session/spoken';
import { useSpokenShelf } from './use-spoken-shelf';
import { ActionButton, Artwork, Label, Notice, Title } from './components';
import { CrateArtwork, ListenArtwork, MediaRow, mediaLabel } from './ListeningShelf';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { SpokenArtwork } from './SpokenArtwork';
import { MotionPressable } from './Motion';
import { MediaRowsSkeleton } from './LoadingSkeleton';
import { Icon } from './Icons';
import { useCadenceTheme } from './theme';
import { DeleteTrackAction, type MusicDeletion } from './DeleteTrackAction';

interface Row { key: string; title: string; detail: string; play: () => void; art: () => React.ReactNode; action: string; song?: RecentListen; book?: { id: string; title: string; artist?: string } }
const rowKey = (row: Row) => row.key;
const LibraryRow = memo(function LibraryRow({ row, select }: { row: Row; select: (key: string) => void }) {
  return <MediaRow title={row.title} subtitle={row.detail} artwork={row.art()} onPress={row.play} onActions={() => select(row.key)} />;
});
const SongRow = memo(function SongRow({ row, selected, playing, select }: {
  row: Row; selected: boolean; playing: boolean; select: (key:string) => void;
}) {
  const { colors } = useCadenceTheme();
  const song = row.song!;
  return <View style={styles.song}>
    <MotionPressable accessibilityRole="button" accessibilityLabel={['Play ' + song.title,song.artist].filter(Boolean).join(', ')}
      accessibilityState={{selected}} onPress={row.play} style={styles.main}>
      <ListenArtwork item={song} size={53} />
      <View style={styles.copy}>
        <Label numberOfLines={1} tone={selected ? 'accent' : 'primary'} style={styles.songTitle}>{song.title}</Label>
        {song.artist ? <Label numberOfLines={1} tone="secondary" style={styles.artist}>{song.artist}</Label> : null}
      </View>
      {selected && playing && <View style={styles.levels}>
        {[4,12,17,8,13,4].map((height,i) => <View key={i} style={{width:1.6,height,borderRadius:1,backgroundColor:colors.accent}} />)}
      </View>}
    </MotionPressable>
    <MotionPressable accessibilityRole="button" accessibilityLabel={'More options for ' + song.title}
      onPress={() => select(row.key)} style={styles.more}><Icon name="more" size={22} color={colors.text} /></MotionPressable>
  </View>;
});

interface Props {
  showAll: boolean; setShowAll: (all:boolean) => void;
  currentId?: string; playing: boolean; onBrowseMusic: () => void;
  active: boolean; revision?: number;
  recents: readonly RecentListen[]; onRecent: (item: RecentListen) => void; onAlbum: (album: Album) => void;
  onSpoken: (entry: SpokenEntry) => void; onLiked?: () => void; request?: (path: string) => Promise<unknown>;
  capabilities: readonly string[]; online: boolean;
  intelligence?: IntelligenceApi;
  musicDeletion?: MusicDeletion; bookDeletion?: MusicDeletion;
}

export function MixedLibrary({ revision, showAll, setShowAll, currentId, playing, onBrowseMusic, active, recents, onRecent, onAlbum, onSpoken, onLiked, request, capabilities, online, musicDeletion, bookDeletion, intelligence }: Props) {
  const { colors } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const coverSize = width < 340 || fontScale > 1.35 ? 60 : 82;
  const [order, setOrder] = useState<'Recently played' | 'Title'>('Recently played');
  const [recentAlbums,setRecentAlbums] = useState<Album[]>([]);
  const [sortOpen, setSortOpen] = useState(false);
  const [duplicates, setDuplicates] = useState(false);
  const [selected, select] = useState<string>();
  const [songs] = useState(() => new CatalogPager(requestLibraryPage));
  const [albums] = useState(() => new CatalogPager(requestLibraryPage));
  const songPage = useSyncExternalStore(songs.subscribe, songs.getSnapshot);
  const albumPage = useSyncExternalStore(albums.subscribe, albums.getSnapshot);
  useEffect(() => {
    if (online) {
      void songs.select({ kind: 'tracks', query: '' }).catch(() => {});
      void albums.select({ kind: 'albums' }).catch(() => {});
    }
    return () => { songs.clear(); albums.clear(); };
  }, [songs, albums, online]);
  useEffect(() => {
    if (!online) { setRecentAlbums([]); return; }
    let live = true;
    void recentlyAddedAlbums().then(items => { if (live) setRecentAlbums(items); }).catch(() => {});
    return () => { live = false; };
  }, [online,active,songPage.items]);
  const [visitedAll, setVisitedAll] = useState(showAll);
  useEffect(() => { if (showAll) setVisitedAll(true); }, [showAll]);
  const includeSpoken = online && (showAll || visitedAll);
  const spoken = includeSpoken && capabilities.includes('spoken-collections');
  const books = useSpokenShelf('books', spoken, request);
  const shows = useSpokenShelf('shows', spoken, request);
  const rss = includeSpoken && capabilities.includes('podcast-rss');
  const feeds = useSpokenShelf('feeds', rss, request);
  const shelves = [books, feeds, shows];
  const lastVisit = useRef(Date.now()), loadedRevision = useRef(revision);
  useEffect(() => {
    if (!online || !active) return;
    if (loadedRevision.current !== revision || Date.now() - lastVisit.current >= 30_000) {
      loadedRevision.current = revision;
      void songs.refresh().catch(() => {}); void albums.refresh().catch(() => {});
      if (spoken) { void books.pager.refresh(); void shows.pager.refresh(); }
      if (rss) void feeds.pager.refresh();
    }
    lastVisit.current = Date.now();
  }, [active, online, spoken, songs, albums, books.pager, shows.pager, feeds.pager, rss, revision]);
  const actions = useRef({ onRecent, onLiked, onAlbum, onSpoken });
  actions.current = { onRecent, onLiked, onAlbum, onSpoken };
  const hasLiked = !!onLiked;
  const [bookItems, feedItems, showItems] = [books.state.items, feeds.state.items, shows.state.items] as const;
  const songItems = songPage.items, albumItems = albumPage.items;
  // The five shelves arrive independently. Preserve the identity of unchanged rows
  // so adding albums, for example, does not remount or redraw visible recent jackets.
  const listenRow = useCallback((item: RecentListen): Row => ({
    key: item.mediaKind + item.id, title: item.title, detail: [mediaLabel[item.mediaKind], item.artist].filter(Boolean).join(' · '),
    song: item.mediaKind === 'music' ? item : undefined,
    book: item.mediaKind === 'audiobook' && item.progressKind === 'books' ? item : undefined,
    art: () => <ListenArtwork item={item} size={coverSize} />, action: item.mediaKind === 'music' ? 'Play' : 'Resume',
    play: () => actions.current.onRecent(item),
  }), [coverSize]);
  const recentRows = useMemo(() => recents.map(listenRow), [recents, listenRow]);
  const liked = useMemo<Row[]>(() => hasLiked ? [{ key: 'liked', title: 'Liked Songs', detail: 'Playlist',
    play: () => actions.current.onLiked?.(), action: 'Open playlist', art: () => <CrateArtwork size={coverSize} /> }] : [], [hasLiked, coverSize]);
  const spokenRows = useMemo(() => [...bookItems, ...feedItems, ...showItems].map((entry): Row => {
    const book = entry.kind === 'book';
    return { key: (book ? 'audiobook' : entry.kind) + entry.id, title: entry.title, detail: [book ? 'Audiobook' : 'Podcast', entry.author].filter(Boolean).join(' · '),
      book: book ? { id: entry.id, title: entry.title, artist: entry.author } : undefined,
      art: () => <SpokenArtwork title={entry.title} size={book ? Math.round(coverSize / 1.3) : coverSize} book={book} bookId={book ? entry.id : undefined} artworkRef={entry.artworkRef} />,
      action: book ? 'Open book' : 'Open show', play: () => actions.current.onSpoken(entry) };
  }), [bookItems, feedItems, showItems, coverSize]);
  const albumRows = useMemo(() => albumItems.flatMap((item): Row[] => item.kind === 'album' && item.available ? [{
    key: 'album' + item.id, title: item.title, detail: 'Album · ' + (item.artist || 'Various artists'),
    art: () => <Artwork title={item.title} size={coverSize} entityId={item.id} kind="albums" />,
    play: () => actions.current.onAlbum(item), action: 'Open album',
  }] : []), [albumItems, coverSize]);
  const songRows = useMemo(() => songItems.flatMap(item => item.kind === 'track' && item.available
    ? [listenRow({ ...trackItem(item), positionSeconds: 0, playedAt: 0 })] : []), [songItems, listenRow]);
  const byKey = useMemo(() => {
    const map = new Map<string, Row>();
    for (const shelf of [recentRows, liked, spokenRows, albumRows, songRows])
      for (const row of shelf) if (!map.has(row.key)) map.set(row.key, row);
    return map;
  }, [recentRows, liked, spokenRows, albumRows, songRows]);
  const rows = useMemo(() => {
    const list = [...byKey.values()].filter(row => showAll || row.song);
    return order === 'Title' ? list.sort((a, b) => a.title.localeCompare(b.title)) : list;
  }, [byKey, order, showAll]);
  const renderRow = useCallback(({ item }: { item: Row }) => showAll
    ? <View style={styles.media}><LibraryRow row={item} select={select} /></View>
    : <SongRow row={item} selected={item.song?.id === currentId} playing={playing} select={select} />, [currentId, playing, showAll]);
  const rack = recentAlbums.length ? recentAlbums : albumItems.filter((a): a is Album => a.kind === 'album' && a.available).slice(0,16);
  const chosen = selected && byKey.get(selected);
  const selectedItem = chosen && (chosen.song ?? chosen.book);
  const deletion = chosen && (chosen.book ? bookDeletion : musicDeletion);
  const playChosen = chosen && <>
    <ActionButton label={chosen.action} onPress={() => { select(undefined); chosen.play(); }} />
    {intelligence && chosen.song &&
      <RecordingComparison key={chosen.song.id} api={intelligence} kind="track" id={chosen.song.id} />}
  </>;
  const more = songPage.nextCursor || (showAll && (albumPage.nextCursor || shelves.some(shelf => shelf.state.next)));
  const failed = songPage.error || albumPage.error || (showAll && shelves.some(shelf => shelf.state.error));
  const busy = songPage.loadingMore || albumPage.loadingMore || shelves.some(shelf => shelf.state.loadingMore);
  const pullPending = useRef(false);
  const [pulling, setPulling] = useState(false);
  async function refresh() {
    if (!online || !active || pullPending.current) return;
    pullPending.current = true; setPulling(true);
    try {
      await Promise.allSettled([songs.refresh(), albums.refresh(), ...(showAll && spoken ? [books.pager.refresh(), shows.pager.refresh()] : []),
        ...(showAll && rss ? [feeds.pager.refresh()] : [])]);
    } finally { pullPending.current = false; setPulling(false); }
  }
  return <View style={styles.root}>
    <FlatList refreshing={pulling} onRefresh={online ? refresh : undefined} data={rows} keyExtractor={rowKey} contentContainerStyle={showAll ? styles.list : styles.music}
      ListHeaderComponent={<>
        {!showAll && !!rack.length && <>
          <MotionPressable accessibilityRole="button" accessibilityLabel="Browse all albums" style={styles.shelf} onPress={onBrowseMusic}>
            <Title style={styles.heading}>{recentAlbums.length ? 'Recently added' : 'Albums'}</Title>
            <Icon name="chevron" size={18} color={colors.text} />
          </MotionPressable>
          <FlatList horizontal showsHorizontalScrollIndicator={false} data={rack} keyExtractor={album => album.id}
            initialNumToRender={5} windowSize={3} contentContainerStyle={styles.rack} renderItem={({item:album}) =>
              <MotionPressable accessibilityRole="button" accessibilityLabel={'Open album ' + album.title} style={styles.tile} onPress={() => onAlbum(album)}>
                <Artwork size={148} title={album.title} entityId={album.id} kind="albums" style={styles.cover} />
                <Label numberOfLines={1} style={styles.albumTitle}>{album.title}</Label>
                <Label numberOfLines={1} tone="secondary" style={styles.albumArtist}>{album.artist || 'Various artists'}</Label>
              </MotionPressable>} />
        </>}
        <MotionPressable accessibilityRole="button" accessibilityLabel={'Sort library: ' + order} accessibilityActions={online ? [{name:'refresh',label:'Refresh library'}] : undefined}
          onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') void refresh(); }} onPress={() => setSortOpen(true)} style={styles.order}>
          <Title style={styles.heading}>{showAll ? 'All media' : 'Songs'}</Title>
          <View style={styles.sortIcon}>{[18,12,6].map(width => <View key={width} style={{width,height:1.7,borderRadius:1,backgroundColor:colors.text}} />)}</View>
        </MotionPressable>
      </>}
      renderItem={renderRow} initialNumToRender={8} maxToRenderPerBatch={4} windowSize={5}
      ListEmptyComponent={online && !songPage.error && (songPage.loading || !songPage.revision || showAll && shelves.some(shelf => shelf.state.loading))
        ? <View style={styles.media}><MediaRowsSkeleton label="Loading your library" /></View> : <Label tone="secondary" style={styles.media}>Your listening and library items appear here.</Label>}
      ListFooterComponent={<View style={styles.footer}>{!showAll && <>
        {onLiked && <ActionButton secondary label="Liked Songs" icon="heart" onPress={onLiked} />}
        <ActionButton secondary label="Browse albums, artists and songs" onPress={onBrowseMusic} />
        <ActionButton secondary label="All media" onPress={() => setShowAll(true)} />
      </>}{!!failed && <Notice message="Some library items could not be loaded." actionLabel="Try again" action={refresh} />}
        {!!more && <ActionButton secondary label="Load more library items" disabled={busy} onPress={() => {
          void songs.loadMore().catch(() => {});
          if (showAll) { void albums.loadMore().catch(() => {}); for (const shelf of shelves) void shelf.pager.more(); }
        }} />}</View>} />
    <GlassSheet visible={sortOpen || !!chosen} accessibilityLabel="Close library options" onBack={duplicates ? () => setDuplicates(false) : undefined}
      onRequestClose={() => { select(undefined); setSortOpen(false); setDuplicates(false); }}>
      {sortOpen && duplicates && intelligence ? <DuplicateLibrary api={intelligence} back={() => setDuplicates(false)} />
        : <SheetScrollView contentContainerStyle={styles.sheet}>{sortOpen ? <>
        <Title>Sort library</Title>
        <ActionButton label={showAll ? 'Show songs' : 'All media'} secondary onPress={() => { setShowAll(!showAll); setSortOpen(false); }} />
        {intelligence && <ActionButton label="Possible duplicates" secondary icon="library" onPress={() => setDuplicates(true)} />}
        {onLiked && <ActionButton label="Liked Songs" secondary icon="heart" onPress={() => { setSortOpen(false); onLiked(); }} />}
        {(['Recently played', 'Title'] as const).map(value => <ActionButton key={value} label={value} secondary={order !== value}
          onPress={() => { setOrder(value); setSortOpen(false); }} />)}
      </> : chosen ? <><Title>{chosen.title}</Title><Label tone="secondary">{chosen.detail}</Label>
        {online && deletion && selectedItem ? <DeleteTrackAction key={chosen.key} book={!!chosen.book} deletion={deletion} track={selectedItem}
          onDone={() => { select(current => current === chosen.key ? undefined : current); refresh(); }}>{playChosen}</DeleteTrackAction>
          : playChosen}</> : null}</SheetScrollView>}
    </GlassSheet>
  </View>;
}
const styles = StyleSheet.create({
  root: { flex:1 }, media:{paddingHorizontal:20}, list: { paddingBottom:20,gap:5 }, music:{paddingBottom:20},
  sheet: { padding:24, gap:14 }, footer:{padding:20,gap:10}, heading:{fontSize:22,lineHeight:30,fontWeight:'700',letterSpacing:-.38},
  shelf:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginHorizontal:20,marginTop:21,minHeight:44},
  rack:{paddingHorizontal:20,gap:14,paddingTop:8}, tile:{width:148}, cover:{borderRadius:16},
  albumTitle:{fontSize:15,lineHeight:22,fontWeight:'600',marginTop:7}, albumArtist:{fontSize:13,lineHeight:19},
  order:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginHorizontal:20,marginTop:18,minHeight:48},
  sortIcon:{alignItems:'center',gap:4,width:20},song:{flexDirection:'row',alignItems:'center',paddingLeft:20,paddingRight:6,minHeight:75},
  main:{flex:1,flexDirection:'row',alignItems:'center',gap:14,paddingVertical:10},copy:{flex:1,gap:3},
  songTitle:{fontSize:16,lineHeight:22,fontWeight:'600',letterSpacing:.05},artist:{fontSize:14,lineHeight:19},
  levels:{flexDirection:'row',alignItems:'center',gap:1.6},more:{width:48,minHeight:52,alignItems:'center',justifyContent:'center'},
});
