import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { GlassSheet, SheetFlatList } from './GlassSheet';
import { uuid } from 'expo';
import { session } from '../session/native';
import { SessionError } from '../session/client';
import type { Bookmark } from '../session/collection-wire';
import type { BookmarkContext } from '../listening/use-spoken-progress';
import { ActionButton, durationLabel, IconButton, Label, Notice, Title } from './components';
import { useCadenceTheme } from './theme';

/** Explicit server bookmarks use revision checks; listening position remains locally journaled. */
export function Bookmarks({ context, compact = false }: { context: BookmarkContext; compact?: boolean }) {
  const { colors } = useCadenceTheme();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Bookmark[]>([]), [next, setNext] = useState<string>();
  const [error, setError] = useState<string>(), [name, setName] = useState('');
  const [editing, setEditing] = useState<Bookmark>();
  const generation = useRef(0), lock = useRef(false);
  const scope = `${context.entity.kind}:${context.entity.id}`;
  useEffect(() => { ++generation.current; setItems([]); setNext(undefined); setOpen(false); setEditing(undefined); setName(''); }, [scope]);
  useEffect(() => () => { ++generation.current; }, []);
  async function act(task: (current: () => boolean) => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(undefined);
    const version = generation.current;
    try { await task(() => version === generation.current); }
    catch (failure) { if (version === generation.current) setError(failure instanceof SessionError && failure.code === 'collection_conflict'
      ? 'This bookmark changed elsewhere. Refresh before editing it again.' : 'Bookmarks could not be updated. Check your connection and try again.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function load(more = false) {
    await act(async current => {
      const after = more ? next : undefined;
      const page = await session.bookmarks(context.entity, after);
      if (!current()) return;
      setItems(previous => [...new Map([...(more ? previous : []), ...page.items].filter(item => !item.deleted).map(item => [item.id, item])).values()]);
      setNext(page.nextCursor === after ? undefined : page.nextCursor);
    });
  }
  function save(deleted = false, item = editing) {
    const captured = { ...context }, label = name.trim();
    void act(async current => {
      const updated = await session.setBookmark(captured.entity, item?.id ?? uuid.v4(), {
        baseRevision: item?.revision ?? 0, partId: item?.partId ?? captured.partId,
        positionMs: item?.positionMs ?? captured.positionMs, label: item && deleted ? item.label : label, deleted,
      });
      if (!current()) return;
      setItems(previous => updated.deleted ? previous.filter(value => value.id !== updated.id)
        : [updated, ...previous.filter(value => value.id !== updated.id)]);
      setEditing(undefined); setName('');
    });
  }
  const show = () => { setOpen(true); void load(); };
  return <>{compact ? <IconButton name="bookmark" label="Bookmarks" onPress={show} /> : <ActionButton secondary label="Bookmarks" onPress={show} />}
    <GlassSheet visible={open} accessibilityLabel="Dismiss bookmarks" onRequestClose={() => setOpen(false)}>
      <SheetFlatList data={items} keyExtractor={item => item.id} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={<View style={styles.form}>
      <View style={styles.header}><Title>Bookmarks</Title><IconButton name="close" label="Close bookmarks" onPress={() => setOpen(false)} /></View>
      <Label tone="secondary">{editing ? 'Rename bookmark' : `Save this position · ${durationLabel(context.positionMs / 1000)}`}</Label>
      <TextInput accessibilityLabel="Bookmark label" placeholder="Optional label" placeholderTextColor={colors.secondary} value={name} onChangeText={setName} maxLength={256} style={[styles.input, { color: colors.text, borderColor: colors.border }]} />
      <ActionButton label={editing ? 'Save label' : 'Add bookmark'} busy={busy} onPress={() => save()} />
      {editing ? <ActionButton secondary label="Cancel edit" onPress={() => { setEditing(undefined); setName(''); }} /> : null}
      {error ? <Notice error message={error} action={() => void load()} actionLabel="Refresh" /> : null}
        </View>}
        ListEmptyComponent={<Label tone="secondary">Save a passage you want to return to.</Label>}
        renderItem={({ item }) => <View style={[styles.row, { borderBottomColor: colors.border }]}><Label>{item.label || 'Saved passage'} · {durationLabel(item.positionMs / 1000)}</Label>
          <View style={styles.actions}><ActionButton secondary label="Play" busy={busy} onPress={() => void act(async current => { await context.jump(item.partId, item.positionMs); if (current()) setOpen(false); })} /><ActionButton secondary label="Rename" onPress={() => { setEditing(item); setName(item.label); }} /><ActionButton secondary label="Remove" busy={busy} onPress={() => save(true, item)} /></View></View>}
        ListFooterComponent={next ? <ActionButton secondary label="Load more bookmarks" busy={busy} onPress={() => void load(true)} /> : undefined} />
    </GlassSheet></>;
}
const styles = StyleSheet.create({ list: { paddingHorizontal: 20, paddingBottom: 20 }, form: { gap: 14, paddingBottom: 14 }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, input: { borderWidth: 1, borderRadius: 8, padding: 14, minHeight: 48 }, row: { paddingVertical: 16, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } });
