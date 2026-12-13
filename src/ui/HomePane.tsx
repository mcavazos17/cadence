import React, { useState } from 'react';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ScrollView } from './DockScroll';
import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';
import type { Album } from '../session/catalog';
import type { RecentListen } from '../listening/recent';
import { ListenArtwork, MediaRow, ResumeSpotlight, mediaLabel, crate } from './ListeningShelf';
import type { CoverOrigin } from './BookCoverRoute';
import { glassMaterial } from './glass';
import { rediscoveryTitle } from './spotify-history-label';
import { ActionButton, Artwork, CollectionLink, Label, SectionHeading, Title } from './components';
import { MotionPressable } from './Motion';
import { SkeletonBlock, SkeletonGroup } from './LoadingSkeleton';
import { type IconName } from './Icons';
import { useCadenceTheme } from './theme';

export type LibraryKind = 'music' | 'books' | 'podcasts';
export const mediaSections: readonly { kind: LibraryKind; label: string; icon: IconName }[] = [
  { kind: 'music', label: 'Music', icon: 'music' },
  { kind: 'podcasts', label: 'Podcasts', icon: 'podcast' },
  { kind: 'books', label: 'Audiobooks', icon: 'book' },
];

export function MediaSegments({ value, onChange }: { value: LibraryKind; onChange: (kind: LibraryKind) => void }) {
  const { colors } = useCadenceTheme();
  return <View accessibilityRole="tablist" style={[styles.segments, { borderBottomColor: colors.border }]}>{mediaSections.map(item => <MotionPressable key={item.kind} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: value === item.kind }} onPress={() => onChange(item.kind)} style={[styles.segment, { borderBottomColor: value === item.kind ? colors.accent : 'transparent' }]}><Label tone={value === item.kind ? 'accent' : 'secondary'} style={[styles.segmentLabel, value === item.kind && styles.selected]}>{item.label}</Label></MotionPressable>)}</View>;
}

const artSize = 148;
const shelfGap = 16;
const cardHeight = (fontScale: number) => artSize + 10 + Math.ceil((21 * 2 + 19) * fontScale) + 2;

function ShelfShapes({ heading = false }: { heading?: boolean }) {
  const { width, fontScale } = useWindowDimensions();
  const count = Math.min(8, Math.max(1, Math.ceil((width - 36) / (artSize + shelfGap))));
  return <>
    {heading && <View style={[styles.headingShape, { height: Math.ceil(28 * fontScale) }]}>
      <SkeletonBlock style={styles.headingLine} />
    </View>}
    <View style={[styles.shelf, styles.shapeRow]}>
      {Array.from({ length: count }, (_, index) => <View key={index} style={[styles.shelfItem, { minHeight: cardHeight(fontScale) }]}>
        <SkeletonBlock style={styles.artShape} />
        <SkeletonBlock style={styles.trackLine} />
        <SkeletonBlock style={styles.artistLine} />
      </View>)}
    </View>
  </>;
}

/** Reserve the returning listener's Music layout while restoring the device session. */
export function MusicStartupSkeleton() {
  return <View style={[styles.content, styles.startup]}>
    <SkeletonGroup label="Loading home">
      <Title style={styles.pageTitle}>Home</Title>
      <SkeletonBlock style={styles.headingLine} />
      <SkeletonBlock style={[styles.heroShape, { marginTop: 12 }]} />
      <View style={styles.section}><ShelfShapes heading /></View>
    </SkeletonGroup>
  </View>;
}

