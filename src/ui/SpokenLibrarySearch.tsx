import React, { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { SpokenEntry } from '../session/spoken';
import { ActionButton, IconButton, Label, Notice, Title } from './components';
import type { SpokenBrowserActions } from './SpokenBrowser';
import { SpokenArtwork } from './SpokenArtwork';
import { useCadenceTheme } from './theme';
import { useSpokenShelf } from './use-spoken-shelf';

export function SpokenLibrarySearch({ kind, actions, offlineBooks, onOpen, onBack }: {
  kind: 'books' | 'podcasts'; actions: SpokenBrowserActions; offlineBooks: readonly SpokenEntry[];
  onOpen: (entry: SpokenEntry) => void; onBack: () => void;
}) {
  const [query, setQuery] = useState('');
  const { colors, material } = useCadenceTheme();
  const books = kind === 'books';
  const imported = !actions.offline && actions.capabilities.includes('spoken-collections');
  const collections = useSpokenShelf(books ? 'books' : 'shows', imported, actions.request);
  const feeds = useSpokenShelf('feeds', !books && !actions.offline && actions.capabilities.includes('podcast-rss'), actions.request);
  const text = query.trim().toLocaleLowerCase();
  const { pager, state } = collections;
  useEffect(() => {
    if (text && state.next && !state.loadingMore && !state.error) void pager.more();
  }, [text, state.next, state.loadingMore, state.error, pager]);
  const items = actions.offline && books ? offlineBooks : [...state.items, ...feeds.state.items];
  const rows = items.filter(item => [item.title, item.author].some(value => value?.toLocaleLowerCase().includes(text)));
  const error = state.error || feeds.state.error;
  const loading = state.loading || state.loadingMore || feeds.state.loading;
  const label = books ? 'Search your audiobooks' : 'Search your podcasts';
  return <View style={styles.page}>
    <View style={styles.heading}><IconButton name="back" label="Close library search" onPress={onBack} /><Title>My library</Title></View>
    <TextInput accessibilityLabel={label} placeholder={label} value={query} onChangeText={setQuery} autoFocus
      maxLength={160} returnKeyType="search" autoCorrect={false} placeholderTextColor={colors.secondary}
      style={[material.pill, styles.input, {color: colors.text}]} />
    {error && <Notice error message={error} action={() => {
      if (state.error) void (state.next ? pager.more() : pager.refresh());
      if (feeds.state.error) void feeds.pager.refresh();
    }} actionLabel="Try again" />}
    <FlatList data={rows} keyExtractor={item => item.kind + item.id} keyboardShouldPersistTaps="handled"
      ListEmptyComponent={error ? undefined : <Label tone="secondary">{loading ? 'Searching your library…' : 'No matches in your library.'}</Label>}
      ListFooterComponent={!text && state.next ? <ActionButton secondary busy={state.loadingMore} label="Load more" onPress={() => void pager.more()} /> : undefined}
      renderItem={({item}) => <Pressable accessibilityRole="button" onPress={() => onOpen(item)} style={styles.row}>
        <SpokenArtwork title={item.title} artworkRef={item.artworkRef} size={48} book={books} bookId={books ? item.id : undefined} />
        <View style={styles.copy}><Label numberOfLines={2}>{item.title}</Label>{!!item.author && <Label numberOfLines={2} tone="secondary">{item.author}</Label>}</View>
      </Pressable>} />
  </View>;
}
const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 18, gap: 12 }, heading: { flexDirection:'row', alignItems:'center', gap: 8 },
  input: { minHeight: 48, paddingHorizontal: 16, fontSize: 16 }, row: { flexDirection:'row', alignItems:'center', gap: 12, minHeight: 64, paddingVertical: 8 },
  copy: { flex: 1, minWidth: 0 },
});
