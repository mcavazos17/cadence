import React, { useRef, useState } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { RecentListen } from '../listening/recent';
import { Artwork, IconButton, Label } from './components';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';
import { Icon } from './Icons';
import { glassMaterial } from './glass';
import type { CoverOrigin } from './BookCoverRoute';

export const mediaLabel = { music: 'Song', audiobook: 'Audiobook', podcast: 'Podcast' } as const;
export const crate = require('../../assets/record-crate.jpg');

export function ListenArtwork({ item, size, portrait = false, height, onDisplay }: { item: RecentListen; size: number; height?: number; portrait?: boolean; onDisplay?: (uri?: string) => void }) {
  const book = item.mediaKind === 'audiobook';
  const ref = item.artworkRef ?? (item.progressKind === 'books' ? { kind: 'books' as const, id: item.id } : undefined);
  return <Artwork fit={book ? 'contain' : 'cover'} title={item.title} uri={item.artworkUri} kind={ref?.kind} entityId={ref?.id ?? item.artworkTrackId ?? item.id}
    mediaKind={item.mediaKind} onDisplay={onDisplay} albumId={item.artworkAlbumId} size={size}
    release={item.artist && item.albumTitle ? { artist: item.artist, title: item.albumTitle } : undefined}
    style={{ height: height ?? (book && portrait ? size * 1.04 : size), borderRadius: 9 }} />;
}

export function MediaRow({ title, subtitle, detail, artwork, onPress, onActions, showPlay = false }: {
  title: string; subtitle: string; detail?: string; showPlay?: boolean; artwork: React.ReactNode; onPress: () => void; onActions?: () => void;
}) {
  const { colors } = useCadenceTheme();
  return <View style={styles.row}>
    <MotionPressable accessibilityRole="button" accessibilityLabel={title + ', ' + subtitle} onPress={onPress} style={styles.rowMain}>
      {artwork}<View style={styles.copy}><Label style={styles.rowTitle} numberOfLines={2}>{title}</Label>
        <Label style={styles.subtitle} tone="secondary" numberOfLines={2}>{subtitle}</Label>{!!detail && <Label style={styles.subtitle} tone="secondary">{detail}</Label>}</View>
      {(showPlay || !onActions) && <Icon name="play" size={21} color={colors.text} />}
    </MotionPressable>
    {onActions && <IconButton name="more" label={'Actions for ' + title} onPress={onActions} />}
  </View>;
}

export function CrateArtwork({ size = 62 }: { size?: number }) { return <Image source={crate} style={{ width: size, height: size, borderRadius: 8 }} accessible={false} />; }

