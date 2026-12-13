import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { FlatList } from './DockScroll';
import { songReleases } from '../metadata/native';
import { songReleaseKey, type SongRelease } from '../metadata/provider';
import { ActionButton, CollectionLink, Label, Notice } from './components';
import { useCadenceTheme } from './theme';

export function SongLookup({ query, onSelect, onClose }: {
  query: string; onSelect: (release: SongRelease) => void; onClose: () => void;
}) {
  const { colors } = useCadenceTheme();
  const [items, setItems] = useState<SongRelease[]>([]);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const next = useRef<number | undefined>(0);
  const pending = useRef(false), blocked = useRef(false), sequence = useRef(0);
  async function loadPage(retry = false) {
    const offset = next.current;
    if (pending.current || offset === undefined || blocked.current && !retry) return;
    const ticket = ++sequence.current;
    pending.current = true; blocked.current = false;
    setBusy(true); setFailed(false);
    try {
      const page = await songReleases(query, offset);
      if (sequence.current !== ticket) return;
      next.current = page.nextOffset;
      setItems(previous => [...new Map([...previous, ...page.items].map(row => [songReleaseKey(row), row])).values()]);
    } catch {
      if (sequence.current === ticket) { blocked.current = true; setFailed(true); }
    } finally {
      if (sequence.current === ticket) { pending.current = false; setBusy(false); }
    }
  }
  useEffect(() => {
    next.current = 0; pending.current = false; blocked.current = false;
    setItems([]); void loadPage();
    return () => { sequence.current++; };
  }, [query]);
  return <FlatList data={items} keyExtractor={songReleaseKey} contentContainerStyle={styles.content}
    keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" onEndReachedThreshold={0.4} onEndReached={() => void loadPage()}
    renderItem={({ item }) => <CollectionLink icon="music" title={item.song} detail={[item.artist, item.album, item.year].filter(Boolean).join(' · ')} onPress={() => onSelect(item)} />}
    ListHeaderComponent={<ActionButton secondary icon="back" label="Back to album results" onPress={onClose} />}
    ListEmptyComponent={!busy && !failed && next.current === undefined ? <Label tone="secondary">No releases found for this song title.</Label> : undefined}
    ListFooterComponent={busy ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading song results" /> :
      failed ? <Notice error message="Song lookup is unavailable. Try again or search by album title." action={() => void loadPage(true)} actionLabel="Retry song results" /> :
      next.current !== undefined ? <ActionButton secondary label="More song results" onPress={() => void loadPage()} /> : undefined} />;
}
const styles = StyleSheet.create({ content: { paddingHorizontal: 20, paddingVertical: 12, gap: 8 } });
