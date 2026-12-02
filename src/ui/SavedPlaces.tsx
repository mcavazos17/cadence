import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { SavedPlacesContext } from '../listening/use-spoken-progress';
import { ActionButton, Label, Notice, Title } from './components';
import { GlassSheet, SheetFlatList } from './GlassSheet';
import { useCadenceTheme } from './theme';

export function SavedPlaces({ context }: { context: SavedPlacesContext }) {
  const { colors } = useCadenceTheme();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const lock = useRef(false);
  const entity = `${context.entity.kind}/${context.entity.id}`;
  useEffect(() => { setOpen(false); setError(undefined); }, [entity]);

  async function restore(place: SavedPlacesContext['alternatives'][number]) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError(undefined);
    try { await place.restore(); setOpen(false); }
    catch (failure) {
      const explanation = failure instanceof Error && /^(Open this title|The playing part changed)/.test(failure.message)
        ? failure.message : 'Could not open this saved place. Try again.';
      setError(explanation);
    } finally { lock.current = false; setBusy(false); }
  }

  return <>
    <ActionButton secondary label="Saved places" onPress={() => { setError(undefined); setOpen(true); }} />
    <GlassSheet visible={open} accessibilityLabel="Dismiss saved places" onRequestClose={() => setOpen(false)}>
      <SheetFlatList data={context.alternatives} keyExtractor={item => item.id} contentContainerStyle={styles.list}
        ListHeaderComponent={<View style={styles.header}>
          <Title>Saved places</Title>
          <View style={[styles.row, styles.current, { backgroundColor: colors.surface }]}>
            <View style={styles.text}><Label>This phone</Label><Label tone="secondary">{context.current}</Label></View>
            <Label style={{ color: colors.accent }}>Current place</Label>
          </View>
        </View>}
        renderItem={({ item }) => <View style={[styles.row, { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
          <View style={styles.text}><Label>{item.source}</Label><Label tone="secondary">{item.label}</Label></View>
          <ActionButton secondary label={item.completed ? 'Keep finished' : 'Go to place'} accessibilityLabel={`${item.completed ? 'Keep finished' : 'Go to place'} · ${item.label}`}
            disabled={busy} onPress={() => void restore(item)} />
        </View>}
        ListFooterComponent={<View style={styles.footer}>
          {error && <Notice error message={error} />}
          <Label tone="secondary">{context.alternatives.length ? 'Your previous place is kept when you switch.' : 'Other saved positions will appear here.'}</Label>
          <ActionButton label="Done" onPress={() => setOpen(false)} />
        </View>} />
    </GlassSheet>
  </>;
}
const styles = StyleSheet.create({
  list: { paddingHorizontal: 20, paddingBottom: 20 }, header: { gap: 14 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: 12 },
  current: { borderRadius: 12, paddingHorizontal: 12 }, text: { flexGrow: 1, flexBasis: 145, gap: 4 },
  footer: { gap: 14, paddingTop: 14 },
});
