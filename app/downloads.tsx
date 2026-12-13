import { useCallback, useState } from 'react';
import { AppState, StyleSheet, Switch, View } from 'react-native';
import { FlatList } from '../src/ui/DockScroll';
import { SheetConfirmation } from '../src/ui/SheetConfirmation';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { uuid } from 'expo';
import { downloads } from '../src/offline/native';
import { DownloadMonitor } from '../src/offline/monitor';
import { MediaRowsSkeleton } from '../src/ui/LoadingSkeleton';
import { DownloadError, downloadMessage, emptyDownloads, formatBytes, type DownloadItem } from '../src/offline/model';
import { playback, usePlayback } from '../src/playback';
import { PlaybackCommandError } from '../src/playback/controller';
import { ActionButton, Artwork, IconButton, Label, Notice, Title } from '../src/ui/components';
import { MotionPressable, MotionScene } from '../src/ui/Motion';
import { Icon } from '../src/ui/Icons';
import { useCadenceTheme } from '../src/ui/theme';

export default function DownloadsRoute() {
  return <><DownloadsScreen onBack={() => router.back()} /></>;
}

export function DownloadsScreen({ onBack, embedded }: {onBack: () => void; embedded?: boolean}) {
  const { colors, material } = useCadenceTheme();
  const playing = usePlayback('browse');
  const [snapshot, setSnapshot] = useState(emptyDownloads);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string>();
  const [readError, setReadError] = useState<string>();
  const [manage, setManage] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [monitor] = useState(() => new DownloadMonitor(downloads.snapshot,
    value => { setSnapshot(value); setChecked(true); setReadError(undefined); },
    failure => setReadError(failure instanceof DownloadError ? failure.message : 'Downloads could not be loaded.')));
  useFocusEffect(useCallback(() => {
    const listener = AppState.addEventListener('change', state => monitor.setVisible(state === 'active'));
    monitor.setVisible(AppState.currentState === 'active' || AppState.currentState == null);
    return () => {
      listener.remove();
      monitor.setVisible(false);
    };
  }, [monitor]));
  async function act(operation: () => Promise<typeof emptyDownloads | void>) {
    if (busy) return;
    setBusy(true); setError(undefined);
    try { const updated = await operation(); if (updated) monitor.acceptMutation(updated); }
    catch (failure) { setError(failure instanceof DownloadError || failure instanceof PlaybackCommandError ? failure.message : 'This action could not be completed.'); }
    finally { setBusy(false); }
  }
  const current = playing.queue[playing.index];
  const message = error ?? readError;
  const header = <View style={styles.header}>
    <View style={styles.switchRow}><IconButton name="back" label="Back" onPress={onBack} /><Title>Downloads</Title></View>
    {!checked ? readError ? null : <MediaRowsSkeleton label="Loading downloads" /> : !snapshot.available ? <Notice message="Downloads are available in the updated Android app." /> : <>
      <View style={[styles.card, material.panel]}>
        <View style={styles.switchRow}><Icon name="download" color={colors.accent} /><Label style={styles.bold}>Offline content</Label></View>
        <Label>{formatBytes(snapshot.usedBytes)} of {formatBytes(snapshot.limitBytes)} used</Label>
        <View style={[styles.meter, {backgroundColor: colors.border}]}><View style={{height: '100%', width: `${Math.min(100, 100 * snapshot.usedBytes / Math.max(1, snapshot.limitBytes))}%`, backgroundColor: colors.accent}} /></View>
        <ActionButton secondary icon="settings" label={manage ? 'Close storage controls' : 'Manage storage'} onPress={() => setManage(!manage)} />
        {manage && <MotionScene variant="push" animateOnMount destination="storage" style={styles.storageControls}>
        <Label tone="secondary">{formatBytes(snapshot.freeBytes)} free on this device</Label>
        <View style={styles.switchRow}><View style={styles.grow}><Label>Wi-Fi only</Label><Label tone="secondary">Use unmetered Wi-Fi for downloads</Label></View>
          <Switch accessibilityLabel="Download only on unmetered Wi-Fi" value={snapshot.wifiOnly} disabled={busy}
            onValueChange={value => { void act(() => downloads.configure(value, snapshot.limitBytes)); }} trackColor={{ true: colors.accent }} /></View>
        <Label style={styles.bold}>Storage limit</Label>
        <View style={styles.actions}>{[1, 2, 5, 10].map(gb => <MotionPressable key={gb} accessibilityRole="button" accessibilityLabel={`${gb} gigabyte storage limit`}
          accessibilityState={{ selected: snapshot.limitBytes === gb * 1024 ** 3, disabled: busy }} disabled={busy}
          onPress={() => { void act(() => downloads.configure(snapshot.wifiOnly, gb * 1024 ** 3)); }}
          style={[styles.limit, { borderColor: snapshot.limitBytes === gb * 1024 ** 3 ? colors.accent : colors.border }]}><Label>{gb} GB</Label></MotionPressable>)}</View>
        <ActionButton label="Remove all downloads" secondary disabled={busy || snapshot.items.length === 0} onPress={() => setConfirmRemove(true)} />
        </MotionScene>}
      </View>
      {current && !embedded ? <View style={[styles.card, material.panel]}><Label tone="secondary">Now playing</Label><Label style={styles.bold}>{current.title}</Label>
        <ActionButton label={playing.status === 'playing' ? 'Pause' : 'Resume'} secondary disabled={busy}
          onPress={() => { void act(() => playing.status === 'playing' ? playback.pause() : playback.play()); }} /></View> : null}
    </>}
    {message ? <Notice error message={message} /> : null}
  </View>;
  function row(item: DownloadItem) {
    const state = item.state === 'complete' ? 'Available offline' : item.state === 'queued' ? 'Queued'
      : item.state === 'downloading' ? item.totalBytes > 0 ? `${formatBytes(item.downloadedBytes)} of ${formatBytes(item.totalBytes)}` : 'Preparing file'
      : downloadMessage(item.error) ?? 'Waiting to retry';
    return <View style={[styles.row, { borderColor: colors.border }]}>
      <View style={styles.identity}>
        <Artwork entityId={item.trackId} kind={item.resourceKind === 'episode' ? 'podcast-episodes' : 'tracks'}
          title={item.title} mediaKind={item.mediaKind} size={60}
          release={(!item.mediaKind || item.mediaKind === 'music') && item.artist && item.album ? { artist: item.artist, title: item.album } : undefined} />
        <View style={styles.grow}><Label numberOfLines={2} style={styles.bold}>{item.title}</Label>
          {item.artist ? <Label numberOfLines={1} tone="secondary">{item.artist}</Label> : null}
          <Label tone={item.state === 'error' ? 'error' : 'secondary'}>{state}</Label></View>
      </View>
      <View style={styles.actions}>
        {item.state === 'complete' ? <ActionButton label="Play offline" disabled={busy} onPress={() => {
          if (item.mediaKind === 'audiobook' || item.mediaKind === 'podcast') router.navigate({ pathname: '/', params: { offlineId: item.id, offlineRequest: uuid.v4() } });
          else void act(() => downloads.play(item.id));
        }} />
          : item.state === 'error' || item.state === 'waiting' ? <ActionButton label="Retry" disabled={busy} onPress={() => { void act(() => downloads.retry(item.id)); }} /> : null}
        <ActionButton label="Remove" secondary disabled={busy} onPress={() => { void act(async () => {
          if (current?.id === item.trackId) await playback.stop();
          return downloads.remove(item.id);
        }); }} />
      </View>
    </View>;
  }
  return <SafeAreaView style={[styles.screen, material.backdrop]} edges={embedded ? [] : ['top', 'bottom', 'left', 'right']}>
    <FlatList data={snapshot.items} keyExtractor={item => item.id} ListHeaderComponent={header}
      contentContainerStyle={styles.list} renderItem={({ item }) => row(item)}
      ListEmptyComponent={checked && snapshot.available && !readError ? <Label tone="secondary">Choose Download from a track in your library. Queued downloads resume when the connection and storage allow.</Label> : undefined} />
    <SheetConfirmation visible={confirmRemove} title="Remove all downloads?"
      message="This removes saved files from this device. Your server library stays intact." confirmLabel="Remove downloads"
      destructive onCancel={() => setConfirmRemove(false)}
      onConfirm={() => { setConfirmRemove(false); void act(async () => { await playback.stop(); return downloads.clear(); }); }} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  storageControls: { gap: 14 }, meter: { height: 6, borderRadius: 3, overflow: 'hidden' },
  screen: { flex: 1 }, list: { paddingHorizontal: 20, paddingBottom: 28, width: '100%', maxWidth: 820, alignSelf: 'center' },
  header: { gap: 16, paddingBottom: 24 }, back: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  card: { padding: 16, borderRadius: 13, gap: 14 }, row: { paddingVertical: 18, borderTopWidth: 1, gap: 8 },
  bold: { fontWeight: '600' }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  switchRow: { flexDirection: 'row', gap: 16, alignItems: 'center' }, grow: { flex: 1 },
  limit: { minHeight: 48, minWidth: 64, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', padding: 10 },
});
