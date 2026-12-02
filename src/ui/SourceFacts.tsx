import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { session } from '../session/native';
import { artworkScope, rememberTrackAlbum } from '../artwork/cache';
import type { QueueItem } from '../contracts/playback';
import { sourceFacts } from '../playback/source-facts';
import { musicCreditDestination } from '../session/catalog';
import { Label, terminalFace } from './components';

export function usePlayerSource(item?: QueueItem) {
  const scope = artworkScope();
  const sourceTrackId = item?.catalogSource?.trackId;
  const trackId = item?.mediaKind === 'music' ? sourceTrackId ?? item.artworkTrackId ?? item.id : undefined;
  const assetId = item?.catalogSource?.assetId;
  const key = JSON.stringify([scope, trackId, sourceTrackId, assetId]);
  const [record, setRecord] = useState<{ key: string; facts: string[]; artist?: { id: string; name: string } }>();
  useEffect(() => {
    if (!trackId || !scope || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(trackId)) return;
    let active = true;
    void session.requestCatalog('/tracks/' + trackId).then(detail => {
      if (active && artworkScope() === scope) {
        rememberTrackAlbum(scope, trackId, detail);
        let artist: { id: string; name: string } | undefined;
        try {
          const credit = musicCreditDestination(detail, trackId, 'artist');
          if (credit.scope.kind === 'artistTracks') artist = { id: credit.scope.id, name: credit.title };
        } catch { /* Releases can lack an identified artist. */ }
        setRecord({ key, facts: sourceTrackId ? sourceFacts({ trackId: sourceTrackId, assetId }, detail) : [], artist });
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [scope, trackId, sourceTrackId, assetId, key]);
  return { scope, record: record?.key === key ? record : undefined };
}

export function SourceFacts({ facts }: { facts?: string[] }) {
  if (!facts?.length) return null;
  return <View style={styles.facts}><Label tone="secondary" style={styles.fact}>{facts.join(' · ')}</Label></View>;
}
const styles = StyleSheet.create({
  facts: { paddingVertical: 6 }, fact: { fontFamily: terminalFace, fontSize: 13, lineHeight: 20 },
});
