import type { SearchHelp } from '../discovery/search-help';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, BackHandler, StyleSheet, useWindowDimensions, View } from 'react-native';
import { FlatList, ScrollView } from './DockScroll';
import { uuid } from 'expo';
import { MusicRequestsModel } from '../music-requests/model';
import { isAlbumProvider, releaseQuery, requestIsPlayable, requestPlaybackBlocks, requestProgress, type MusicCandidate, type MusicRequest, type MusicRequestActions, type RequestKind, type RequestProvider } from '../music-requests/types';
import { ActionButton, Artwork, durationLabel, IconButton, Label, Notice, Title } from './components';
import { reviewedCandidates, type ProviderReview } from '../music-requests/catalog-review';
import { MusicCatalogSearch } from './MusicCatalogSearch';
import { CandidatePreview } from './CandidatePreview';
import { DiscoveryArtwork, DiscoveryReleaseProfile, ArtistProfile } from './ArtistProfile';
import { SongLookup } from './SongLookup';
import { AlbumImportReview } from './AlbumImportReview';
import { ArtistCatalog, type ArtistRoute } from './ArtistCatalog';
import type { CatalogEntry } from '../session/catalog';
import type { SongRelease } from '../metadata/provider';
import { Icon } from './Icons';
import { MotionPressable, MotionScene } from './Motion';
import { useCadenceTheme } from './theme';

interface PanelProps {
  help?: SearchHelp;
  actions?: MusicRequestActions; mode: 'discover' | 'requests'; query: string; onRequests: () => void; searchAttempt?: number;
  libraryItems?: CatalogEntry[]; review?: ProviderReview; albumLookup?: string; preferredSong?: string; onSongAlbum?: (release: SongRelease) => void; onBrowseArtists?: () => void;
}
export function MusicRequestsPanel({ help, libraryItems, actions, mode, query, onRequests, searchAttempt = 0, albumLookup, preferredSong, onSongAlbum }: PanelProps) {
  const { colors } = useCadenceTheme();
  if (!actions?.enabled) return <View style={styles.unavailable}><Icon name="music" size={32} color={colors.accent} />
    <Title style={styles.emptyTitle}>Music requests</Title><Label tone="secondary">Enable music requests on your Cadence Server to find missing tracks and albums here. Your existing music is ready in Library.</Label>
    {actions?.checkServer ? <ActionButton secondary label="Check server again" icon="refresh" onPress={() => void actions.checkServer?.()} /> : null}
  </View>;
  if (mode === 'discover' && onSongAlbum && !albumLookup) return <MusicCatalogSearch help={help} key={actions.scopeKey} attempt={searchAttempt} query={query} libraryItems={libraryItems}
    actions={actions} onRequests={onRequests}
    renderProvider={(review, browseArtists) => <EnabledRequests key={JSON.stringify([actions.scopeKey, review])} actions={actions} mode="discover" query={review.term}
      review={review} preferredSong={review.preferredSong} onRequests={onRequests} onSongAlbum={onSongAlbum} onBrowseArtists={browseArtists} />} />;
  return <EnabledRequests key={actions.scopeKey} actions={actions} mode={mode} query={query} onRequests={onRequests} searchAttempt={searchAttempt} albumLookup={albumLookup} preferredSong={preferredSong} onSongAlbum={onSongAlbum} />;
}

