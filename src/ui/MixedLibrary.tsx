import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { RecentListen } from '../listening/recent';
import { CatalogPager, type Album } from '../session/catalog';
import { trackItem } from '../session/client';
import { requestLibraryPage } from '../library/native';
import { type SpokenEntry } from '../session/spoken';
import { useSpokenShelf } from './use-spoken-shelf';
import { ActionButton, Artwork, Label, Notice, Title } from './components';
import { CrateArtwork, ListenArtwork, MediaRow, mediaLabel } from './ListeningShelf';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { SpokenArtwork } from './SpokenArtwork';
import { MotionPressable } from './Motion';
import { Icon } from './Icons';
import { useCadenceTheme } from './theme';
import { DeleteTrackAction, type MusicDeletion } from './DeleteTrackAction';

interface Row { key: string; title: string; detail: string; play: () => void; art: () => React.ReactNode; action: string; song?: RecentListen; book?: { id: string; title: string; artist?: string } }
interface Props {
  recents: readonly RecentListen[]; onRecent: (item: RecentListen) => void; onAlbum: (album: Album) => void;
  onSpoken: (entry: SpokenEntry) => void; onLiked?: () => void; request?: (path: string) => Promise<unknown>;
  capabilities: readonly string[]; online: boolean;
  musicDeletion?: MusicDeletion; bookDeletion?: MusicDeletion;
}

