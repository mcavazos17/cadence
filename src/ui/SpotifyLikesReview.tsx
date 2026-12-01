import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { youtubeWatchUrl } from '../music-requests/youtube';
import type {
  RecordingReview,
  RecordingReviewApi,
  RecordingReviewCandidate,
  RecordingReviewPage,
} from '../session/liked-review';
import { ActionButton, durationLabel, IconButton, Label } from './components';
import { Icon } from './Icons';
import { SkeletonBlock, SkeletonGroup } from './LoadingSkeleton';
import { SpotifyReviewCover, ReviewVideo } from './SpotifyReviewMedia';
import { SpotifyReviewPicker } from './SpotifyReviewPicker';
import { useCadenceTheme } from './theme';
import { historyDate, historyLabel } from './spotify-history-label';
import type { HistoryReviewOrder } from '../session/liked-review';

type Route = 'queue' | 'detail' | 'choose';
type Filter = 'pending' | 'failed' | 'importing' | 'imported' | 'declined';
interface Props {
  api: RecordingReviewApi;
  supportsHistory?: boolean;
  rediscovery?: boolean;
  onBack(): void;
  onAllSongs?(): void;
}
const statusText: Record<Filter, string> = {
  pending: 'Ready to review',
  failed: 'Import failed',
  importing: 'Importing',
  imported: 'Imported',
  declined: 'Declined',
};
const activityLabels: Record<Filter, string> = {
  pending: 'To review',
  failed: 'Failed',
  importing: 'Importing',
  imported: 'Imported',
  declined: 'Declined',
};
function month(label?: string) {
  if (!label) return 'Date unavailable';
  if (/ago|today|yesterday/i.test(label)) return 'Recently liked';
  const m =
    /^([A-Za-z]+)\s+\d{1,2},?\s+(\d{4})$/.exec(label) ||
    /^(\d{4})-(\d{2})-\d{2}/.exec(label);
  if (!m) return label;
  const names = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  if (/^\d/.test(m[1]!)) return (names[Number(m[2]) - 1] || '') + ' ' + m[1];
  return (
    (names.find((n) => n.toLowerCase().startsWith(m[1]!.toLowerCase())) ||
      m[1]) +
    ' ' +
    m[2]
  );
}
function reason(error: unknown) {
  return error && typeof error === 'object' && 'code' in error
    ? error.code
    : undefined;
}
function rowStatus(item: RecordingReview) {
  return item.status === 'pending' && !item.candidate
    ? 'Needs a video'
    : statusText[item.status];
}

