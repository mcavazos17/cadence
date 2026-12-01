import React from 'react';
import { ImageBackground, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';
import type { Album } from '../session/catalog';
import { rediscoveryTitle } from './spotify-history-label';
import { ActionButton, Artwork, CollectionLink, Label, SectionHeading } from './components';
import { MotionPressable } from './Motion';
import { SkeletonBlock, SkeletonGroup } from './LoadingSkeleton';
import { Icon, type IconName } from './Icons';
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
    <SkeletonGroup label="Loading music">
      <SkeletonBlock style={[styles.mixImage, styles.mixShape]} />
      <View style={[styles.liked, styles.likedShape]}>
        <SkeletonBlock style={styles.heart} />
        <View style={styles.copy}>
          <SkeletonBlock style={styles.likedTitleShape} />
          <SkeletonBlock style={styles.artistLine} />
        </View>
      </View>
      <View style={styles.section}><ShelfShapes heading /></View>
    </SkeletonGroup>
  </View>;
}

export function HomePane({ tracks, albums = [], recentSongs = [], onPlayRecentSong, recentLoading, albumsLoading, loading, onLibrary, onPlayTrack, onOpenAlbum, onDownloads, onSaved, onDiscovery, onLikedSongs, onRediscovery }: {
  recentLoading?: boolean; albumsLoading?: boolean;
  recentSongs?: readonly QueueItem[]; onPlayRecentSong?: (id: string) => void;
  tracks: readonly QueueItem[]; albums?: readonly Album[]; loading: boolean; snapshot: PlaybackSnapshot;
  onLibrary: (kind: LibraryKind) => void; onPlayTrack: (id: string) => void;
  onOpenAlbum?: (album: Album) => void;
  onOpenPlayer?: () => void; onToggle: () => void; onDownloads?: () => void; onSaved?: () => void; onDiscovery?: () => void; onLikedSongs?: () => void; onRediscovery?: () => void;
}) {
  const { colors } = useCadenceTheme();
  const { fontScale } = useWindowDimensions();
  const shelfCard = [styles.shelfItem, { minHeight: cardHeight(fontScale) }];
  const shelfAlbums = albums.slice(0, 8);
  // History owns this slot when present. During its first read, an album response may arrive first.
  const waitingForHistory = recentLoading && !!onPlayRecentSong;
  const waitingForShelf = waitingForHistory || (albumsLoading && !!onOpenAlbum);
  const preview = tracks.slice(0, 8);
  const trackCards = (songs: readonly QueueItem[], play: (id: string) => void) => songs.map(item => <MotionPressable key={item.id} accessibilityRole="button" accessibilityLabel={`Play ${item.title}${item.artist ? `, ${item.artist}` : ''}`} onPress={() => play(item.id)} style={shelfCard}><Artwork size={artSize} title={item.title} uri={item.artworkUri} entityId={item.id} release={item.artist && item.albumTitle ? { artist: item.artist, title: item.albumTitle } : undefined} /><Label numberOfLines={2} style={styles.shelfTitle}>{item.title}</Label>{item.artist ? <Label numberOfLines={1} tone="secondary" style={styles.byline}>{item.artist}</Label> : null}</MotionPressable>);
  return <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
    {onDiscovery ? <MotionPressable accessibilityRole="button" accessibilityLabel="Open Monday Mix" onPress={onDiscovery}
      style={[styles.mix, { borderColor: colors.border }]}>
      <ImageBackground accessible={false} source={require('../../assets/monday-mix.jpg')} style={styles.mixImage} resizeMode="cover">
        <View style={styles.mixShade}><Label style={styles.mixTitle}>Monday Mix</Label>
          <Label style={styles.mixCaption}>A new mix from your listening each week</Label>
          <View style={[styles.mixAction, { backgroundColor: colors.accent }]}>
            <Icon name="music" size={17} color={colors.onAccent} /><Label style={{ color: colors.onAccent, fontWeight: '700' }}>Open mix</Label>
          </View>
        </View>
      </ImageBackground>
    </MotionPressable> : null}
    {onRediscovery ? <CollectionLink icon="repeat" title={rediscoveryTitle} detail="A mix from your Spotify listening history" onPress={onRediscovery} /> : null}
    {onLikedSongs ? <MotionPressable accessibilityRole="button" accessibilityLabel="Open Liked Songs from Spotify" onPress={onLikedSongs} style={[styles.liked, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={[styles.heart, { backgroundColor: colors.soft }]}><Icon name="heart" color={colors.accent} size={27} /></View>
      <View style={styles.copy}><Label style={styles.likedTitle}>Liked Songs</Label><Label style={styles.byline} tone="secondary">From Spotify</Label></View><Icon name="chevron" size={18} color={colors.secondary} />
    </MotionPressable> : null}
    {recentSongs.length > 0 && onPlayRecentSong ? <View style={styles.section}>
      <SectionHeading title="Recently played" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>{trackCards(recentSongs, onPlayRecentSong)}</ScrollView>
    </View> : !waitingForHistory && shelfAlbums.length > 0 && onOpenAlbum ? <View style={styles.section}>
      <SectionHeading title="Your albums" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>{shelfAlbums.map(album => <MotionPressable key={album.id} accessibilityRole="button" accessibilityLabel={`Open album ${album.title}`} onPress={() => onOpenAlbum(album)} style={shelfCard}><Artwork size={artSize} title={album.title} entityId={album.id} kind="albums" release={album.artist ? { artist: album.artist, title: album.title } : undefined} /><Label numberOfLines={2} style={styles.shelfTitle}>{album.title}</Label><Label numberOfLines={1} tone="secondary" style={styles.byline}>{album.artist || `${album.trackCount} songs`}</Label></MotionPressable>)}</ScrollView>
    </View> : waitingForShelf ? <SkeletonGroup label="Loading music shelf" style={styles.section}><ShelfShapes heading /></SkeletonGroup> : null}
    <View style={[styles.libraryLink, { backgroundColor: colors.surface, borderColor: colors.border }]}><CollectionLink icon="library" title="Your library" detail="Albums, artists and songs" onPress={() => onLibrary('music')} /></View>
    <View style={styles.section}>
      <SectionHeading title="From your library" action="Browse" onAction={() => onLibrary('music')} />
      {preview.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
        {trackCards(preview, onPlayTrack)}
      </ScrollView> : loading ? <SkeletonGroup label="Loading library songs"><ShelfShapes /></SkeletonGroup> : <View style={styles.start}><Label tone="secondary">Find an album, settle into a book, or catch up with a podcast.</Label><ActionButton secondary label="Open your library" icon="library" onPress={() => onLibrary('music')} /></View>}
    </View>
    {onDownloads || onSaved ? <View style={styles.section}><SectionHeading title="Your collection" />{onSaved ? <CollectionLink icon="heart" title="Favorites & playlists" detail="Saved tracks and playlists" onPress={onSaved} /> : null}{onDownloads ? <CollectionLink icon="download" title="Downloads" detail="Saved audio, ready when you’re offline" onPress={onDownloads} /> : null}</View> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 32 },
  mix: { borderRadius: 17, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, backgroundColor: '#17132c' },
  mixImage: { justifyContent: 'flex-end', minHeight: 212 },
  mixShade: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-start', padding: 18, paddingTop: 68, backgroundColor: 'rgba(7,7,20,.24)' },
  mixTitle: { color: '#fffaf0', fontSize: 37, lineHeight: 44, fontWeight: '800', letterSpacing: -1.3, textShadowColor: '#09091c', textShadowRadius: 5 },
  mixCaption: { color: '#fffcf5', fontSize: 14, lineHeight: 21, marginTop: 3, textShadowColor: '#060515', textShadowRadius: 4 },
  mixAction: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 8, marginTop: 13 },
  liked: { flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 13, padding: 9, paddingRight: 15, gap: 13, marginTop: 8 },
  heart: { width: 54, height: 54, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  copy: { flex: 1, minWidth: 0 }, likedTitle: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  section: { marginTop: 22 }, libraryLink: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 12, marginTop: 17, overflow: 'hidden' },
  byline: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  shelf: { gap: shelfGap, paddingBottom: 4 }, shelfItem: { width: artSize }, shelfTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', marginTop: 10 }, start: { gap: 18 },
  startup: { flexShrink: 1, overflow: 'hidden' },
  mixShape: { borderRadius: 17 }, likedShape: { borderColor: 'transparent' },
  likedTitleShape: { height: 16, width: 92, borderRadius: 4 },
  shapeRow: { flexDirection: 'row', overflow: 'hidden' }, headingShape: { justifyContent: 'center', marginBottom: 12 },
  headingLine: { width: 118, height: 18, borderRadius: 4 },
  artShape: { width: artSize, height: artSize, borderRadius: 10 },
  trackLine: { marginTop: 13, width: '83%', height: 13, borderRadius: 3 },
  artistLine: { marginTop: 8, width: '55%', height: 10, borderRadius: 3 },
  segments: { flex: 1, flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth }, segment: { minHeight: 48, flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, paddingVertical: 10, borderBottomWidth: 2 }, segmentLabel: { fontSize: 14, lineHeight: 21, textAlign: 'center' }, selected: { fontWeight: '700' },
});
