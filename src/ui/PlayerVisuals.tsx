import React, { memo, useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { artworkScope } from '../artwork/cache';
import { musicMetadataGeneration, sharedArtistProfile } from '../metadata/native';
import { biographyLead, type Attribution, type MusicProfile } from '../metadata/provider';
import { useProfileImage } from './ArtistProfile';
import { Label } from './components';
import { Icon } from './Icons';
import { useCadenceTheme } from './theme';

function Shade({ color, start, middle, end, fadeAt = 100 }: { color: string; start: number; middle: number; end: number; fadeAt?: number }) {
  const tint = (opacity: number) => color + Math.round(255 * opacity).toString(16).padStart(2, '0');
  return <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, {
    backgroundImage: `linear-gradient(180deg, ${tint(start)} 0%, ${tint(middle)} 55%, ${tint(end)} ${fadeAt}%)`,
  }]} />;
}

export const ArtworkAtmosphere = memo(function ArtworkAtmosphere({ uri }: { uri: string }) {
  const { colors, appearance } = useCadenceTheme();
  return <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" style={styles.atmosphere}>
    <Image source={{ uri }} resizeMode="cover" blurRadius={28} style={StyleSheet.absoluteFill} />
    <Shade color={colors.background} start={appearance === 'dark' ? .44 : .8} middle={appearance === 'dark' ? .7 : .9} end={1} fadeAt={85} />
  </View>;
});

export const PlayerArtistCard = memo(function PlayerArtistCard({ artist, artistId, onOpen }: {
  artist: string; artistId?: string; onOpen?: () => void;
}) {
  const scope = artworkScope(), epoch = musicMetadataGeneration();
  const { fontScale } = useWindowDimensions();
  const key = JSON.stringify([scope, epoch, artistId, artist]);
  const [record, setRecord] = useState<{ key: string; profile: MusicProfile }>();
  useEffect(() => {
    if (!scope || !artistId) return;
    let mounted = true;
    void sharedArtistProfile(artistId, artist).then(profile => {
      if (mounted && profile && scope === artworkScope() && epoch === musicMetadataGeneration()) setRecord({ key, profile });
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, [scope, epoch, artistId, artist, key]);
  const profile = record?.key === key ? record.profile : undefined;
  const portrait = useProfileImage(profile, true, artistId);
  const description = profile?.description ? biographyLead(profile.description) : profile?.facts;
  const credits: Attribution[] = [];
  if (description && profile) credits.push(profile.descriptionCredit ?? profile.source);
  if (portrait.loaded && profile?.image) credits.push(profile.image.credit);
  return <View style={styles.artistSection}>
    <Pressable disabled={!onOpen} onPress={onOpen} accessibilityRole={onOpen ? 'button' : undefined}
      accessibilityLabel={onOpen ? 'Open artist profile for ' + artist : undefined} style={[styles.card, fontScale > 1.3 && styles.largeCard]}>
      <Image source={portrait.uri ? { uri: portrait.uri } : require('../../assets/player-stage.jpg')} resizeMode="cover"
        accessible={false} onLoad={portrait.uri ? portrait.onLoad : undefined} onError={portrait.uri ? portrait.onError : undefined} style={styles.cardImage} />
      <Shade color="#101018" start={.02} middle={.4} end={.96} />
      <View style={styles.cardBody}><View style={styles.copy}>
        <Label style={styles.eyebrow}>About the artist</Label>
        <Label style={styles.name}>{artist}</Label>
        {description ? <Label numberOfLines={3} style={styles.description}>{description}</Label> : null}
      </View>{onOpen && <View style={styles.arrow}><Icon name="chevron" color="#FFFFFF" size={20} /></View>}</View>
    </Pressable>
    {credits.length > 0 && <View style={styles.credits}>{credits.flatMap(c => [{ url: c.url, label: c.label },
      ...(c.license && c.licenseUrl ? [{ url: c.licenseUrl, label: c.license }] : [])])
      .filter((link, index, all) => all.findIndex(other => other.url === link.url) === index)
      .map(link => <Pressable key={link.url} accessibilityRole="link" onPress={() => { void Linking.openURL(link.url).catch(() => undefined); }} style={styles.credit}>
        <Label tone="secondary" style={styles.creditText}>{link.label} ↗</Label>
      </Pressable>)}</View>}
  </View>;
});

const styles = StyleSheet.create({
  atmosphere: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  artistSection: { marginBottom: 8 }, card: { overflow: 'hidden', borderRadius: 16, backgroundColor: '#17151A', minHeight: 174, aspectRatio: 1.8,
    justifyContent: 'flex-end' },
  largeCard: { aspectRatio: undefined, paddingTop: 70 },
  cardImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  cardBody: { flexDirection: 'row', gap: 10, alignItems: 'flex-end', padding: 14 },
  copy: { flex: 1, minWidth: 0, gap: 2 }, eyebrow: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  name: { color: '#FFFFFF', fontSize: 24, lineHeight: 29, fontWeight: '700' },
  description: { color: '#F2F0F4', fontSize: 14, lineHeight: 19, marginTop: 2 },
  arrow: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFFFFF26', alignItems: 'center', justifyContent: 'center' },
  credits: { flexDirection: 'row', columnGap: 12, flexWrap: 'wrap' }, credit: { minHeight: 48, justifyContent: 'center' }, creditText: { fontSize: 12 },
});