export function HomePane({ tracks, albums = [], recentListens = [], onOpenBook, onPlayRecent, onShowRecent, onSaveTrack, recentLoading, albumsLoading, loading, onLibrary, onPlayTrack, onOpenAlbum, onDownloads, onSaved, onDiscovery, onLikedSongs, onRediscovery, onTimedMix }: {
  onSaveTrack?: (id: string) => void; onShowRecent?: () => void; recentLoading?: boolean; albumsLoading?: boolean;
  onOpenBook?: (source: CoverOrigin) => void; recentListens?: readonly RecentListen[]; onPlayRecent?: (item: RecentListen) => void;
  tracks: readonly QueueItem[]; albums?: readonly Album[]; loading: boolean; snapshot: PlaybackSnapshot;
  onLibrary: (kind: LibraryKind) => void; onPlayTrack: (id: string) => void;
  onOpenAlbum?: (album: Album) => void;
  onTimedMix?: () => void;
  onOpenPlayer?: () => void; onToggle: () => void; onDownloads?: () => void; onSaved?: () => void; onDiscovery?: () => void; onLikedSongs?: () => void; onRediscovery?: () => void;
}) {
  const { colors, appearance, solidSurfaces } = useCadenceTheme();
  const glass = glassMaterial(colors, appearance, solidSurfaces);
  const { fontScale } = useWindowDimensions();
  const shelfCard = [styles.shelfItem, { minHeight: cardHeight(fontScale) }];
  const [menuKey, setMenuKey] = useState<string>();
  const menuItem = recentListens.find(item => item.mediaKind + item.id === menuKey);
  const shelfAlbums = albums.slice(0, 8);
  // History owns this slot when present. During its first read, an album response may arrive first.
  const waitingForHistory = recentLoading && !!onPlayRecent;
  const waitingForShelf = waitingForHistory || (albumsLoading && !!onOpenAlbum);
  const preview = tracks.slice(0, 8);
  const trackCards = (songs: readonly QueueItem[], play: (id: string) => void) => songs.map(item => <MotionPressable key={item.id} accessibilityRole="button" accessibilityLabel={`Play ${item.title}${item.artist ? `, ${item.artist}` : ''}`} onPress={() => play(item.id)} style={shelfCard}><Artwork size={artSize} title={item.title} uri={item.artworkUri} entityId={item.id} release={item.artist && item.albumTitle ? { artist: item.artist, title: item.albumTitle } : undefined} /><Label numberOfLines={2} style={styles.shelfTitle}>{item.title}</Label>{item.artist ? <Label numberOfLines={1} tone="secondary" style={styles.byline}>{item.artist}</Label> : null}</MotionPressable>);
  return <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
    {(!recentListens.length || recentListens[0]?.mediaKind === 'audiobook') && <Title style={styles.pageTitle}>Home</Title>}
    {recentListens.length > 0 && onPlayRecent ? <View>
      <ResumeSpotlight key={recentListens[0]!.mediaKind + recentListens[0]!.id} item={recentListens[0]!} onShowRecent={recentListens.length > 3 ? onShowRecent : undefined} onOpenBook={onOpenBook} onPlay={() => onPlayRecent(recentListens[0]!)} />
      {recentListens.length > 1 && <View style={[glass.panel, styles.recentRows]}>
        {recentListens.slice(1, 3).map(item => <MediaRow key={item.mediaKind + item.id} title={item.title}
          subtitle={item.artist || mediaLabel[item.mediaKind]} detail={item.artist ? mediaLabel[item.mediaKind] : undefined}
          showPlay onActions={() => setMenuKey(item.mediaKind + item.id)}
          artwork={<ListenArtwork item={item} size={57} />} onPress={() => onPlayRecent(item)} />)}
      </View>}
    </View> : !waitingForHistory && shelfAlbums.length > 0 && onOpenAlbum ? <View style={styles.section}>
      <SectionHeading title="Your albums" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>{shelfAlbums.map(album => <MotionPressable key={album.id} accessibilityRole="button" accessibilityLabel={`Open album ${album.title}`} onPress={() => onOpenAlbum(album)} style={shelfCard}><Artwork size={artSize} title={album.title} entityId={album.id} kind="albums" release={album.artist ? { artist: album.artist, title: album.title } : undefined} /><Label numberOfLines={2} style={styles.shelfTitle}>{album.title}</Label><Label numberOfLines={1} tone="secondary" style={styles.byline}>{album.artist || `${album.trackCount} songs`}</Label></MotionPressable>)}</ScrollView>
    </View> : waitingForShelf ? <SkeletonGroup label="Loading recently played"><SkeletonBlock style={styles.heroShape} /></SkeletonGroup> : null}
    {(onDiscovery || onRediscovery || onLikedSongs) && <View style={styles.section}><SectionHeading title="Weekly mix" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mixShelf}>
        {[{ title: 'Monday Mix', cover: require('../../assets/weekly-session.jpg'), open: onDiscovery },
          { title: rediscoveryTitle, cover: require('../../assets/rediscovery-coast.jpg'), open: onRediscovery },
          { title: 'Liked Songs', cover: crate, open: onLikedSongs }].map(tile => tile.open && <MotionPressable
          key={tile.title} accessibilityRole="button" accessibilityLabel={'Open ' + tile.title} onPress={tile.open} style={styles.mixTile}>
          <Image source={tile.cover} style={styles.mixCover} /><Label numberOfLines={2} style={styles.shelfTitle}>{tile.title}</Label>
        </MotionPressable>)}
      </ScrollView></View>}
    {onTimedMix && <View style={[glass.panel, styles.libraryLink]}><CollectionLink icon="shuffle" title="I have 23 minutes" detail="Pick a listening time for a mix of whole songs" onPress={onTimedMix} /></View>}
    <View style={[glass.panel, styles.libraryLink]}><CollectionLink icon="library" title="Your library" detail="Albums, artists and songs" onPress={() => onLibrary('music')} /></View>
    <View style={styles.section}>
      <SectionHeading title="From your library" action="Browse" onAction={() => onLibrary('music')} />
      {preview.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
        {trackCards(preview, onPlayTrack)}
      </ScrollView> : loading ? <SkeletonGroup label="Loading library songs"><ShelfShapes /></SkeletonGroup> : <View style={styles.start}><Label tone="secondary">Find an album, settle into a book, or catch up with a podcast.</Label><ActionButton secondary label="Open your library" icon="library" onPress={() => onLibrary('music')} /></View>}
    </View>
    {onDownloads || onSaved ? <View style={styles.section}><SectionHeading title="Your collection" />{onSaved ? <CollectionLink icon="heart" title="Favorites & playlists" detail="Saved tracks and playlists" onPress={onSaved} /> : null}{onDownloads ? <CollectionLink icon="download" title="Downloads" detail="Saved audio, ready when you’re offline" onPress={onDownloads} /> : null}</View> : null}
    <GlassSheet visible={!!menuItem} accessibilityLabel="Close recent item actions" onRequestClose={() => setMenuKey(undefined)}>
      <SheetScrollView contentContainerStyle={styles.menu}>{menuItem && <>
        <Title>{menuItem.title}</Title>
        <ActionButton label={menuItem.mediaKind === 'music' ? 'Play' : 'Resume'} icon="play" onPress={() => { setMenuKey(undefined); onPlayRecent?.(menuItem); }} />
        {menuItem.mediaKind === 'music' && onSaveTrack && <ActionButton label="Save to Favorites or a playlist" secondary icon="heart" onPress={() => { setMenuKey(undefined); onSaveTrack(menuItem.id); }} />}
        <ActionButton secondary label={'Browse ' + {music:'music', audiobook:'audiobooks', podcast:'podcasts'}[menuItem.mediaKind]} icon="library"
          onPress={() => { setMenuKey(undefined); onLibrary({music:'music', audiobook:'books', podcast:'podcasts'}[menuItem.mediaKind] as LibraryKind); }} />
      </>}</SheetScrollView>
    </GlassSheet>
  </ScrollView>;
}

