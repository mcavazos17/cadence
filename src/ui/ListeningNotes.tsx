import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { lookupBookNotes, lookupTrackNotes, sharedTrackNotes, musicMetadataGeneration } from '../metadata/native';
import type { ListeningNotes } from '../metadata/listening-notes';
import { artworkScope } from '../artwork/cache';
import { additionalFields, extraCredits } from '../metadata/shared-profiles';
import { MetadataCredits } from './MetadataCredits';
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
  const scope = artworkScope();
  const identity = JSON.stringify([scope, kind, trackId, title, artist, album, duration, wantDescription]);
  const [result, setResult] = useState<{ identity: string; data?: ListeningNotes }>();
  useEffect(() => {
    let active = true;
    const generation = musicMetadataGeneration();
    const pending = kind === 'book' ? lookupBookNotes(title, artist, wantDescription) : (async () => {
      const value = trackId && await sharedTrackNotes(trackId);
      if (value || !active || scope !== artworkScope() || musicMetadataGeneration() !== generation) return value || undefined;
      return lookupTrackNotes(title, artist, album, duration);
    })();
    void pending.catch(() => undefined).then(data => {
      if (active && scope === artworkScope() && musicMetadataGeneration() === generation) setResult({ identity, data });
    });
    return () => { active = false; };
  }, [scope, kind, trackId, title, artist, album, duration, wantDescription, identity]);
  if (result?.identity !== identity) return null;
  const notes = result.data;
  if (!notes) return wantDescription ? <Label tone="secondary">No description is available for this book.</Label> : null;
  return <View style={styles.notes}>
    {notes.facts.length ? <Label style={styles.facts}>{notes.facts.join(' · ')}</Label> : null}
    {additionalFields(notes, notes.facts).map(field => <View key={field.key}>
      <Label tone="secondary">{field.label}</Label><Label>{field.value}</Label>
    </View>)}
    {notes.description ? <Label tone="secondary">{notes.description}</Label> : null}
    <MetadataCredits key={identity} entries={[{ role: kind === 'book' ? 'Book details' : 'Recording details', credit: { label: notes.source, url: notes.url } },
      ...(notes.descriptionSource ? [{ role: 'Description', credit: { label: notes.descriptionSource.source, url: notes.descriptionSource.url } }] : []),
      ...extraCredits(notes, [notes.url, notes.descriptionSource?.url])]} />
  </View>;
}
const styles = StyleSheet.create({ notes: { gap: 6, paddingVertical: 8 }, facts: { fontSize: 14, fontWeight: '600' } });