export function ResumeSpotlight({ item, onPlay, onOpenBook, onShowRecent }: { item: RecentListen; onPlay: () => void; onShowRecent?: () => void; onOpenBook?: (source: CoverOrigin) => void }) {
  const { colors, appearance, solidSurfaces, cyberpunk } = useCadenceTheme();
  const glass = glassMaterial(colors, appearance, solidSurfaces);
  const { width, height, fontScale } = useWindowDimensions();
  const [cover, setCover] = useState<string>();
  const [hidden, setHidden] = useState(false);
  const jacket = useRef<React.ComponentRef<typeof View>>(null);
  const book = item.mediaKind === 'audiobook';
  const stacked = width / fontScale < 272;
  const size = book ? Math.floor(Math.min(182, width * .35)) : Math.floor(Math.min(340, width * .73, height * .34));
  const action = item.mediaKind === 'music' ? 'Play' : 'Resume';
  const artwork = <ListenArtwork onDisplay={setCover} item={item} size={size} height={book ? size * 1.28 : size} />;
  const seeAll = onShowRecent && <MotionPressable accessibilityRole="button" accessibilityLabel="See all recently played"
    onPress={onShowRecent} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
    style={book && [styles.recentLink, {backgroundColor:glass.control}]}><Label tone="secondary" style={styles.subtitle}>See all ›</Label></MotionPressable>;
  const progress = typeof item.fraction === 'number' && <View style={[styles.track, { backgroundColor: colors.border }]}>
    <View style={{ width: `${Math.max(0, Math.min(1, item.fraction)) * 100}%`, height: '100%', backgroundColor: colors.accent }} />
  </View>;
  if (book) return <View>
    <View style={[styles.eyebrow, styles.bookHeading]}><Label style={styles.sectionTitle}>Continue listening</Label>{seeAll}</View>
    <View style={[glass.panel, styles.bookCard, cyberpunk && !solidSurfaces && styles.plum, stacked && styles.stacked]}>
      <View ref={jacket} collapsable={false} style={{ opacity: hidden ? 0 : 1 }}>
        {onOpenBook ? <MotionPressable pressScale={.99} accessibilityRole="button" accessibilityLabel={`Open ${item.title} details`}
          onPress={() => onOpenBook({ item, uri: cover, anchor: jacket, setHidden })}>{artwork}</MotionPressable> : artwork}
      </View>
      <View style={[styles.bookCopy, stacked && styles.stackedCopy]}>
        <Label numberOfLines={3} style={styles.bookTitle}>{item.title}</Label>
        {!!item.artist && <Label numberOfLines={2}>{item.artist}</Label>}
        <Label tone="secondary" style={styles.subtitle}>Audiobook</Label>
        {!!item.chapterLabel && <Label tone="secondary" style={styles.subtitle}>{item.chapterLabel}</Label>}
        {progress}
        <MotionPressable accessibilityRole="button" accessibilityLabel={'Resume ' + item.title} onPress={onPlay}
          style={[styles.resumeBook, { backgroundColor: colors.accent }]}>
          <Icon name="play" size={17} color={colors.onAccent} /><Label style={{ color: colors.onAccent, fontWeight:'700' }}>Resume</Label>
        </MotionPressable>
      </View>
    </View>
  </View>;
  return <View style={styles.hero}>
    <View style={{ alignSelf: 'center' }}>{artwork}</View>
    <View style={[glass.panel, styles.heroCopy]}>
      <View style={styles.eyebrow}><Label tone="secondary" style={styles.subtitle}>Recently played</Label>{seeAll}</View>
      <View style={styles.caption}>
        <View style={styles.copy}>
          <Label numberOfLines={3} style={styles.heroTitle}>{item.title}</Label>
          <Label tone="secondary" numberOfLines={2} style={styles.subtitle}>{[item.artist, mediaLabel[item.mediaKind]].filter(Boolean).join(' · ')}</Label>
        </View>
        <MotionPressable accessibilityRole="button" accessibilityLabel={action + ' ' + item.title} onPress={onPlay}
          style={[styles.resume, {backgroundColor: colors.accent}]}><Icon name="play" color={colors.onAccent} size={24} /></MotionPressable>
      </View>
      {progress}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  bookHeading: { marginVertical: 10, minHeight: 32 },
  recentLink: { paddingVertical: 4, paddingHorizontal: 9, borderRadius: 16 },
  sectionTitle: { flexShrink: 1, fontSize: 21, lineHeight: 27, fontWeight: '700' },
  bookCard: { flexDirection: 'row', alignItems: 'center', padding: 15, gap: 16 },
  plum: { backgroundColor: '#352336E8', borderColor: '#79647575', backgroundImage: 'linear-gradient(135deg, #A8758A22 0%, transparent 60%, #52335520 100%)' },
  bookCopy: { flex: 1, minWidth: 0, gap: 5 },
  bookTitle: { fontSize: 22, lineHeight: 27, fontWeight: '700', letterSpacing: -.4 },
  stacked: { flexDirection: 'column', alignItems:'flex-start' }, stackedCopy: { flex:0, alignSelf:'stretch' },
  resumeBook: { width: '100%', maxWidth: 240, alignSelf: 'flex-start', minHeight: 46, borderRadius: 24, marginTop: 6, paddingHorizontal: 10, paddingVertical: 6, gap: 7, flexDirection: 'row', alignItems:'center', justifyContent:'center' },
  hero: {paddingTop: 16},
  heroCopy: { marginTop: 0, padding: 16, gap: 7, borderRadius: 18 },
  eyebrow: {flexDirection:'row', justifyContent:'space-between', gap:8, alignItems:'center'},
  caption: {flexDirection:'row',alignItems:'center',gap:12},
  heroTitle: {fontSize: 24, lineHeight: 29, fontWeight: '700', letterSpacing: -.55},
  track: { height: 4, borderRadius: 3, overflow: 'hidden', marginTop: 6 },
  resume: { width: 48, height:48, borderRadius:24, alignItems:'center', justifyContent:'center' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 73 }, rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  copy: { flex: 1, minWidth: 0, gap: 3 }, rowTitle: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  subtitle: { fontSize: 13, lineHeight: 18 },
});
