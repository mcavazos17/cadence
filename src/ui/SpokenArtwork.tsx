import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Artwork, Label } from './components';
import { Icon } from './Icons';

const jackets = [
  ['#222c4e', '#949dea'], ['#433326', '#f1b46a'], ['#173e40', '#64c7b3'],
  ['#453044', '#eb9fae'], ['#313843', '#aac1da'], ['#553629', '#f6a877'],
] as const;

type Props = {
  title: string; book?: boolean; bookId?: string; size?: number; entityId?: string;
  artworkRef?: { kind: 'podcast-feeds' | 'podcast-episodes'; id: string };
  assetId?: string; resolveCoverTrack?: (asset: string) => Promise<string>;
};

export function SpokenArtwork({ title, book = false, bookId, size = 96, entityId, artworkRef, assetId, resolveCoverTrack }: Props) {
  const [resolved, setResolved] = useState<{ asset: string; track: string }>();
  useEffect(() => {
    if ((book && bookId) || !assetId || !resolveCoverTrack || entityId || artworkRef) return;
    let current = true;
    void resolveCoverTrack(assetId).then(track => { if (current) setResolved({ asset: assetId, track }); }).catch(() => {});
    return () => { current = false; };
  }, [book, bookId, assetId, resolveCoverTrack, entityId, artworkRef]);
  const track = entityId || (assetId && resolved?.asset === assetId ? resolved.track : undefined);
  if (book && bookId) return <Artwork title={title} entityId={bookId} kind="books" size={size} mediaKind="audiobook" style={{ height: size * 1.3 }} />;
  if (track) return <Artwork title={title} entityId={track} size={size} mediaKind={book ? 'audiobook' : 'podcast'} style={{ height: book ? size * 1.3 : size }} />;
  if (artworkRef) return <Artwork title={title} entityId={artworkRef.id} kind={artworkRef.kind} size={size} mediaKind="podcast" />;

  // Locally typeset fallback jacket for editions that have no publisher artwork.
  let hash = 0;
  for (const letter of title) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  const [ink, foil] = jackets[hash % jackets.length]!;
  const prominent = size >= 74;
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.cover,
    { width: size, height: book ? size * 1.3 : size, backgroundColor: ink, padding: size * .11, borderRadius: Math.min(11, size * .09) }]}>
    <View style={[styles.orbit, { width: size * .94, height: size * .94, borderRadius: size, borderColor: foil, borderWidth: Math.max(2, size * .035), right: -size * .38, top: -size * .31 }]} />
    {book ? <View style={[styles.spine, { left: Math.max(2, size * .04) }]} /> : null}
    <Icon name={book ? 'book' : 'podcast'} size={Math.min(27, size * .35)} color={foil} />
    {prominent ? <Label numberOfLines={size > 110 ? 4 : 3} style={[styles.coverTitle, { fontSize: size > 125 ? 19 : 12, lineHeight: size > 125 ? 23 : 15 }]}>{title}</Label> : null}
  </View>;
}
const styles = StyleSheet.create({
  cover: { flexShrink: 0, justifyContent: 'space-between', overflow: 'hidden' }, orbit: { position: 'absolute', opacity: .7 },
  spine: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: '#ffffff28' },
  coverTitle: { color: '#fffaf1', fontWeight: '700', letterSpacing: -.35 },
});
