import React, { useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import type { SpokenEntry } from '../session/spoken';
import { ActionButton, IconButton, Label, Notice, Title } from './components';
import { Icon } from './Icons';
import { MotionPressable } from './Motion';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { useCadenceTheme } from './theme';
import { FeedSubscription } from './FeedSubscription';
import { SpokenArtwork } from './SpokenArtwork';
import { DirectoryCover } from './DirectoryCover';
import { PodcastDirectory } from './PodcastDirectory';
import { defaultPodcast, starterPodcasts, type PodcastChoice } from '../podcasts/starter-directory';
import { starterCovers } from '../podcasts/covers';
import { PodcastLandingData, type PodcastListState } from './podcast-landing-data';
import { spokenTime } from './spoken-presentation';

export interface PodcastLandingProps {
  data: PodcastLandingData;
  active?: boolean; busy?: boolean; playError?: string;
  onDirectoryChange?: (open: boolean) => void;
  onPlayEpisode?: (feed: SpokenEntry, episode: SpokenEntry) => void;
  capabilities: readonly string[];
  onOpen: (entry: SpokenEntry) => void;
  onEpisode: (feed: SpokenEntry, episode: SpokenEntry) => void;
  onImport: () => void;
  onDownloads?: () => void;
  onCheckServer?: () => void | Promise<void>;
}
function ShowShelf({ title, state, onOpen, onRetry, onMore, onHelp, onDownloads }: { title: string; state: PodcastListState; onOpen: (entry: SpokenEntry) => void; onRetry: () => void; onMore?: () => void; onHelp?: () => void; onDownloads?: () => void }) {
  const { colors } = useCadenceTheme();
  return <View style={styles.section}>
    <View style={styles.sectionHeader}><Title style={styles.shelfHeading}>{title}</Title>{onDownloads ? <IconButton name="download" label="Open Downloads" onPress={onDownloads} /> : null}<IconButton name={onHelp ? 'plus' : 'refresh'} label={onHelp ? 'How to import podcast files' : 'Refresh subscriptions'} onPress={onHelp || onRetry} /></View>
    {state.error ? <Notice error message={state.error} action={onRetry} actionLabel="Try again" /> : null}
    {state.loading && !state.items.length ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /><Label tone="secondary">Loading {title.toLowerCase()}…</Label></View> : null}
    {!state.loading && !state.error && !state.items.length ? <Label tone="secondary">{onHelp ? 'Add your own episode files with the private server importer.' : 'Follow a show to see new episodes here.'}</Label> : null}
    <FlatList horizontal data={state.items} keyExtractor={item => item.id} showsHorizontalScrollIndicator={false}
      initialNumToRender={5} maxToRenderPerBatch={5} windowSize={3} contentContainerStyle={styles.shelf}
      renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`Open ${item.title}`} onPress={() => onOpen(item)} style={({ pressed }) => [styles.show, { opacity: pressed ? .7 : 1 }]}>
        <SpokenArtwork title={item.title} size={140} artworkRef={item.artworkRef} /><Label style={styles.showTitle} numberOfLines={3}>{item.title}</Label>{item.author || item.description ? <Label tone="secondary" style={styles.small} numberOfLines={2}>{item.author || item.description}</Label> : null}
      </Pressable>} />
    {state.next && onMore ? <ActionButton secondary label="Load more imported shows" busy={state.loading} onPress={onMore} /> : null}
  </View>;
}
export function PodcastLanding({ data, capabilities, onOpen, onEpisode, onImport, onDownloads, onCheckServer, active = true, busy, playError, onPlayEpisode, onDirectoryChange }: PodcastLandingProps) {
  const { colors, reducedMotion } = useCadenceTheme();
  const state = useSyncExternalStore(data.subscribe, data.getSnapshot);
  const rss = capabilities.includes('podcast-rss'), imported = capabilities.includes('spoken-collections');
  const canSubscribe = rss && capabilities.includes('feed-subscriptions');
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null), restored = useRef(false), checking = useRef(false);
  const [section, setSection] = useState<'discover' | 'library'>(() => rss || imported ? data.section : 'discover');
  const [choice, setChoice] = useState<PodcastChoice>(), [adding, setAdding] = useState(false), [customUrl, setCustomUrl] = useState('');
  const [message, setMessage] = useState<string>(), [checkBusy, setCheckBusy] = useState(false), [checkError, setCheckError] = useState<string>();
  const [followed, setFollowed] = useState<{ id: string; title?: string }>();
  const [submitting, setSubmitting] = useState(false);
  const starter = choice && starterPodcasts.find(entry => entry.feedUrl === choice.feedUrl);
  const jump = (y: number) => scroll.current?.scrollTo({ y, animated: !reducedMotion });
  const selectSection = (value: 'discover' | 'library') => { data.section = value; data.scrollOffset = 0; setSection(value); onDirectoryChange?.(value === 'discover'); jump(0); };
  const add = (entry?: PodcastChoice) => { setChoice(entry); setCustomUrl(entry?.feedUrl || ''); setAdding(true); setMessage(undefined); setFollowed(undefined); };
  async function checkServer() {
    if (!onCheckServer || checking.current) return;
    checking.current = true; setCheckBusy(true); setCheckError(undefined);
    try { await onCheckServer(); } catch { setCheckError('Your server could not be checked. Try again when connected.'); }
    finally { checking.current = false; setCheckBusy(false); }
  }
  return <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}
    onScroll={event => { data.scrollOffset = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={100}
    onContentSizeChange={() => { if (!restored.current) { restored.current = true; scroll.current?.scrollTo({ y: data.scrollOffset, animated: false }); } }}>
    {section === 'discover' ? <View style={styles.sectionHeader}><IconButton name="back" label="Back to my podcasts" onPress={() => selectSection('library')} /><Title style={styles.shelfHeading}>Discover podcasts</Title></View> : null}
    {playError ? <Notice error message={playError} /> : null}
    {message ? <Notice message={message} action={followed ? () => onOpen(state.feeds.items.find(feed => feed.id === followed.id) || { id: followed.id, title: followed.title || 'Podcast', kind: 'feed' }) : undefined} actionLabel="Open show" /> : null}
    {adding ? <GlassSheet visible={active} accessibilityLabel="Dismiss feed editor" dismissDisabled={submitting} onRequestClose={() => setAdding(false)}>
          <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.addSection}>
          <View style={styles.sectionHeader}><Title style={styles.shelfHeading}>{choice ? 'Follow show' : 'Add RSS feed'}</Title>
            <IconButton name="close" label="Close feed editor" disabled={submitting} onPress={() => setAdding(false)} /></View>
      {choice ? <View style={styles.selected}>{starter ? <Image accessible={false} source={starterCovers[starter.id]} style={styles.featuredCover} /> : <DirectoryCover artwork={choice.artwork} size={64} />}<View style={styles.copy}><Title style={styles.sectionTitle}>{choice.title}</Title><Label tone="secondary">{choice.publisher}</Label>{starter ? <Label tone="secondary" style={styles.small}>{starter.description}</Label> : null}</View></View> : null}
      {canSubscribe ? <FeedSubscription key={choice?.feedUrl || 'custom'} initiallyOpen initialUrl={choice?.feedUrl || customUrl} initialTitle={choice?.title} hideHeading onBusyChange={setSubmitting}
        onSubscribed={id => setFollowed({ id, title: choice?.title })}
        onClose={() => setAdding(false)} onChange={() => { setAdding(false); selectSection('library'); setMessage('Added to your subscriptions. Episodes are loading below.'); void data.refreshFeeds(); }} /> : <>
        {!choice ? <><Label style={styles.showTitle}>Your RSS feed address</Label><TextInput accessibilityLabel="Podcast RSS feed address" value={customUrl} onChangeText={setCustomUrl} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={4096} placeholder="https://…/feed.xml" placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface }]} /></> : null}
        <Notice message="You can browse podcasts now. Update Cadence Server to subscribe and load episodes here; then check the server again. Your selected feed stays on this screen." />
        {onCheckServer ? <ActionButton label="Check server again" icon="refresh" busy={checkBusy} onPress={() => void checkServer()} /> : null}
        {checkError ? <Notice error message={checkError} /> : null}<ActionButton secondary label="Close" onPress={() => setAdding(false)} />
      </>}
          </SheetScrollView>
    </GlassSheet> : null}
    <View style={{ display: section === 'discover' ? 'flex' : 'none' }}><PodcastDirectory embedded onSelect={add} onCustomUrl={() => add()} disabled={false} /></View>
    <View style={[styles.library, { display: section === 'library' ? 'flex' : 'none' }]}>
      {!rss && !imported ? <View style={styles.section}><Label tone="secondary">Update your server to follow shows and play their episodes here.</Label><ActionButton label="Discover shows" icon="search" onPress={() => selectSection('discover')} />{onCheckServer ? <ActionButton label="Check server again" icon="refresh" busy={checkBusy} onPress={() => void checkServer()} /> : null}{checkError ? <Notice error message={checkError} /> : null}<ActionButton secondary label="How to add podcast files" onPress={onImport} /></View> : <>
        {rss ? <ShowShelf title="Subscriptions" onDownloads={onDownloads} state={state.feeds} onOpen={onOpen} onRetry={() => void data.refreshFeeds()} /> : <Notice message="Update Cadence Server to add RSS subscriptions alongside your imported shows." action={onCheckServer ? () => void checkServer() : undefined} actionLabel="Check server again" />}
        {rss && !adding && !state.feeds.items.length && !state.feeds.loading && !state.feeds.error ? <View style={styles.section}>
          <Title style={styles.sectionTitle}>Featured show</Title>
          <Pressable accessibilityRole="button" accessibilityLabel={`Explore ${defaultPodcast.title}`} onPress={() => add(defaultPodcast)}
            style={({ pressed }) => [styles.featured, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? .75 : 1 }]}>
            <Image accessible={false} source={starterCovers[defaultPodcast.id]} style={styles.featuredCover} />
            <View style={styles.copy}><Label style={styles.showTitle}>{defaultPodcast.title}</Label>
              <Label tone="secondary" style={styles.small}>{defaultPodcast.description}</Label></View>
            <Icon name="chevron" size={18} color={colors.secondary} />
          </Pressable>
        </View> : null}
        {rss && state.feeds.items.length ? <View style={styles.section}><Title style={styles.sectionTitle}>Latest episodes</Title>
          {state.recent.items.map(({ episode, feed }) => <View key={episode.id} style={[styles.episode, { borderBottomColor: colors.border }]}>
            <MotionPressable accessibilityRole="button" accessibilityLabel={`Open ${episode.title} from ${feed.title}`} onPress={() => onEpisode(feed, episode)} style={styles.episodeMain}>
              <SpokenArtwork title={feed.title} size={56} artworkRef={episode.artworkRef || feed.artworkRef} />
              <View style={styles.copy}><Label numberOfLines={2} style={styles.showTitle}>{episode.title}</Label>
                <Label numberOfLines={1} tone="secondary" style={styles.small}>{[feed.title, episode.durationSeconds ? spokenTime(episode.durationSeconds) : undefined].filter(Boolean).join(' · ')}</Label>
                {episode.publishedUtc && Number.isFinite(Date.parse(episode.publishedUtc)) ? <Label tone="secondary" style={styles.small}>{new Date(episode.publishedUtc).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Label> : null}
              </View>
            </MotionPressable>
            {onPlayEpisode ? <IconButton name="play" label={`Play ${episode.title}`} disabled={busy} onPress={() => onPlayEpisode(feed, episode)} /> : null}
          </View>)}
          {state.recent.loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /><Label tone="secondary">Checking episode previews…</Label></View> : null}
          {state.recent.failed.length ? <Notice message="Some episode previews could not be loaded. Your other shows are still available." action={data.retryRecent} actionLabel="Retry previews" /> : null}
          {!state.recent.loading && !state.recent.items.length && !state.recent.failed.length ? <Label tone="secondary">These shows do not have episodes yet. Open a show to refresh its episode list.</Label> : null}
          {state.recent.checked < state.feeds.items.length ? <ActionButton secondary label="Preview more shows" busy={state.recent.loading} onPress={data.moreRecent} /> : null}
        </View> : null}
        <View style={styles.section}>
          <MotionPressable accessibilityRole="button" accessibilityLabel="Discover shows" onPress={() => selectSection('discover')} style={styles.sectionHeader}>
            <Title style={styles.shelfHeading}>Discover shows</Title><Icon name="chevron" size={20} color={colors.accent} />
          </MotionPressable>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
            {starterPodcasts.slice(0, 6).map(show => <MotionPressable key={show.id} accessibilityRole="button" accessibilityLabel={`Explore ${show.title} podcast`}
              onPress={() => add(show)} style={styles.discoverShow}><Image source={starterCovers[show.id]} style={styles.discoverCover} /><Label numberOfLines={2} style={styles.shelfName}>{show.title}</Label></MotionPressable>)}
          </ScrollView>
          <ActionButton secondary icon="plus" label="Add RSS feed" onPress={() => add()} />
        </View>
        {imported ? <ShowShelf title="Imported shows" onDownloads={rss ? undefined : onDownloads} state={state.shows} onOpen={onOpen} onRetry={() => void data.refreshShows()} onMore={() => void data.moreShows()} onHelp={onImport} /> : <View style={styles.section}><Title style={styles.sectionTitle}>Your own episode files</Title><Label tone="secondary">Update your server to import podcast files into this library.</Label><ActionButton secondary label="How to add podcast files" onPress={onImport} /></View>}
      </>}
    </View>
  </ScrollView>;
}
const styles = StyleSheet.create({
  episodeMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  discoverShow: { width: 104, gap: 6 }, discoverCover: { width: 104, height: 104, borderRadius: 10 }, shelfName: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  page: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 32, gap: 16 }, heading: { flexDirection: 'row', alignItems: 'center', gap: 8 }, title: { fontSize: 27, lineHeight: 34, flex: 1 },
  jumps: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, borderBottomWidth: StyleSheet.hairlineWidth }, jump: { minHeight: 48, justifyContent: 'center', borderBottomWidth: 2 }, addLink: { minHeight: 48, justifyContent: 'center', marginLeft: 'auto' }, addSection: { padding: 18, gap: 10 }, selected: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  copy: { flex: 1, minWidth: 0, gap: 3 }, section: { gap: 12 }, sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, sectionTitle: { fontSize: 21, lineHeight: 28, flexShrink: 1 }, shelfHeading: { flex: 1, fontSize: 21, lineHeight: 28 },
  featured: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12 }, featuredCover: { width: 64, height: 64, borderRadius: 6 },
  shelf: { gap: 16, paddingBottom: 4 }, show: { width: 140, gap: 8 }, showTitle: { fontSize: 16, lineHeight: 23, fontWeight: '600' }, small: { fontSize: 13, lineHeight: 20 }, loading: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 12 },
  library: { gap: 24 }, episode: { flexDirection: 'row', gap: 14, alignItems: 'center', paddingVertical: 8, minHeight: 72, borderBottomWidth: StyleSheet.hairlineWidth },
  input: { minHeight: 52, borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 16, lineHeight: 23 },
});