function EnabledRequests({ actions, mode, query, onRequests, searchAttempt, albumLookup, preferredSong, onSongAlbum, onBrowseArtists, review }: PanelProps & { actions: MusicRequestActions }) {
  const [songQuery, setSongQuery] = useState<string>();
  const [artistRoute, setArtistRoute] = useState<ArtistRoute>();
  const [expanded, setExpanded] = useState<string>();
  const [artistDetail, setArtistDetail] = useState<string>();
  const { colors } = useCadenceTheme();
  const [model] = useState(() => new MusicRequestsModel(actions, () => uuid.v4()));
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [providerChoice, setProviderChoice] = useState<RequestProvider>(), [kindChoice, setKindChoice] = useState<RequestKind>(preferredSong ? 'track' : 'album');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [playError, setPlayError] = useState(false), [playingRequest, setPlayingRequest] = useState<{ id: string; startIndex: number }>();
  const playPending = useRef(false);
  const provider = state.options?.providers.find(item => item.id === providerChoice) ?? (albumLookup ? state.options?.providers.find(item => isAlbumProvider(item.id)) : undefined) ?? state.options?.providers[0];
  const kind = provider?.kinds.includes(kindChoice) ? kindChoice : provider?.kinds[0];
  useEffect(() => { model.activate(); void model.loadOptions(); return () => model.dispose(); }, [model]);
  useEffect(() => { const listener = AppState.addEventListener('change', value => setForeground(value === 'active')); return () => listener.remove(); }, []);
  const searchTerm = albumLookup && provider && isAlbumProvider(provider.id) ? releaseQuery(provider.id, albumLookup) : review?.preferredSong && kind === 'track' ? review.preferredSong : query;
  const releaseReview = useMemo(() => {
    if (review?.album && review.artist) return review;
    if (albumLookup && isAlbumProvider(provider?.id)) return { term: query, album: query, releaseGroupId: albumLookup, preferredSong };
  }, [albumLookup, provider?.id, query, preferredSong, review]);
  useEffect(() => {
    setExpanded(undefined); setArtistDetail(undefined); setSongQuery(undefined); setArtistRoute(undefined);
    if (mode === 'discover' && provider && kind && (releaseReview || query.trim().length >= 2)) void model.search(provider.id, kind, searchTerm, false, releaseReview);
    else if (mode === 'discover') model.clearSearch();
  }, [mode, provider?.id, kind, query, searchTerm, state.options?.allowed, model, searchAttempt, releaseReview]);
  useEffect(() => { if (mode === 'requests' && !state.requestsLoaded) void model.loadRequests(); }, [mode, model]);
  useEffect(() => {
    if (!foreground || mode !== 'requests') return;
    void model.poll();
    const timer = setInterval(() => void model.poll(), Math.max(15, state.options?.pollAfterSeconds ?? 15) * 1000);
    return () => clearInterval(timer);
  }, [mode, foreground, state.options?.pollAfterSeconds, model]);
  async function play(request: MusicRequest, startIndex = 0) {
    if (!requestIsPlayable(request) || playPending.current) return;
    playPending.current = true;
    setPlayError(false); setPlayingRequest({ id: request.id, startIndex });
    try { await actions.onPlayReady(request, startIndex); } catch { setPlayError(true); }
    finally { playPending.current = false; setPlayingRequest(undefined); }
  }
  function playbackButtons(request: MusicRequest) {
    return <View style={styles.header}>{requestPlaybackBlocks(request).map(block => <ActionButton key={block.startIndex} label={block.label} icon="play"
      onPress={() => void play(request, block.startIndex)} busy={playingRequest?.id === request.id && playingRequest.startIndex === block.startIndex}
      disabled={!!playingRequest && (playingRequest.id !== request.id || playingRequest.startIndex !== block.startIndex)} />)}</View>;
  }
  const reviewed = !!releaseReview;
  const matches = reviewedCandidates(state.search.items, releaseReview);
  function candidateRow(candidate: MusicCandidate) {
    const id = state.submitted[candidate.candidateId], request = state.requests.find(item => item.id === id);
    const isOpen = expanded === candidate.candidateId || expanded == null && matches.length === 1 && matches[0]?.candidateId === candidate.candidateId;
    const facts = [candidate.releaseType || (candidate.kind === 'album' ? 'Album' : 'Song'), candidate.year,
      candidate.kind === 'track' ? candidate.albumTitle : undefined,
      candidate.trackCount ? candidate.trackCount + (candidate.trackCount === 1 ? ' song' : ' songs') : undefined,
      candidate.durationSeconds ? durationLabel(candidate.durationSeconds) : undefined].filter(Boolean).join(' · ');
    return <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <MotionPressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
        accessibilityLabel={`Details for ${candidate.title} by ${candidate.artist}. ${facts}`}
        onPress={() => { setExpanded(isOpen ? '' : candidate.candidateId); setArtistDetail(undefined); }}
        style={styles.identity}>
        <DiscoveryArtwork title={candidate.title} id={candidate.musicBrainzReleaseGroupId ?? (albumLookup && state.search.items.length === 1 ? albumLookup : undefined)} /><View style={styles.copy}>
          <Label style={styles.rowTitle}>{candidate.title}</Label><Label>{candidate.artist || 'Unknown artist'}</Label>
          <Label tone="secondary" style={styles.small}>{facts}</Label>
        </View><Icon name={isOpen ? 'down' : 'chevron'} size={19} color={colors.secondary} />
      </MotionPressable>
      <CandidatePreview key={candidate.candidateId} candidate={candidate} preferredSong={albumLookup || matches.some(row => row.candidateId === candidate.candidateId) ? preferredSong : undefined} />
      {isOpen ? <View style={[styles.details, { backgroundColor: colors.surface }]}>
        {candidate.genres?.length ? <Label tone="secondary" style={styles.small}>{candidate.genres.join(' · ')}</Label> : null}
        {candidate.description ? <Label>{candidate.description}</Label> : null}
        {candidate.musicBrainzReleaseGroupId ? <DiscoveryReleaseProfile id={candidate.musicBrainzReleaseGroupId} /> : null}
        {candidate.artist && isAlbumProvider(provider?.id) && onSongAlbum ? <ActionButton secondary
          label={'Explore ' + candidate.artist} onPress={() => setArtistRoute({ name: candidate.artist,
            exact: candidate.musicBrainzArtistId ? { id: candidate.musicBrainzArtistId, name: candidate.artist, detail: '' } : undefined })} /> : null}
        {candidate.artist ? <ActionButton secondary label={artistDetail === candidate.candidateId ? 'Hide artist details' : 'About ' + candidate.artist}
          onPress={() => setArtistDetail(artistDetail === candidate.candidateId ? undefined : candidate.candidateId)} /> : null}
        {artistDetail === candidate.candidateId ? candidate.artistDescription ? <Label>{candidate.artistDescription}</Label> :
          <ArtistProfile artistId={'discovery:' + (candidate.musicBrainzArtistId ?? candidate.artist)} name={candidate.artist}
            knownAlbums={candidate.kind === 'album' ? [candidate.title] : candidate.albumTitle ? [candidate.albumTitle] : []} verifiedMusicBrainzId={candidate.musicBrainzArtistId} /> : null}
        {request ? <><Label tone="accent">{requestProgress(request).title}</Label>{requestIsPlayable(request) ? playbackButtons(request) : <ActionButton secondary label="View request" onPress={onRequests} />}</>
          : <ActionButton icon="plus" label={candidate.kind === 'album' ? 'Request album' : 'Request track'} disabled={!state.options?.allowed}
            busy={state.submitting.includes(candidate.candidateId)} onPress={() => void model.create(candidate)} />}
      </View> : null}
    </View>;
  }
  const offersSongLookup = !review?.album && mode === 'discover' && isAlbumProvider(provider?.id) && query.trim().length >= 2 && !albumLookup && !!onSongAlbum && state.options?.allowed;
  if (mode === 'discover' && artistRoute && onSongAlbum && state.options?.allowed) return <ArtistCatalog route={artistRoute}
    onClose={() => setArtistRoute(undefined)} actions={actions} onRequests={onRequests} onBrowsePublic={onBrowseArtists} renderRelease={release =>
      <EnabledRequests key={release.groupId} actions={actions} mode="discover" query={release.album} albumLookup={release.groupId} preferredSong={release.song}
        onRequests={onRequests} />} />;
  if (offersSongLookup && songQuery === query && onSongAlbum) {
    return <SongLookup key={query} query={query} onSelect={onSongAlbum} onClose={() => setSongQuery(undefined)} />;
  }
  const canPage = mode === 'discover' && !!provider && !!kind && state.search.nextOffset !== undefined;
  const moreResults = () => { if (canPage) void model.search(provider.id, kind, searchTerm, true, releaseReview); };
  if (mode === 'requests') return <RequestQueue requests={state.requests} loading={state.requestsLoading}
    loaded={state.requestsLoaded} error={state.requestsError} hasMore={!!state.nextCursor}
    refresh={() => void model.loadRequests()} refreshOne={id => void model.refreshRequest(id)} more={() => void model.loadRequests(true)}
    playbackButtons={playbackButtons} playError={playError} actions={actions} onUpdate={model.observeRequest} />;
  const hideEmpty = !!(state.optionsLoading || state.optionsError || !state.options?.allowed || !provider || state.search.error);
  const prompt = !reviewed && query.trim().length < 2;
  const showSpinner = state.search.loading || !prompt && state.search.query !== searchTerm;
  return <FlatList<MusicCandidate> data={reviewed ? matches : state.search.items} keyExtractor={item => item.candidateId}
    renderItem={({ item }) => candidateRow(item)} contentContainerStyle={styles.content}
    keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" initialNumToRender={10} maxToRenderPerBatch={10} windowSize={5}
    onEndReachedThreshold={0.4} onEndReached={() => {
      const current = model.getSnapshot().search;
      if (!reviewed && foreground && !current.loading && !current.error && state.search.nextOffset === current.nextOffset) moreResults();
    }}
    ListHeaderComponent={<View style={styles.header}>
      {state.optionsLoading ? <ActivityIndicator color={colors.accent} accessibilityLabel="Checking music requests" /> : null}
      {state.optionsError ? <Notice error message={state.optionsError} action={() => void model.loadOptions()} actionLabel="Try again" /> : null}
      <>
        {state.options && !state.options.allowed ? <Notice message="This device has not been allowed to find or request new music. Existing requests remain in Requests." action={() => void model.loadOptions()} actionLabel="Check access again" /> : null}
        {state.options?.providers.length === 0 ? <Notice message="No music request service is configured on your server yet." /> : null}
        {state.options && state.options.providers.length > 1 ? <View style={styles.choices}>{state.options.providers.map(item => <MotionPressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: item.id === provider?.id }} onPress={() => setProviderChoice(item.id)} style={[styles.choice, { borderColor: provider?.id === item.id ? colors.accent : colors.border }]}><Label tone={provider?.id === item.id ? 'accent' : 'secondary'}>{item.label}</Label></MotionPressable>)}</View> : null}
        {provider && provider.kinds.length > 1 && (!reviewed || preferredSong) ? <View style={styles.choices}>{provider.kinds.map(value => <MotionPressable key={value} accessibilityRole="tab" accessibilityState={{ selected: kind === value }} onPress={() => setKindChoice(value)} style={[styles.choice, { borderColor: kind === value ? colors.accent : colors.border }]}><Label tone={kind === value ? 'accent' : 'secondary'}>{value === 'album' ? 'Albums' : 'Songs'}</Label></MotionPressable>)}</View> : null}
        {offersSongLookup ? <ActionButton secondary icon="music" label="Find this song’s album on MusicBrainz" onPress={() => setSongQuery(query)} /> : null}
        {offersSongLookup ? <ActionButton secondary label="Browse artists" onPress={onBrowseArtists ?? (() => setArtistRoute({ name: query }))} /> : null}
        {review?.preferredSong && provider && !provider.kinds.includes('track') ? <Label tone="secondary">Your server requests the album containing this song.</Label> : null}
        {(reviewed ? matches : state.search.items).length ? <Title style={styles.resultsTitle}>{kind === 'album' ? 'Albums' : 'Songs'}</Title> : null}
        {state.search.error && !canPage ? <Notice error message={state.search.error} action={provider && kind ? () => void model.search(provider.id, kind, searchTerm, false, releaseReview) : undefined} actionLabel="Try again" /> : null}
        {state.submitError ? <Notice error message={state.submitError.message} action={state.submitError.requestsLabel ? onRequests : undefined} actionLabel={state.submitError.requestsLabel} /> : null}
      </>
      {playError ? <Notice error message="This music could not be played. Refresh the request to check that its indexed files are still available." /> : null}
    </View>}
    ListEmptyComponent={hideEmpty ? undefined : <View style={styles.empty}>{showSpinner ? <ActivityIndicator color={colors.accent} accessibilityLabel={reviewed ? 'Finding the selected release' : 'Loading music requests'} /> : <>
      <Title style={styles.emptyTitle}>{prompt ? 'Find music to add' : reviewed ? (canPage ? 'More releases to check' : 'This release wasn’t found') : 'No matching releases'}</Title>
      <Label tone="secondary">{prompt ? 'Search by title or artist.' : reviewed ? (canPage ? 'Continue checking your server for this release.' : 'Your server returned no matching edition for this artist and title.') : isAlbumProvider(provider?.id) ? 'Try an album title or use song lookup to find its release.' : 'Try the artist and release title together.'}</Label>
    </>}</View>}
    ListFooterComponent={canPage && !state.search.loading ? state.search.error ? <Notice error message={state.search.error} action={moreResults} actionLabel="Try again" /> : <ActionButton secondary label={reviewed ? 'Check more releases' : 'More results'} onPress={moreResults} /> : undefined}
  />;
}
type QueueProps = {
  actions: MusicRequestActions;
  requests: MusicRequest[]; loading: boolean; loaded: boolean; error?: string; playError: boolean;
  refreshOne(id: string): void; onUpdate(request: MusicRequest): void; hasMore: boolean; refresh(): void; more(): void; playbackButtons(request: MusicRequest): React.ReactElement;
};