const styles = StyleSheet.create({
  menu: { padding: 22, gap: 14 },
  content: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 32 },
  pageTitle: { fontSize: 35, lineHeight: 43, fontWeight: '800', letterSpacing: -1, marginBottom: 12 },
  recentRows: { marginTop: 10, borderRadius: 14, paddingHorizontal: 12, borderWidth: StyleSheet.hairlineWidth },
  mixShelf: { gap: 9 }, mixTile: { width: 122 }, mixCover: { width: 122, height: 122, borderRadius: 9 },
  heroShape: { minHeight: 337, borderRadius: 17 },
  section: { marginTop: 22 }, libraryLink: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 12, marginTop: 17, overflow: 'hidden' },
  byline: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  shelf: { gap: shelfGap, paddingBottom: 4 }, shelfItem: { width: artSize }, shelfTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', marginTop: 10 }, start: { gap: 18 },
  startup: { flexShrink: 1, overflow: 'hidden' },
  shapeRow: { flexDirection: 'row', overflow: 'hidden' }, headingShape: { justifyContent: 'center', marginBottom: 12 },
  headingLine: { width: 118, height: 18, borderRadius: 4 },
  artShape: { width: artSize, height: artSize, borderRadius: 10 },
  trackLine: { marginTop: 13, width: '83%', height: 13, borderRadius: 3 },
  artistLine: { marginTop: 8, width: '55%', height: 10, borderRadius: 3 },
  segments: { flex: 1, flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth }, segment: { minHeight: 48, flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, paddingVertical: 10, borderBottomWidth: 2 }, segmentLabel: { fontSize: 14, lineHeight: 21, textAlign: 'center' }, selected: { fontWeight: '700' },
});
