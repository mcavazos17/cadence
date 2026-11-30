import React, { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { lookupBookNotes, lookupTrackNotes, musicMetadataGeneration } from '../metadata/native';
import type { ListeningNotes } from '../metadata/listening-notes';
import { session } from '../session/native';
import { Label } from './components';

type Props =
  | { kind: 'book'; title: string; author: string; hasDescription: boolean }
  | { kind: 'track'; trackId: string; title: string; artist: string; album: string; duration?: number };

export function ListeningDetails(props: Props) {
  const { title, kind } = props;
  const artist = kind === 'book' ? props.author : props.artist;
  const album = kind === 'track' ? props.album : '';
  const duration = kind === 'track' ? props.duration : undefined;
  const trackId = props.kind === 'track' ? props.trackId : undefined;
  const wantDescription = kind === 'book' && !props.hasDescription;
  const identity = JSON.stringify([kind, trackId, title, artist, album, duration, wantDescription]);
  const [result, setResult] = useState<{ identity: string; data?: ListeningNotes }>();
  useEffect(() => {
    let active = true;
    const generation = musicMetadataGeneration();
    const pending = kind === 'book' ? lookupBookNotes(title, artist, wantDescription) : (async () => {
      const value = await session.requestCatalog('/tracks/' + trackId + '/profile').catch(() => undefined) as ListeningNotes | undefined;
      if (value?.source === 'Apple Music' && /^https:\/\/music\.apple\.com\//.test(value.url) && Array.isArray(value.facts) && value.facts.every(f => typeof f === 'string')) return value;
      return lookupTrackNotes(title, artist, album, duration);
    })();
    void pending.catch(() => undefined).then(data => {
      if (active && musicMetadataGeneration() === generation) setResult({ identity, data });
    });
    return () => { active = false; };
  }, [kind, title, artist, album, duration, wantDescription, identity]);
  if (result?.identity !== identity) return null;
  const notes = result.data;
  if (!notes) return wantDescription ? <Label tone="secondary">No description is available for this book.</Label> : null;
  return <View style={styles.notes}>
    {notes.facts.length ? <Label style={styles.facts}>{notes.facts.join(' · ')}</Label> : null}
    {notes.description ? <Label tone="secondary">{notes.description}</Label> : null}
    <View style={styles.sources}>{[notes, ...(notes.descriptionSource ? [notes.descriptionSource] : [])].map(credit =>
      <Pressable key={credit.url} accessibilityRole="link" accessibilityLabel={'Open ' + credit.source + ' details for ' + title}
        onPress={() => { void Linking.openURL(credit.url).catch(() => undefined); }} style={styles.credit}>
        <Label tone="accent">{credit.source} ↗</Label>
      </Pressable>)}</View>
  </View>;
}
const styles = StyleSheet.create({ notes: { gap: 6, paddingVertical: 8 }, facts: { fontSize: 14, fontWeight: '600' }, sources: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 }, credit: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' } });
