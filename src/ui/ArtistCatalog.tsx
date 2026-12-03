import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { artistReleases, artistSongs, searchArtists } from '../metadata/native';
import { songReleaseKey, type ArtistCandidate, type SongRelease } from '../metadata/provider';
import { ActionButton, CollectionLink, Label, Notice, Title } from './components';
import { MotionPressable } from './Motion';
import { ArtistAlbumTile } from './ArtistAlbumTile';
import { artistAlbumLayout, albumGridGap } from './layout';
import { DiscoveryArtwork } from './ArtistProfile';
import { IconButton } from './components';
import { useCadenceTheme } from './theme';
import { providerDiscography, type CatalogRow } from '../music-requests/catalog-review';
import { SelectedReleases } from './SelectedReleases';
import { isAlbumProvider, type AlbumProvider, type MusicRequestActions } from '../music-requests/types';

export interface ArtistRoute { name: string; exact?: ArtistCandidate }

type Section = 'Releases' | 'Songs';
export function ArtistCatalog({ route, onClose, renderRelease, actions, onRequests, onBrowsePublic }: {
  route: ArtistRoute; onClose: () => void; renderRelease: (row: SongRelease) => React.ReactElement;
  actions: MusicRequestActions; onRequests: () => void; onBrowsePublic?: () => void;
}) {
  const [artist, setArtist] = useState(route.exact);
  const [section, setSection] = useState<Section>('Releases');
  const [detail, setDetail] = useState<SongRelease>();
  const [picking, setPicking] = useState(false), [review, setReview] = useState(false);
  const [selection, setSelection] = useState<SongRelease[]>([]);
  const { colors } = useCadenceTheme();
  const back = () => {
    if (artist && !route.exact) { setArtist(undefined); setSection('Releases'); setPicking(false); setSelection([]); }
    else onClose();
  };
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (review) setReview(false);
      else if (detail) setDetail(undefined);
      else if (picking) { setPicking(false); setSelection([]); }
      else back();
      return true;
    });
    return () => listener.remove();
  }, [review, detail, picking, artist, route.exact, onClose]);
  if (review) return <SelectedReleases releases={selection} actions={actions} onBack={() => setReview(false)} onRequests={onRequests} />;
  if (detail) return <View style={styles.detail}>
    <ActionButton secondary icon="back" label={'Back to ' + artist?.name} onPress={() => setDetail(undefined)} />
    {renderRelease(detail)}
  </View>;
  const header = <View style={styles.header}>
    <View style={styles.heading}><IconButton label={artist && !route.exact ? 'Back to artists' : 'Back to search'} name="back" onPress={back} />
      <View style={styles.detail}><Title>{artist?.name ?? 'Artists'}</Title>{artist?.detail ? <Label tone="secondary">{artist.detail}</Label> : null}</View></View>
    {artist ? <View style={styles.tabs}>{(['Releases', 'Songs'] as const).map(value => <MotionPressable key={value}
      accessibilityRole="tab" accessibilityState={{ selected: value === section }} onPress={() => setSection(value)}
      style={[styles.tab, { borderBottomColor: value === section ? colors.accent : colors.border }]}>
      <Label tone={value === section ? 'accent' : 'secondary'}>{value}</Label></MotionPressable>)}</View> : null}
    {artist ? <ActionButton secondary label={picking ? 'Cancel selection' : 'Select releases'} onPress={() => {
      setPicking(!picking); setSelection([]);
    }} /> : null}
    {picking && selection.length ? <ActionButton label={'Review selected releases (' + selection.length + ')'} onPress={() => setReview(true)} /> : null}
    {artist && section === 'Songs' ? <Label tone="secondary">Choose a song to review the release it appears on.</Label> : null}
  </View>;
  return <CatalogList key={JSON.stringify([route.name, artist?.id, section])} name={route.name} actions={actions} artist={artist} section={section}
    header={header} onBrowsePublic={onBrowsePublic} selection={picking ? selection : undefined} onPick={row => {
      if (row.artist) setArtist(row.artist);
      else if (row.release) {
        const release = row.release;
        if (picking) setSelection(previous => previous.some(item => item.groupId === release.groupId)
          ? previous.filter(item => item.groupId !== release.groupId) : [...previous, release]);
        else setDetail(release);
      }
    }} />;
}
async function loadResults(name: string, artist: ArtistCandidate | undefined, section: Section, offset: number) {
  if (!artist) {
    const page = await searchArtists(name, offset);
    return { next: page.nextOffset, items: page.items.map(row => ({ id: row.id, title: row.name, detail: row.detail || 'Artist', artist: row })) };
  }
  if (section === 'Songs') {
    const page = await artistSongs(artist, offset);
    return { next: page.nextOffset, items: page.items.map(row => ({ id: songReleaseKey(row), title: row.song,
      detail: [row.album, row.year].filter(Boolean).join(' · '), release: row })) };
  }
  const page = await artistReleases(artist, offset);
  return { next: page.nextOffset, items: page.items.map(row => ({ id: row.groupId, title: row.album,
    detail: [row.type, row.year].filter(Boolean).join(' · '), release: row })) };
}
function CatalogList({ name, artist, actions, section, header, selection, onPick, onBrowsePublic }: {
  name: string; artist?: ArtistCandidate; actions: MusicRequestActions; section: Section; header: React.ReactElement; selection?: SongRelease[]; onPick: (row: CatalogRow) => void; onBrowsePublic?: () => void;
}) {
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed' | 'end'>('idle');
  const fromProvider = useRef<AlbumProvider | undefined>(undefined);
  const cursor = useRef<number | undefined>(0), pending = useRef(false), generation = useRef(0);
  const { colors } = useCadenceTheme();
  async function load() {
    if (pending.current || cursor.current === undefined) return;
    const ticket = ++generation.current;
    pending.current = true; setStatus('loading');
    try {
      const offset = cursor.current;
      let page: {items: CatalogRow[]; next?: number};
      if (fromProvider.current) page = await providerDiscography(actions, name, artist, offset, fromProvider.current);
      else {
        try { page = await loadResults(name, artist, section, offset); }
        catch (error) {
          if (ticket !== generation.current || offset !== 0 || section === 'Songs' || !actions.enabled) throw error;
          const options = await actions.options();
          const provider = options.providers.map(p => p.id).find(isAlbumProvider);
          if (ticket !== generation.current || !options.allowed || !provider) throw error;
          page = await providerDiscography(actions, name, artist, 0, provider);
          if (ticket === generation.current) fromProvider.current = provider;
        }
      }
      if (ticket !== generation.current) return;
      cursor.current = page.next;
      setRows(previous => [...new Map<string, CatalogRow>([...previous, ...page.items].map(row => [row.id, row])).values()]);
      setStatus(page.next === undefined ? 'end' : 'idle');
    } catch { if (ticket === generation.current) setStatus('failed'); }
    finally { if (ticket === generation.current) pending.current = false; }
  }
  useEffect(() => {
    void load();
    return () => { generation.current++; pending.current = false; };
  }, []);
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [paneWidth, setPaneWidth] = useState(windowWidth);
  const grid = artist && section === 'Releases' ? artistAlbumLayout(paneWidth, fontScale) : undefined;
  return <FlatList key={grid?.columns ?? 1} onLayout={e => setPaneWidth(e.nativeEvent.layout.width)}
    numColumns={grid?.columns ?? 1} columnWrapperStyle={grid && grid.columns > 1 ? styles.gridRow : undefined} data={rows} keyExtractor={row => row.id} ListHeaderComponent={header}
    keyboardShouldPersistTaps="handled" onEndReachedThreshold={0.4} onEndReached={() => { if (status === 'idle') void load(); }}
    contentContainerStyle={styles.list} renderItem={({ item }) => grid && item.release ? <ArtistAlbumTile title={item.title} detail={item.detail} size={grid.size} onPress={() => onPick(item)}
      checked={selection?.some(row => row.groupId === item.release!.groupId)}>
      <DiscoveryArtwork id={item.release.groupId} title={item.title} size={grid.size} />
    </ArtistAlbumTile> : selection && item.release ?
      <MotionPressable accessibilityRole="checkbox" accessibilityState={{ checked: selection.some(row => row.groupId === item.release!.groupId) }}
        onPress={() => onPick(item)} style={styles.option}><Label tone="accent">{selection.some(row => row.groupId === item.release!.groupId) ? '☑' : '☐'}</Label>
        <View style={styles.detail}><Label>{item.title}</Label><Label tone="secondary">{item.detail}</Label></View></MotionPressable> :
      <CollectionLink icon="music" title={item.title}
      detail={item.detail} onPress={() => onPick(item)} />}
    ListEmptyComponent={status === 'end' ? <Label tone="secondary">No matching {artist ? section.toLowerCase() : 'artists'} in {fromProvider.current ? 'your server catalog' : 'MusicBrainz'}.</Label> : undefined}
    ListFooterComponent={status === 'loading' ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading results" /> :
      status === 'failed' ? <View style={styles.header}>
        <Notice error message="Couldn’t load this discography." actionLabel="Retry" action={() => void load()} />
        {onBrowsePublic && <ActionButton secondary label="Browse the public catalog" onPress={onBrowsePublic} />}
      </View> :
      status === 'idle' ? <ActionButton secondary label="More results" onPress={() => void load()} /> : undefined} />;
}
const styles = StyleSheet.create({
  gridRow: { gap: albumGridGap }, heading: {flexDirection:'row',gap:8,alignItems:'center'}, detail: { flex: 1 }, option: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8 },
  list: { paddingHorizontal: 20, paddingVertical: 12, gap: 6 }, header: { gap: 12 },
  tabs: { flexDirection: 'row', gap: 12 }, tab: { justifyContent: 'center', minHeight: 48, paddingHorizontal: 12, borderBottomWidth: 2 },
});
