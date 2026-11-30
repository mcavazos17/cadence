import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { session } from '../session/native';
import { artworkScope, rememberTrackAlbum } from '../artwork/cache';
import type { QueueItem } from '../contracts/playback';
import { sourceFacts } from '../playback/source-facts';
import { Label, terminalFace } from './components';
import { useCadenceTheme } from './theme';

export function SourceFacts({ source }: { source?: QueueItem['catalogSource'] }) {
  const { colors } = useCadenceTheme();
  const [record, setRecord] = useState<{ key: string; facts: string[] }>();
  const scope = artworkScope(), key = JSON.stringify([scope, source?.trackId, source?.assetId]);
  useEffect(() => {
    if (!source || !scope) return;
    let active = true;
    void session.requestCatalog('/tracks/' + source.trackId).then(detail => {
      if (active && artworkScope() === scope) {
        rememberTrackAlbum(scope, source.trackId, detail);
        setRecord({ key, facts: sourceFacts(source, detail) });
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [key]);
  if (record?.key !== key || !record?.facts.length) return null;
  return <View style={[styles.facts, { borderColor: colors.border }]}>{record.facts.map(fact =>
    <Label key={fact} style={[styles.fact, { borderColor: colors.border }]}>{fact}</Label>)}</View>;
}
const styles = StyleSheet.create({
  facts: { borderLeftWidth: 1, paddingLeft: 12, alignSelf: 'stretch', justifyContent: 'center', flexShrink: 1 },
  fact: { fontFamily: terminalFace, fontSize: 13, lineHeight: 20, paddingVertical: 9, borderBottomWidth: 1 },
});