export function MixedLibrary({ recents, onRecent, onAlbum, onSpoken, onLiked, request, capabilities, online, musicDeletion, bookDeletion }: Props) {
  const { colors } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const coverSize = width < 340 || fontScale > 1.35 ? 60 : 82;
  const [order, setOrder] = useState<'Recently played' | 'Title'>('Recently played');
  const [sortOpen, setSortOpen] = useState(false);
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
  const spoken = online && capabilities.includes('spoken-collections');
  const books = useSpokenShelf('books', spoken, request);
  const shows = useSpokenShelf('shows', spoken, request);
  const feeds = useSpokenShelf('feeds', online && capabilities.includes('podcast-rss'), request);
  const shelves = [books, feeds, shows];
  const actions = useRef({ onRecent, onLiked, onAlbum, onSpoken });
  actions.current = { onRecent, onLiked, onAlbum, onSpoken };
  const hasLiked = !!onLiked;
  const [bookItems, feedItems, showItems] = [books.state.items, feeds.state.items, shows.state.items] as const;
  const songItems = songPage.items, albumItems = albumPage.items;
  const { byKey, rows } = useMemo(() => {
    const byKey = new Map<string, Row>();
    const add = (row: Row) => { if (!byKey.has(row.key)) byKey.set(row.key, row); };
    function addListen(item: RecentListen) {
      add({ key: item.mediaKind + item.id, title: item.title, detail: [mediaLabel[item.mediaKind], item.artist].filter(Boolean).join(' · '),
        song: item.mediaKind === 'music' ? item : undefined,
        book: item.mediaKind === 'audiobook' && item.progressKind === 'books' ? item : undefined,
        art: () => <ListenArtwork item={item} size={coverSize} />, action: item.mediaKind === 'music' ? 'Play' : 'Resume', play: () => actions.current.onRecent(item) });
    }
    recents.forEach(addListen);
    if (hasLiked) add({ key: 'liked', title: 'Liked Songs', detail: 'Playlist', play: () => actions.current.onLiked?.(), action: 'Open playlist', art: () => <CrateArtwork size={coverSize} /> });
    for (const entries of [bookItems, feedItems, showItems]) for (const entry of entries) {
      const book = entry.kind === 'book';
      add({ key: (book ? 'audiobook' : entry.kind) + entry.id, title: entry.title, detail: [book ? 'Audiobook' : 'Podcast', entry.author].filter(Boolean).join(' · '),
        book: book ? { id: entry.id, title: entry.title, artist: entry.author } : undefined,
        art: () => <SpokenArtwork title={entry.title} size={book ? Math.round(coverSize / 1.3) : coverSize} book={book} bookId={book ? entry.id : undefined} artworkRef={entry.artworkRef} />,
        action: book ? 'Open book' : 'Open show', play: () => actions.current.onSpoken(entry) });
    }
    for (const item of albumItems) if (item.kind === 'album' && item.available) add({ key: 'album' + item.id, title: item.title, detail: 'Album · ' + (item.artist || 'Various artists'),
      art: () => <Artwork title={item.title} size={coverSize} entityId={item.id} kind="albums" />, play: () => actions.current.onAlbum(item), action: 'Open album' });
    for (const item of songItems) if (item.kind === 'track' && item.available) addListen({ ...trackItem(item), positionSeconds: 0, playedAt: 0 });
    const rows = [...byKey.values()];
    if (order === 'Title') rows.sort((a, b) => a.title.localeCompare(b.title));
    return { byKey, rows };
  }, [recents, hasLiked, coverSize, bookItems, feedItems, showItems, songItems, albumItems, order]);
  const chosen = selected && byKey.get(selected);
  const selectedItem = chosen && (chosen.song ?? chosen.book);
  const deletion = chosen && (chosen.book ? bookDeletion : musicDeletion);
  const playChosen = chosen && <ActionButton label={chosen.action} onPress={() => { select(undefined); chosen.play(); }} />;
  const more = songPage.nextCursor || albumPage.nextCursor || shelves.some(shelf => shelf.state.next);
  const failed = songPage.error || albumPage.error || shelves.some(shelf => shelf.state.error);
  const busy = songPage.loadingMore || albumPage.loadingMore || shelves.some(shelf => shelf.state.loadingMore);
  function refresh() {
    if (online) {
      void songs.refresh().catch(() => {}); void albums.refresh().catch(() => {});
      for (const shelf of shelves) if (shelf.state.revision && shelf.state.error) void shelf.pager.refresh();
    }
  }
  return <View style={styles.root}>
    <MotionPressable accessibilityRole="button" accessibilityLabel={'Sort library: ' + order} onPress={() => setSortOpen(true)} style={styles.order}>
      <Label style={styles.sortText}>{order}</Label><Icon name="down" size={16} color={colors.text} />
    </MotionPressable>
    <FlatList data={rows} keyExtractor={row => row.key} contentContainerStyle={styles.list}
      renderItem={({ item }) => <MediaRow title={item.title} subtitle={item.detail} artwork={item.art()} onPress={item.play} onActions={() => select(item.key)} />}
      ListEmptyComponent={<Label tone="secondary">{online && (songPage.loading || books.state.loading) ? 'Loading library…' : 'Your listening and library items appear here.'}</Label>}
      ListFooterComponent={<>{!!failed && <Notice message="Some library items could not be loaded." actionLabel="Try again" action={refresh} />}
        {!!more && <ActionButton secondary label="Load more library items" disabled={busy} onPress={() => {
          void songs.loadMore().catch(() => {}); void albums.loadMore().catch(() => {}); for (const shelf of shelves) void shelf.pager.more();
        }} />}</>} />
    <GlassSheet visible={sortOpen || !!chosen} accessibilityLabel="Close library options" onRequestClose={() => { select(undefined); setSortOpen(false); }}>
      <SheetScrollView contentContainerStyle={styles.sheet}>{sortOpen ? <>
        <Title>Sort library</Title>{(['Recently played', 'Title'] as const).map(value => <ActionButton key={value} label={value} secondary={order !== value}
          onPress={() => { setOrder(value); setSortOpen(false); }} />)}
      </> : chosen ? <><Title>{chosen.title}</Title><Label tone="secondary">{chosen.detail}</Label>
        {online && deletion && selectedItem ? <DeleteTrackAction key={chosen.key} book={!!chosen.book} deletion={deletion} track={selectedItem}
          onDone={() => { select(current => current === chosen.key ? undefined : current); refresh(); }}>{playChosen}</DeleteTrackAction>
          : playChosen}</> : null}</SheetScrollView>
    </GlassSheet>
  </View>;
}
const styles = StyleSheet.create({
  root: { flex: 1 }, list: { paddingHorizontal: 20, paddingBottom: 20, gap: 5 }, order: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, minHeight: 44 },
  sortText: { fontSize: 14 }, sheet: { padding: 24, gap: 14 },
});
