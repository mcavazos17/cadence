import React, { useState } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { RecentListen } from '../listening/recent';
import { ActionButton, Artwork, IconButton, Label } from './components';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';
import { Icon } from './Icons';

export const mediaLabel = { music: 'Song', audiobook: 'Audiobook', podcast: 'Podcast' } as const;
export const crate = require('../../assets/record-crate.jpg');

export function ListenArtwork({ item, size, portrait = false, onDisplay }: { item: RecentListen; size: number; portrait?: boolean; onDisplay?: (uri?: string) => void }) {
  const book = item.mediaKind === 'audiobook';
  const ref = item.artworkRef ?? (item.progressKind === 'books' ? { kind: 'books' as const, id: item.id } : undefined);
  return <Artwork fit={book ? 'contain' : 'cover'} title={item.title} uri={item.artworkUri} kind={ref?.kind} entityId={ref?.id ?? item.artworkTrackId ?? item.id}
    mediaKind={item.mediaKind} onDisplay={onDisplay} albumId={item.artworkAlbumId} size={size}
    release={item.artist && item.albumTitle ? { artist: item.artist, title: item.albumTitle } : undefined}
    style={{ height: book && portrait ? size * 1.1 : size, borderRadius: 9 }} />;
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

export function ResumeSpotlight({ item, onPlay }: { item: RecentListen; onPlay: () => void }) {
  const { colors } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const [cover, setCover] = useState<string>();
  const compact = width < 350 || fontScale > 1.35;
  const book = item.mediaKind === 'audiobook';
  const action = item.mediaKind === 'music' ? 'Play' : 'Resume';
  return <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
    {cover && <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      <Image source={{ uri: cover }} blurRadius={28} resizeMode="cover" style={[StyleSheet.absoluteFill, { opacity: .24 }]} />
    </View>}
    <ListenArtwork onDisplay={setCover} item={item} size={compact ? 76 : Math.min(166, Math.round(width * .375))} portrait />
    <View style={styles.heroCopy}><Label numberOfLines={3} style={styles.heroTitle}>{item.title}</Label>
      {!!item.artist && <Label numberOfLines={2}>{item.artist}</Label>}
      <Label tone="secondary" style={styles.subtitle}>{mediaLabel[item.mediaKind]}</Label>
      {!!item.chapterLabel && book && <Label numberOfLines={2} style={styles.subtitle}>{item.chapterLabel}</Label>}
      {typeof item.fraction === 'number' && <View style={[styles.track, { backgroundColor: colors.border }]}>
        <View style={{ width: `${Math.max(0, Math.min(1, item.fraction)) * 100}%`, height: 4, backgroundColor: colors.accent }} />
      </View>}
      <ActionButton label={action} accessibilityLabel={action + ' ' + item.title} icon="play" onPress={onPlay} style={styles.resume} />
    </View>
  </View>;
}
const styles = StyleSheet.create({
  hero: { overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 14, padding: 15, paddingVertical: 21, borderWidth: StyleSheet.hairlineWidth, borderRadius: 17 },
  heroCopy: { flex: 1, minWidth: 0, gap: 3 }, heroTitle: { fontSize: 23, lineHeight: 27, fontWeight: '700', letterSpacing: -.5 },
  track: { height: 4, borderRadius: 3, overflow: 'hidden', marginTop: 6 },
  resume: { minHeight: 44, marginTop: 9, borderRadius: 24, paddingHorizontal: 8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 73 }, rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  copy: { flex: 1, minWidth: 0, gap: 3 }, rowTitle: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  subtitle: { fontSize: 13, lineHeight: 18 },
});
