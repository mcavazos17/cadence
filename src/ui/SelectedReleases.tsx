import React, { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { FlatList } from './DockScroll';
import { uuid } from 'expo';

import { SelectedReleaseRequests, releaseKey, type BatchRelease, type ReleaseRequestActions } from '../music-requests/selected-releases';
import { ActionButton, IconButton, Label, Title } from './components';
import { DiscoveryArtwork } from './ArtistProfile';
import { useCadenceTheme } from './theme';

interface Props { releases: BatchRelease[]; actions: ReleaseRequestActions; onBack: () => void; onRequests?: () => void }
export function SelectedReleases(props: Props) {
  const key = JSON.stringify([props.actions.scopeKey, props.actions.enabled, props.releases.map(releaseKey)]);
  return <ReleaseReview key={key} {...props} />;
}

const progress = { ready: '', looking: 'Matching release…', submitting: 'Sending request…', accepted: 'Request accepted', failed: '' };
function ReleaseReview({ releases, actions, onBack, onRequests }: Props) {
  const { colors } = useCadenceTheme();
  const [batch] = useState(() => new SelectedReleaseRequests(releases, actions, () => uuid.v4()));
  const rows = useSyncExternalStore(batch.subscribe, batch.getSnapshot);
  const busy = batch.isRunning();
  const ready = rows.filter(r => r.phase === 'ready');
  const accepted = rows.filter(r => r.phase === 'accepted').length;
  useLayoutEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') batch.stop(); });
    return () => { listener.remove(); batch.stop(); };
  }, [batch]);
  function leave(navigate: () => void) { batch.stop(); navigate(); }
  return <View style={styles.screen}>
    <View style={styles.top}>
      <IconButton name="back" label="Back to releases" onPress={() => leave(onBack)} />
      <Title style={styles.heading}>Review releases</Title>
    </View>
    <FlatList data={rows} keyExtractor={row => releaseKey(row.release)} contentContainerStyle={styles.list}
      ListHeaderComponent={rows.length ? <Label tone="secondary">Each request adds the full release to your library when it’s available.</Label> : undefined}
      ListEmptyComponent={<Label tone="secondary">Select a release to request it.</Label>}
      renderItem={({ item: { release, phase, detail } }) => <View style={[styles.row, { borderBottomColor: colors.border }]}>
        <View style={styles.identity}><DiscoveryArtwork title={release.album} id={release.groupId} />
          <View style={styles.copy}>
            <Label style={styles.name}>{release.album}</Label>
            <Label tone="secondary">{[release.artist, release.year].filter(Boolean).join(' · ')}</Label>
            {release.song && release.song !== release.album ? <Label tone="secondary">Includes {release.song}</Label> : null}
          </View>
        </View>
        {phase === 'failed' ? <View style={styles.feedback}><Label tone="error" accessibilityLiveRegion="polite">{detail}</Label>
          <ActionButton secondary disabled={busy} label={`Retry ${release.album}`} icon="refresh"
            onPress={() => void batch.submit([releaseKey(release)])} /></View>
          : progress[phase] ? <Label tone={phase === 'accepted' ? 'accent' : 'secondary'} accessibilityLiveRegion="polite">{progress[phase]}</Label> : null}
      </View>}
      ListFooterComponent={rows.length > 0 ? <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
      {accepted ? <Label tone="accent" accessibilityLiveRegion="polite">{accepted} of {rows.length} accepted</Label> : null}
      {busy || ready.length > 0 ? <ActionButton label={busy ? 'Requesting releases…' : ready.length === 1 ? 'Request 1 release' : `Request ${ready.length} releases`}
        icon="plus" busy={busy} onPress={() => void batch.submit(ready.map(r => releaseKey(r.release)))} /> : null}
      {onRequests && (accepted || rows.some(r => r.phase === 'failed')) ? <ActionButton secondary label="View requests" onPress={() => leave(onRequests)} /> : null}
    </View> : undefined} />
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  heading: { flex: 1, fontSize: 25, lineHeight: 32 }, list: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 18 },
  row: { gap: 9, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  identity: { flexDirection: 'row', gap: 14, alignItems: 'center' }, copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 17, fontWeight: '600', lineHeight: 24 }, feedback: { gap: 8 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingVertical: 12, gap: 8 },
});