export function SpotifyLikesReview({
  api,
  onBack,
  onAllSongs,
  supportsHistory = false,
  rediscovery = false,
}: Props) {
  const { colors } = useCadenceTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const [sort, setSort] = useState<HistoryReviewOrder['sort']>(
    rediscovery ? 'plays' : 'rank',
  );
  const [scope, setScope] = useState<HistoryReviewOrder['filter']>(
    rediscovery ? 'rediscovery' : 'all',
  );
  const list = useCallback(
    (status: Filter, after: number | undefined, take: number) =>
      supportsHistory
        ? api.list(status, after, take, { sort, filter: scope })
        : api.list(status, after, take),
    [api, supportsHistory, sort, scope],
  );
  const [route, setRoute] = useState<Route>('queue'),
    [filter, setFilter] = useState<Filter>('pending');
  const [page, setPage] = useState<RecordingReviewPage>(),
    [loading, setLoading] = useState(false),
    [listError, setListError] = useState('');
  const [row, setRow] = useState<RecordingReview>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [videoMetadata, setVideoMetadata] =
    useState<RecordingReviewCandidate>();
  const [detailReady, setDetailReady] = useState(false),
    [attempt, setAttempt] = useState(0);
  const mounted = useRef(false),
    pageVersion = useRef(0),
    navVersion = useRef(0),
    loadingPage = useRef(false);
  const mutations = useRef(new Set<string>()),
    routeRef = useRef<Route>('queue');
  const activeId = useRef<string | undefined>(undefined);
  const navigate = (next: Route) => {
    routeRef.current = next;
    setRoute(next);
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      navVersion.current++;
      pageVersion.current++;
    };
  }, []);

  const load = useCallback(
    async (after?: number) => {
      if (after !== undefined && loadingPage.current) return;
      const version = ++pageVersion.current;
      loadingPage.current = true;
      setLoading(true);
      setListError('');
      try {
        const next = await list(filter, after, 45);
        if (!mounted.current || version !== pageVersion.current) return;
        setPage((previous) => {
          if (after === undefined || !previous) return next;
          const ids = new Set(previous.items.map((item) => item.id));
          return {
            ...next,
            items: [
              ...previous.items,
              ...next.items.filter((item) => !ids.has(item.id)),
            ],
          };
        });
      } catch (e) {
        if (mounted.current && version === pageVersion.current)
          setListError(
            reason(e) === 'review_unsupported'
              ? 'Update Cadence Server to use recording reviews.'
              : 'The review queue couldn’t load.',
          );
      } finally {
        if (mounted.current && version === pageVersion.current) {
          loadingPage.current = false;
          setLoading(false);
        }
      }
    },
    [list, filter],
  );
  useEffect(() => {
    setPage(undefined);
    void load();
  }, [load, attempt]);

  function returnQueue() {
    navVersion.current++;
    activeId.current = undefined;
    navigate('queue');
    setError('');
    setBusy(false);
    setRow(undefined);
    setAttempt((n) => n + 1);
  }
  const back = () => {
    if (routeRef.current === 'choose') {
      navVersion.current++;
      navigate('detail');
      setError('');
      setBusy(false);
      if (row) void open(row);
      return;
    }
    if (routeRef.current === 'detail') {
      returnQueue();
      return;
    }
    onBack();
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });
  async function open(item: RecordingReview) {
    const version = ++navVersion.current;
    activeId.current = item.id;
    navigate('detail');
    setRow(item);
    setError('');
    setBusy(mutations.current.has(item.id));
    setDetailReady(false);
    try {
      const current = await api.get(item.id);
      if (mounted.current && navVersion.current === version) {
        setRow(current);
        setDetailReady(true);
        setBusy(mutations.current.has(item.id));
      }
    } catch {
      if (mounted.current && navVersion.current === version)
        setError(
          'Couldn’t refresh this recording. Retry before choosing a source.',
        );
    }
  }
  async function next(item: RecordingReview, version: number) {
    const after = await list('pending', item.rank, 1);
    let candidate = after.items[0];
    if (!candidate) candidate = (await list('pending', undefined, 1)).items[0];
    if (!mounted.current || navVersion.current !== version) return;
    if (candidate && candidate.id !== item.id) void open(candidate);
    else returnQueue();
  }
  async function decide(
    action: 'replace' | 'approve' | 'decline',
    videoId?: string,
  ) {
    if (
      !row ||
      !detailReady ||
      !page?.canApprove ||
      mutations.current.has(row.id)
    )
      return;
    if (action === 'approve' && !row.candidate) return;
    const version = navVersion.current,
      item = row;
    mutations.current.add(item.id);
    setBusy(true);
    setError('');
    setNotice('');
    let saved: RecordingReview;
    try {
      if (action === 'replace' && videoId)
        saved = await api.replace(
          item.id,
          item.revision,
          youtubeWatchUrl(videoId),
        );
      else if (action === 'approve')
        saved = await api.approve(item.id, item.revision);
      else if (action === 'decline')
        saved = await api.decline(item.id, item.revision);
      else return;
    } catch (e) {
      if (!mounted.current || navVersion.current !== version) return;
      if (reason(e) === 'access_denied') {
        setPage((previous) => previous && { ...previous, canApprove: false });
        void load();
      }
      setDetailReady(false);
      try {
        const fresh = await api.get(item.id);
        if (!mounted.current || navVersion.current !== version) return;
        setRow(fresh);
        setDetailReady(true);
        navigate('detail');
        if (reason(e) === 'review_import_published') {
          setError(
            'The audio was saved. Use Retry import with this video to finish recording it in Cadence.',
          );
          return;
        }
        if (fresh.revision !== item.revision && fresh.status !== 'pending') {
          setNotice(fresh.title + ' · ' + rowStatus(fresh));
          return;
        }
        setError(
          reason(e) === 'review_conflict' || fresh.revision !== item.revision
            ? 'This recording changed. Review the latest choice before continuing.'
            : reason(e) === 'access_denied'
              ? 'This device needs permission to import music.'
              : 'The change couldn’t be confirmed. Check this recording before trying again.',
        );
      } catch {
        if (mounted.current && navVersion.current === version) {
          navigate('detail');
          setError(
            'Couldn’t confirm the change. Refresh this recording before trying again.',
          );
        }
      }
      return;
    } finally {
      mutations.current.delete(item.id);
      if (mounted.current && navVersion.current === version) setBusy(false);
      if (
        mounted.current &&
        navVersion.current !== version &&
        routeRef.current === 'queue'
      )
        setAttempt((n) => n + 1);
      if (
        mounted.current &&
        navVersion.current !== version &&
        routeRef.current === 'detail' &&
        activeId.current === item.id
      )
        void open(item);
    }
    if (!mounted.current || navVersion.current !== version) return;
    setRow(saved);
    navigate('detail');
    setDetailReady(true);
    if (action === 'replace') {
      setNotice('Video selected.');
      return;
    }
    setNotice(saved.title + ' · ' + rowStatus(saved));
    if (saved.status === 'failed' || saved.status === 'pending') return;
    try {
      await next(item, version);
    } catch {
      if (mounted.current && navVersion.current === version) returnQueue();
    }
  }
  if (route === 'choose' && row)
    return (
      <SpotifyReviewPicker
        key={row.id}
        api={api}
        row={row}
        onBack={back}
        onUse={(video, metadata) => {
          setVideoMetadata(metadata);
          void decide('replace', video);
        }}
        saving={busy}
        canEdit={!!page?.canApprove}
        error={error}
      />
    );
  const wide = width >= 660 && fontScale < 1.55;
  if (route === 'detail' && row) {
    const adjustable =
      row.status === 'pending' ||
      row.status === 'failed' ||
      row.status === 'declined';
    const actionable = row.status === 'pending' || row.status === 'failed';
    const compactFooter = height < 460 || fontScale > 1.7;
    const controls = (
      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        {!!error && (
          <Text
            accessibilityLiveRegion="polite"
            style={{ color: colors.error }}
          >
            {error}
          </Text>
        )}
        {!detailReady && error ? (
          <ActionButton
            label="Refresh recording"
            onPress={() => void open(row)}
          />
        ) : null}
        {actionable && !!row.candidate && (
          <ActionButton
            label={
              row.status === 'failed' ? 'Retry import' : 'Approve & import'
            }
            busy={busy}
            disabled={!detailReady || !page?.canApprove}
            onPress={() => void decide('approve')}
          />
        )}
        {actionable && (
          <Pressable
            accessibilityRole="button"
            disabled={busy || !detailReady || !page?.canApprove}
            onPress={() => void decide('decline')}
            style={styles.tertiary}
          >
            <Label style={styles.bold}>
              {row.candidate ? 'Decline this video' : 'Skip this song'}
            </Label>
          </Pressable>
        )}
        {!actionable && (
          <ActionButton
            secondary
            label="Back to missing songs"
            onPress={returnQueue}
          />
        )}
        {adjustable && !page?.canApprove && (
          <Label tone="secondary">
            This device can preview recordings. Music request permission is
            required to save decisions.
          </Label>
        )}
      </View>
    );
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <ScrollView
          contentContainerStyle={styles.detail}
          keyboardShouldPersistTaps="handled"
        >
          <IconButton
            label="Back to missing songs"
            name="back"
            onPress={back}
            style={styles.back}
          />
          <Text
            accessibilityRole="header"
            style={[styles.detailTitle, { color: colors.text }]}
          >
            Review match
          </Text>
          {!!notice && (
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: colors.secondary }}
            >
              {notice}
            </Text>
          )}
          <View style={[styles.comparison, wide && styles.columns]}>
            <View style={wide && styles.column}>
              <Text style={[styles.eyebrow, { color: colors.secondary }]}>
                LIKED ON SPOTIFY
              </Text>
              <View style={[styles.identity, wide && styles.wideIdentity]}>
                <SpotifyReviewCover
                  row={row}
                  size={wide ? 138 : Math.min(128, width * 0.32)}
                />
                <View style={styles.copy}>
                  <Text style={[styles.songTitle, { color: colors.text }]}>
                    {row.title}
                  </Text>
                  <Label tone="secondary">{row.artist}</Label>
                  {supportsHistory &&
                    !!historyLabel(row.historyPlays, row.historyMinutes) && (
                      <Label tone="secondary">
                        {historyLabel(row.historyPlays, row.historyMinutes)}
                      </Label>
                    )}
                  {supportsHistory && !!row.lastPlayedAt && (
                    <Label tone="secondary">
                      Last played on Spotify {historyDate(row.lastPlayedAt)}
                    </Label>
                  )}
                  <Label tone="secondary">
                    {[
                      row.album,
                      row.durationMs != null
                        ? durationLabel(Math.round(row.durationMs / 1000))
                        : undefined,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Label>
                </View>
              </View>
            </View>
            <View style={wide && styles.videoColumn}>
              <Text style={[styles.eyebrow, { color: colors.secondary }]}>
                YOUTUBE CANDIDATE
              </Text>
              {row.candidate ? (
                <>
                  <ReviewVideo
                    key={row.id + row.candidate.videoId}
                    candidate={
                      videoMetadata?.videoId === row.candidate.videoId
                        ? { ...row.candidate, ...videoMetadata }
                        : row.candidate
                    }
                    onSource={(title, channel) => {
                      if (row.candidate)
                        setVideoMetadata({ ...row.candidate, title, channel });
                    }}
                  />
                  <Text style={[styles.videoTitle, { color: colors.text }]}>
                    {(videoMetadata?.videoId === row.candidate.videoId &&
                      videoMetadata?.title) ||
                      row.candidate.title ||
                      'Selected YouTube video'}
                  </Text>
                  <Label tone="secondary">
                    {[
                      (videoMetadata?.videoId === row.candidate.videoId &&
                        videoMetadata?.channel) ||
                        row.candidate.channel,
                      'YouTube',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Label>
                  {!!row.candidate.caveat && (
                    <Label tone="secondary" style={styles.caveat}>
                      {row.candidate.caveat}
                    </Label>
                  )}
                </>
              ) : (
                <Label tone="secondary">
                  Choose a video to preview this recording.
                </Label>
              )}
              {adjustable && (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy || !detailReady}
                  onPress={() => {
                    setError('');
                    navigate('choose');
                  }}
                  style={styles.choose}
                >
                  <Text style={[styles.chooseText, { color: colors.accent }]}>
                    {!page?.canApprove
                      ? 'Browse other videos'
                      : row.candidate
                        ? 'Choose another video'
                        : 'Choose a video'}
                  </Text>
                  <Icon name="chevron" size={22} color={colors.accent} />
                </Pressable>
              )}
              {row.status !== 'pending' && (
                <Label tone={row.status === 'failed' ? 'error' : 'secondary'}>
                  {rowStatus(row)}
                </Label>
              )}
            </View>
          </View>
          {compactFooter && controls}
        </ScrollView>
        {!compactFooter && controls}
      </View>
    );
  }
  const items = page?.items ?? [];
  const hasDecisionCounts =
    page &&
    Object.entries(page.counts).some(
      ([status, count]) => status !== 'pending' && count > 0,
    );
  const pickFilter = (value: Filter) => {
    setNotice('');
    setFilter(value);
  };
  return (
    <FlatList
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.queue}
      data={items}
      keyExtractor={(item) => item.id}
      initialNumToRender={8}
      maxToRenderPerBatch={8}
      windowSize={3}
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (page?.nextAfter != null && !listError && !loadingPage.current)
          void load(page.nextAfter);
      }}
      ListHeaderComponent={
        <View style={styles.galleryHeader}>
          <View style={styles.heading}>
            <IconButton label="Go back" name="back" onPress={onBack} />
            <View style={styles.copy}>
              <Text
                accessibilityRole="header"
                style={[styles.title, { color: colors.text }]}
              >
                Liked Songs
              </Text>
              <Label tone="secondary">From Spotify</Label>
            </View>
          </View>
          <View
            accessibilityRole="tablist"
            style={[
              styles.tabs,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: false }}
              onPress={onAllSongs || onBack}
              style={styles.tab}
            >
              <Text style={[styles.tabText, { color: colors.text }]}>
                All songs
              </Text>
            </Pressable>
            <View
              accessible
              accessibilityRole="tab"
              accessibilityLabel="Missing in Cadence"
              accessibilityState={{ selected: true }}
              style={[styles.tab, { backgroundColor: colors.accent }]}
            >
              <Text
                style={[
                  styles.tabText,
                  styles.bold,
                  { color: colors.onAccent },
                ]}
              >
                Missing in Cadence
              </Text>
            </View>
          </View>
          {supportsHistory ? (
            <>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Missing song collection"
                style={styles.filters}
              >
                {(['all', 'rediscovery'] as const).map((key) => (
                  <Pressable
                    key={key}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: scope === key }}
                    onPress={() => {
                      setScope(key);
                      setNotice('');
                    }}
                    style={[
                      styles.filter,
                      {
                        borderColor:
                          scope === key ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <Label>
                      {key === 'all' ? 'All missing' : 'Rediscovery'}
                    </Label>
                  </Pressable>
                ))}
              </View>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Sort missing songs"
                style={styles.filters}
              >
                {(['rank', 'plays'] as const).map((key) => (
                  <Pressable
                    key={key}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: sort === key }}
                    onPress={() => {
                      setSort(key);
                      setNotice('');
                    }}
                    style={[
                      styles.filter,
                      {
                        borderColor:
                          sort === key ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <Label>
                      {key === 'rank' ? 'Date liked' : 'Most played'}
                    </Label>
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <View style={styles.date}>
              <View style={styles.sort}>
                <Label style={styles.bold}>Date liked</Label>
                <Icon name="down" size={15} color={colors.text} />
              </View>
              <Label tone="secondary">Newest first</Label>
            </View>
          )}
          {filter === 'pending' && items[0] && (
            <ActionButton
              label="Review next match"
              icon="play"
              onPress={() => void open(items[0]!)}
            />
          )}
          {supportsHistory && page && !hasDecisionCounts && (
            <Label tone="secondary">
              {page.counts.pending.toLocaleString() +
                (page.counts.pending === 1 ? ' song' : ' songs') +
                ' to review'}
            </Label>
          )}
          {!!page && hasDecisionCounts && (
            <View style={styles.filters}>
              {(Object.keys(activityLabels) as Filter[])
                .filter((k) => k === 'pending' || page.counts[k] > 0)
                .map((k) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: k === filter }}
                    key={k}
                    onPress={() => pickFilter(k)}
                    style={[
                      styles.filter,
                      {
                        borderColor:
                          k === filter ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <Label style={{ fontSize: 13 }}>
                      {activityLabels[k]} {page.counts[k]}
                    </Label>
                  </Pressable>
                ))}
            </View>
          )}
          {!!notice && (
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: colors.secondary }}
            >
              {notice}
            </Text>
          )}
        </View>
      }
      renderItem={({ item, index }) => (
        <View>
          {sort === 'rank' &&
            (index === 0 ||
              month(items[index - 1]?.dateLabel) !== month(item.dateLabel)) && (
              <View style={styles.month}>
                <Text
                  accessibilityRole="header"
                  style={[styles.monthText, { color: colors.text }]}
                >
                  {month(item.dateLabel)}
                </Text>
                <View
                  style={[styles.rule, { backgroundColor: colors.border }]}
                />
              </View>
            )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              item.title + ', ' + item.artist + ', ' + rowStatus(item)
            }
            onPress={() => void open(item)}
            style={[styles.row, { borderBottomColor: colors.border }]}
          >
            <SpotifyReviewCover row={item} size={width < 350 ? 54 : 66} />
            <View style={styles.copy}>
              <Text
                style={[styles.rowTitle, { color: colors.text }]}
                numberOfLines={2}
              >
                {item.title}
              </Text>
              <Label tone="secondary" numberOfLines={2}>
                {item.artist}
              </Label>
              {supportsHistory &&
                !!historyLabel(item.historyPlays, item.historyMinutes) && (
                  <Label tone="secondary" style={{ fontSize: 12 }}>
                    {historyLabel(item.historyPlays, item.historyMinutes)}
                  </Label>
                )}
              {(fontScale >= 1.4 || width < 340) && (
                <Label tone="secondary" style={{ fontSize: 12 }}>
                  {rowStatus(item)}
                </Label>
              )}
            </View>
            {fontScale < 1.4 && width >= 340 ? (
              <View
                style={[
                  styles.pill,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={{ color: colors.text, fontSize: 11 }}>
                  {rowStatus(item)}
                </Text>
              </View>
            ) : (
              <Icon name="chevron" color={colors.secondary} size={16} />
            )}
          </Pressable>
        </View>
      )}
      ListEmptyComponent={
        loading ? (
          <SkeletonGroup label="Loading missing songs">
            <SkeletonBlock style={styles.skeleton} />
            <SkeletonBlock style={styles.skeleton} />
            <SkeletonBlock style={styles.skeleton} />
          </SkeletonGroup>
        ) : !listError && page ? (
          <Label tone="secondary">
            {filter === 'pending'
              ? 'No recordings are waiting for review.'
              : 'No recordings in this view.'}
          </Label>
        ) : undefined
      }
      ListFooterComponent={
        <View style={styles.listFoot}>
          {!!listError && (
            <>
              <Label tone="error">{listError}</Label>
              <ActionButton
                secondary
                label="Retry loading"
                onPress={() => void load(page?.nextAfter ?? undefined)}
              />
            </>
          )}
          {loading && items.length > 0 && (
            <ActivityIndicator
              accessibilityLabel="Loading more songs"
              color={colors.accent}
            />
          )}
        </View>
      }
    />
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  queue: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 800,
  },
  galleryHeader: { gap: 15 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 26, fontWeight: '800' },
  tabs: { flexDirection: 'row', borderWidth: 1, borderRadius: 15, padding: 2 },
  tab: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 4,
    paddingVertical: 7,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: { fontSize: 15, textAlign: 'center' },
  bold: { fontWeight: '700' },
  date: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sort: { flexDirection: 'row', gap: 5, alignItems: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: {
    minHeight: 34,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 9,
    justifyContent: 'center',
  },
  month: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 20,
    marginBottom: 6,
  },
  monthText: { fontSize: 17, fontWeight: '800' },
  rule: { height: StyleSheet.hairlineWidth, flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 70,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowTitle: { fontSize: 17, fontWeight: '700' },
  pill: {
    maxWidth: 115,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  listFoot: { gap: 8, marginTop: 12 },
  skeleton: { height: 64, borderRadius: 8, marginVertical: 4 },
  detail: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 900,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 18,
    gap: 12,
  },
  back: { alignSelf: 'flex-start' },
  detailTitle: { fontSize: 32, fontWeight: '800', marginBottom: 8 },
  comparison: { gap: 24 },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 26 },
  column: { flex: 0.85, minWidth: 0 },
  videoColumn: { flex: 1.3, minWidth: 0 },
  eyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.7,
    marginBottom: 13,
  },
  identity: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  wideIdentity: { flexDirection: 'column', alignItems: 'flex-start' },
  songTitle: { fontSize: 22, fontWeight: '800' },
  videoTitle: {
    fontSize: 21,
    fontWeight: '800',
    marginTop: 10,
    marginBottom: 3,
  },
  caveat: { fontSize: 13, marginTop: 6 },
  choose: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    gap: 10,
  },
  chooseText: { fontSize: 16, fontWeight: '700' },
  footer: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 900,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tertiary: { minHeight: 42, justifyContent: 'center', alignItems: 'center' },
});