function RequestQueue({ requests, loading, loaded, error, playError, hasMore, refresh, refreshOne, more, playbackButtons, actions, onUpdate }: QueueProps) {
  const { colors } = useCadenceTheme();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [selection, setSelection] = useState<string>();
  const wide = width >= 570 && fontScale < 1.45;
  const selected = requests.find(request => request.id === selection) ?? (wide ? requests[0] : undefined);
  useEffect(() => {
    if (wide || !selected) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { setSelection(undefined); return true; });
    return () => back.remove();
  }, [wide, selected?.id]);
  const details = selected && requestProgress(selected);
  const selectedReady = selected && requestIsPlayable(selected);
  const attention = selected?.status === 'failed' || selected?.status === 'needs_review';
  return <View style={styles.queue} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {(wide || !selected) && <View style={[styles.queueList, wide && { flex: .86, borderRightWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}>
      <FlatList data={requests} keyExtractor={request => request.id} contentContainerStyle={styles.queueContent}
        refreshing={loading && loaded} onRefresh={refresh} onEndReachedThreshold={.35}
        onEndReached={() => { if (hasMore && !loading && !error) more(); }}
        ListHeaderComponent={<View style={styles.queueHead}><Label tone="secondary" style={styles.sectionName}>REQUEST ACTIVITY</Label>
          <IconButton name="refresh" label="Refresh requests" onPress={refresh} disabled={loading} /></View>}
        renderItem={({ item }) => {
          const current = selected?.id === item.id;
          return <MotionPressable accessibilityRole="button" accessibilityState={{selected: current}}
            accessibilityLabel={item.title + ', ' + item.artist + '. ' + requestProgress(item).title}
            onPress={() => setSelection(item.id)} style={[styles.queueRow, { backgroundColor: current ? colors.soft : 'transparent',
              borderColor: current ? colors.highlight : 'transparent' }]}>
            <Artwork title={item.title} size={52} kind="albums" entityId={item.playable?.albumId}
              release={item.artist ? {artist: item.artist, title: item.title} : undefined} />
            <View style={styles.copy}><Label numberOfLines={2} style={styles.rowTitle}>{item.title}</Label>
              <Label tone={requestIsPlayable(item) ? 'accent' : 'secondary'} style={styles.small}>{requestProgress(item).title}</Label></View>
            <Icon name="chevron" color={current ? colors.highlight : colors.secondary} size={17} />
          </MotionPressable>;
        }}
        ListEmptyComponent={!error ? loading || !loaded ? <ActivityIndicator color={colors.accent} /> :
          <View style={styles.empty}><Title style={styles.emptyTitle}>No requests yet</Title><Label tone="secondary">Choose a release in Find music to see its progress here.</Label></View> : undefined}
        ListFooterComponent={error ? <Notice error message={error} action={refresh} actionLabel="Retry" /> : hasMore ?
          <ActionButton secondary label="More requests" onPress={more} busy={loading} /> : undefined} />
    </View>}
    {selected && details ? <MotionScene variant="push" animateOnMount destination={selected.id} style={styles.queueDetail}>
      <ScrollView key={selected.id} contentContainerStyle={styles.queueDetailBody}>
        {!wide && <View style={styles.queueHead}><IconButton name="back" label="Back to requests" onPress={() => setSelection(undefined)} />
          <IconButton name="refresh" label="Refresh request status" onPress={() => refreshOne(selected.id)} disabled={loading} /></View>}
        <View style={styles.identity}><Artwork title={selected.title} size={wide ? 84 : 78} kind="albums" entityId={selected.playable?.albumId}
          release={selected.artist ? {artist:selected.artist, title:selected.title} : undefined} />
          <View style={styles.copy}><Title style={styles.emptyTitle}>{selected.title}</Title><Label tone="secondary">{selected.artist}</Label></View></View>
        <View style={styles.timeline}>
          <View style={[styles.timelineLine, {backgroundColor:colors.border}]} />
          <QueueEvent title="Requested" date={selected.createdUtc} icon="check" />
          <QueueEvent title={details.title} date={selected.updatedUtc} icon={selectedReady ? 'check' : attention ? 'info' : 'refresh'} active />
        </View>
        {selected.provider === 'quarry' && selected.kind === 'album' && selected.status === 'needs_review' && selected.errorCode === 'quarry_import_requires_review' ?
          <AlbumImportReview key={selected.id} request={selected} actions={actions} onUpdate={onUpdate} /> :
          details.detail && <Notice message={details.detail} error={attention} />}
        {selected.status === 'needs_review' && selected.kind === 'track' && selected.errorCode === 'whole_album_required' && selected.albumFallbackId &&
          <AlbumFallback key={selected.id} group={selected.albumFallbackId} actions={actions} refresh={refresh} />}
        {playError && <Notice error message="Playback could not start. Refresh the request to check its files." />}
        {error && !wide && <Notice error message={error} action={() => refreshOne(selected.id)} actionLabel="Retry" />}
        {selectedReady && playbackButtons(selected)}
        <CandidatePreview candidate={selected} />
      </ScrollView>
    </MotionScene> : null}
  </View>;
}
function AlbumFallback({ group, actions, refresh }: {group: string; actions: MusicRequestActions; refresh(): void}) {
  const [candidates, setCandidates] = useState<MusicCandidate[]>([]), [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false), [submitted, setSubmitted] = useState(false);
  const busy = useRef(false), operations = useRef(new Map<string,string>());
  async function review(candidate?: MusicCandidate) {
    if (busy.current) return;
    busy.current = true; setPending(true); setNotice('');
    try {
      if (!candidate) {
        const page = await actions.search('quarry', 'album', releaseQuery('quarry', group));
        const exact = page.items.filter(c => c.kind === 'album' && c.musicBrainzReleaseGroupId?.toLowerCase() === group.toLowerCase());
        setCandidates(exact);
        if (!exact.length) setNotice('This release is no longer available for request.');
      } else {
        const operation = operations.current.get(candidate.candidateId) || uuid.v4();
        operations.current.set(candidate.candidateId, operation);
        await actions.create(operation, candidate.candidateId);
        setSubmitted(true); setNotice('Full album requested.'); refresh();
      }
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not check the release.'); }
    finally { busy.current = false; setPending(false); }
  }
  return <View style={styles.empty}>
    {!submitted && (candidates.length ? candidates.map(c => <ActionButton key={c.candidateId}
      label={'Download full album: ' + c.title + ' · ' + c.artist + (c.trackCount ? ' · ' + c.trackCount + ' tracks' : '')}
      disabled={pending} onPress={() => void review(c)} />)
      : <ActionButton secondary label="Review full album" disabled={pending} onPress={() => void review()} />)}
    {!!notice && <Label>{notice}</Label>}
  </View>;
}
function QueueEvent({ title, date, icon, active }: { title: string; date: string; icon: 'check'|'refresh'|'info'; active?: boolean }) {
  const { colors } = useCadenceTheme();
  return <View style={styles.event}><View style={[styles.eventIcon, {backgroundColor: active ? colors.accent : colors.raised}]}>
    <Icon name={icon} size={15} color={active ? colors.onAccent : colors.text} /></View>
    <View style={styles.copy}><Label style={styles.statusLabel}>{title}</Label>
      <Label tone="secondary" style={styles.small}>{new Date(date).toLocaleString()}</Label></View>
  </View>;
}
const styles = StyleSheet.create({
  queue: { flex: 1, flexDirection: 'row', minHeight: 0 }, queueList: { flex: 1, minWidth: 0 },
  queueContent: { paddingHorizontal: 12, paddingBottom: 24 }, queueHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionName: { fontSize: 11, letterSpacing: 1.2, fontWeight: '700' }, queueRow: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: 8, marginVertical: 2, borderWidth: 1.5, borderRadius: 12 },
  queueDetail: { flex: 1, minWidth: 0 }, queueDetailBody: { padding: 18, gap: 16 },
  timeline: { paddingVertical: 7, gap: 20 }, timelineLine: { position: 'absolute', left: 13, top: 21, bottom: 26, width: 2 },
  event: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 }, eventIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  resultsTitle: { fontSize: 20, lineHeight: 26 }, details: { borderRadius: 14, padding: 16, gap: 12 },
  content: { paddingHorizontal: 20, paddingBottom: 32 }, header: { gap: 12, paddingVertical: 8 }, choices: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  choice: { minHeight: 48, borderWidth: 1, borderRadius: 24, justifyContent: 'center', paddingHorizontal: 17 }, provider: { fontSize: 12, flexShrink: 1, marginLeft: 4 },
  row: { paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 }, identity: { flexDirection: 'row', alignItems: 'center', gap: 14 }, copy: { flex: 1, gap: 3 },
  rowTitle: { fontSize: 18, lineHeight: 25, fontWeight: '600' }, status: { flexDirection: 'row', gap: 7, alignItems: 'center' }, statusLabel: { flexShrink: 1, minWidth: 0, fontWeight: '600', fontSize: 14, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 20 }, updated: { fontSize: 11, lineHeight: 17 }, empty: { gap: 12, paddingVertical: 24 }, emptyTitle: { fontSize: 23, lineHeight: 30 },
  unavailable: { padding: 24, gap: 16 },
});
