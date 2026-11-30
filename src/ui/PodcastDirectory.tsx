import React, { useEffect, useRef, useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { MotionPressable } from './Motion';
import { starterCovers } from '../podcasts/covers';
import { DirectoryCover } from './DirectoryCover';
import { searchPublicPodcasts } from '../discovery/native';
import { applePodcastPreview, directoryChoice, filterStarterPodcasts, podcastCategories, starterPodcasts, type PodcastCategory, type PodcastChoice } from '../podcasts/starter-directory';
import { ActionButton, Label, Notice, SectionHeading } from './components';
import { Icon } from './Icons';
import { useCadenceTheme } from './theme';
export type { PodcastChoice } from '../podcasts/starter-directory';

type SearchState = { term: string; status: 'loading' | 'ready' | 'failed' | 'address'; items: readonly PodcastChoice[] };

/** A bounded section in the caller's vertical scroll. Browsing never fetches. */
export function PodcastDirectory({ onSelect, onCustomUrl, disabled = false, embedded = false }: {
  onSelect: (choice: PodcastChoice) => void; onCustomUrl: () => void; disabled?: boolean; embedded?: boolean;
}) {
  const { colors } = useCadenceTheme();
  const [query, setQuery] = useState(''), [category, setCategory] = useState<PodcastCategory>('All');
  const [expanded, setExpanded] = useState(false), [publicSearch, setPublicSearch] = useState<SearchState>();
  const [previewError, setPreviewError] = useState(false);
  const pending = useRef<AbortController | undefined>(undefined), generation = useRef(0);
  useEffect(() => () => { generation.current++; pending.current?.abort(); }, []);
  const entries = filterStarterPodcasts(query, category);
  const shown = expanded ? entries : entries.slice(0, 2);
  const publicItems = publicSearch?.items.filter(choice => !shown.some(starter => starter.feedUrl === choice.feedUrl));
  function changeQuery(value: string) {
    generation.current++; pending.current?.abort(); pending.current = undefined;
    setQuery(value); setExpanded(false); setPublicSearch(undefined);
  }
  async function search() {
    const term = query.trim();
    if (term.length < 2 || term.length > 120) return;
    if (/[a-z][a-z0-9+.-]*:\/\//i.test(term)) { setPublicSearch({ term: '', status: 'address', items: [] }); return; }
    const request = ++generation.current;
    pending.current?.abort(); const abort = new AbortController(); pending.current = abort;
    setPublicSearch({ term, status: 'loading', items: [] });
    try {
      const items = await searchPublicPodcasts(term, abort.signal);
      if (request === generation.current && !abort.signal.aborted) {
        const byFeed = new Map(items.map(directoryChoice).map(choice => [choice.feedUrl, choice]));
        setPublicSearch({ term, status: 'ready', items: [...byFeed.values()].slice(0, 12) });
      }
    } catch {
      if (request === generation.current && !abort.signal.aborted) setPublicSearch({ term, status: 'failed', items: [] });
    } finally { if (request === generation.current) pending.current = undefined; }
  }
  async function preview(choice: PodcastChoice) {
    const url = applePodcastPreview(choice.appleUrl);
    if (!url) return;
    setPreviewError(false);
    try { await Linking.openURL(url); } catch { setPreviewError(true); }
  }
  function card(choice: PodcastChoice, starter = starterPodcasts.find(entry => entry.feedUrl === choice.feedUrl)) {
    const apple = applePodcastPreview(choice.appleUrl);
    return <View key={choice.feedUrl} style={[styles.card, { borderColor: colors.border }]}>
      <View style={styles.identity}>
        {starter ? <Image accessible={false} source={starterCovers[starter.id]} style={styles.symbol} /> : <DirectoryCover artwork={choice.artwork} />}
        <View style={styles.copy}><Label style={styles.cardTitle}>{choice.title}</Label><Label tone="secondary" style={styles.publisher}>{choice.publisher}{starter ? ` · ${starter.category}` : ''}</Label></View>
      </View>
      {starter ? <Label tone="secondary" style={styles.description}>{starter.description}</Label> : null}
      <View style={styles.actions}>
        <MotionPressable accessibilityRole="button" accessibilityLabel={`Subscribe to ${choice.title}`} accessibilityState={{ disabled }} disabled={disabled}
          onPress={() => onSelect(choice)} style={[styles.subscribe, { backgroundColor: colors.soft, opacity: disabled ? .45 : 1 }]}>
          <Icon name="plus" color={colors.accent} size={18} /><Label tone="accent" style={styles.actionLabel}>Subscribe</Label>
        </MotionPressable>
        {apple ? <MotionPressable accessibilityRole="link" accessibilityLabel={`Preview ${choice.title} on Apple Podcasts`} onPress={() => void preview(choice)} style={styles.preview}>
          <Label tone="secondary" style={styles.previewLabel}>Preview on Apple Podcasts</Label><Icon name="chevron" color={colors.secondary} size={15} />
        </MotionPressable> : null}
      </View>
    </View>;
  }
  return <View style={styles.section}>
    {!embedded ? <SectionHeading title="Discover podcasts" /> : null}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categories}>
      {podcastCategories.map(value => <MotionPressable key={value} accessibilityRole="tab" accessibilityLabel={`${value} podcasts`} accessibilityState={{ selected: category === value }}
        onPress={() => { setCategory(value); setExpanded(false); }} style={[styles.category, { backgroundColor: category === value ? colors.soft : 'transparent', borderColor: category === value ? colors.accent : colors.border }]}>
        <Label tone={category === value ? 'accent' : 'secondary'} style={styles.categoryLabel}>{value}</Label>
      </MotionPressable>)}
    </ScrollView>
    <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Icon name="search" color={colors.secondary} size={21} />
      <TextInput accessibilityLabel="Find a podcast" placeholder="Show, publisher or topic" placeholderTextColor={colors.secondary}
        value={query} onChangeText={changeQuery} maxLength={120} returnKeyType="search" onSubmitEditing={() => void search()}
        autoCapitalize="none" autoCorrect={false} selectionColor={colors.accent} style={[styles.input, { color: colors.text }]} />
    </View>
    {!embedded || query.trim().length >= 2 ? <Label tone="secondary" style={styles.hint}>Browse the collection offline. Search Apple Podcasts for more shows.</Label> : null}
    {query.trim().length >= 2 || !embedded ? <View style={styles.searchActions}>
      {query.trim().length >= 2 ? <ActionButton secondary icon="search" label="Search Apple Podcasts" busy={publicSearch?.status === 'loading'} onPress={() => void search()} style={styles.searchButton} /> : null}
      {!embedded ? <ActionButton secondary icon="plus" label="Add RSS URL" onPress={onCustomUrl} style={styles.searchButton} /> : null}
    </View> : null}
    <View>{shown.map(entry => card(entry, entry))}</View>
    {!entries.length ? <Label tone="secondary">No collection matches. Try another topic, search Apple Podcasts, or add an RSS URL.</Label> : entries.length > 2 ?
      <ActionButton secondary label={expanded ? 'Show fewer podcasts' : `Show all ${entries.length} podcasts`} onPress={() => setExpanded(!expanded)} /> : null}
    {previewError ? <Notice error message="The podcast preview could not be opened. You can still subscribe in Cadence." /> : null}
    {publicSearch ? <View style={styles.results}>
      <View style={styles.resultsHeading}><Label accessibilityRole="header" style={styles.resultTitle}>Apple Podcasts results</Label><MotionPressable accessibilityRole="button" accessibilityLabel="Clear Apple Podcasts results" onPress={() => { generation.current++; pending.current?.abort(); setPublicSearch(undefined); }} style={styles.clear}><Label tone="accent">Clear</Label></MotionPressable></View>
      {publicSearch.term ? <Label tone="secondary" style={styles.hint}>{`For “${publicSearch.term}” · Public search by Apple Podcasts`}</Label> : null}
      {publicSearch.status === 'address' ? <Notice message="Use Add RSS feed for a feed address. Addresses are not sent to public search." action={onCustomUrl} actionLabel="Add RSS feed" /> : publicSearch.status === 'loading' ? <Label accessibilityLiveRegion="polite" tone="secondary">Searching…</Label> : publicSearch.status === 'failed' ?
        <Notice error message="Public search is unavailable. Check your connection or browse the bundled collection." action={() => void search()} actionLabel="Try search again" /> : publicItems?.length ?
          publicItems.map(choice => card(choice)) : <Label accessibilityLiveRegion="polite" tone="secondary">{publicSearch.items.length ? 'The matching shows are in the collection above.' : 'No public shows found. Try another title or add its RSS address.'}</Label>}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 12 }, search: { flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 54, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14 },
  input: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 23, paddingVertical: 13 }, hint: { fontSize: 13, lineHeight: 19 },
  searchActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, searchButton: { flexGrow: 1 },
  categories: { gap: 8, paddingVertical: 2 }, category: { minHeight: 48, paddingHorizontal: 17, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }, categoryLabel: { fontSize: 14, fontWeight: '600' },
  card: { paddingVertical: 18, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth }, identity: { flexDirection: 'row', gap: 13, alignItems: 'center' },
  symbol: { width: 68, height: 68, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }, copy: { flex: 1, minWidth: 0, gap: 2 },
  cardTitle: { fontSize: 18, lineHeight: 24, fontWeight: '600' }, publisher: { fontSize: 13, lineHeight: 19 }, description: { fontSize: 14, lineHeight: 21 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }, subscribe: { minHeight: 48, paddingHorizontal: 15, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  actionLabel: { fontWeight: '600', fontSize: 14 }, preview: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 4, flexShrink: 1 }, previewLabel: { fontSize: 12, flexShrink: 1, lineHeight: 18 },
  results: { gap: 8, marginTop: 8 }, resultsHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 }, resultTitle: { fontWeight: '600', fontSize: 18, flex: 1 }, clear: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 10 },
});
