import { uuid } from 'expo';
import { fetch } from 'expo/fetch';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, StyleSheet, TextInput, View } from 'react-native';
import { FlatList } from './DockScroll';
import type { AudiobookRequestsClient, BookRelease, BookRequest } from '../audiobook-requests/client';
import { searchBookEditions, type EditionResults } from '../audiobook-requests/search';
import { createSpellingLookup } from '../discovery/spelling';
import type { DirectoryFetch } from '../discovery/public-directory';
import { requestStatusLabels } from '../music-requests/types';
import { ActionButton, IconButton, Label, Notice, Title } from './components';
import { Icon } from './Icons';
import { MotionPressable, MotionScene } from './Motion';
import { useCadenceTheme } from './theme';

type Tab = 'find' | 'requests';
const suggestSpelling = createSpellingLookup(fetch as unknown as DirectoryFetch);
type Options = Awaited<ReturnType<AudiobookRequestsClient['options']>>;
interface Props {
  api: AudiobookRequestsClient;
  initialTab?: Tab;
  onBack(): void;
  onOpen(id: string, title: string): void;
}

function appendUnique<T>(previous: T[], next: T[], key: (v: T) => string) {
  const data = new Map(previous.map((item) => [key(item), item]));
  next.forEach((item) => data.set(key(item), item));
  return [...data.values()];
}
function releaseDetails(item: BookRelease) {
  const pieces: string[] = [];
  if (item.sizeBytes !== undefined) {
    const mb = item.sizeBytes / 1048576;
    pieces.push(
      mb >= 1024
        ? (mb / 1024).toFixed(1) + ' GiB'
        : mb >= 1
          ? Math.round(mb) + ' MiB'
          : Math.round(item.sizeBytes / 1024) + ' KiB',
    );
  }
  if (item.seeders !== undefined) pieces.push(item.seeders + (item.seeders === 1 ? ' seeder' : ' seeders'));
  if (item.publishedUtc)
    pieces.push(new Date(item.publishedUtc).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }));
  return pieces.join(' · ');
}
export function AudiobookRequests({ api, onBack, onOpen, initialTab = 'find' }: Props) {
  const { colors } = useCadenceTheme();
  const [tab, setTab] = useState<Tab>(initialTab),
    [options, setOptions] = useState<Options>();
  const [query, setQuery] = useState(''),
    [searched, setSearched] = useState(''),
    [matchedTerm, setMatchedTerm] = useState<string>(),
    [releases, setReleases] = useState<BookRelease[]>([]);
  const [requests, setRequests] = useState<BookRequest[]>([]),
    [cursor, setCursor] = useState<string>(),
    [offset, setOffset] = useState<number>();
  const [selection, setSelection] = useState<BookRelease>(),
    [sending, setSending] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false),
    [historyBusy, setHistoryBusy] = useState(false);
  const [error, setError] = useState(''),
    [optionsError, setOptionsError] = useState(false),
    [retry, setRetry] = useState(0);
  const mounted = useRef(true),
    searchController = useRef<AbortController | undefined>(undefined),
    searchVersion = useRef(0),
    historyLock = useRef(false),
    sendLock = useRef(false);
  const operations = useRef(new Map<string, string>()),
    expiry = useRef(new Map<string, number>());
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    if (!selection) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!sending) { setSelection(undefined); setError(''); }
      return true;
    });
    return () => back.remove();
  }, [selection, sending]);
  useEffect(() => {
    mounted.current = true;
    const sub = AppState.addEventListener('change', (value) => setForeground(value === 'active'));
    return () => {
      mounted.current = false;
      ++searchVersion.current;
      searchController.current?.abort();
      sub.remove();
    };
  }, []);
  useEffect(() => {
    let current = true;
    setOptionsError(false);
    void api
      .options()
      .then((result) => {
        if (current) setOptions(result);
      })
      .catch(() => {
        if (current) setOptionsError(true);
      });
    return () => {
      current = false;
    };
  }, [api, retry]);

  const history = useCallback(
    async (after?: string, silent = false) => {
      if (historyLock.current) return;
      historyLock.current = true;
      if (!silent) {
        setHistoryBusy(true);
        setError('');
      }
      try {
        const page = await api.list(after);
        if (!mounted.current) return;
        setRequests((old) =>
          after
            ? appendUnique(old, page.items, (x) => x.id)
            : silent
              ? appendUnique(
                  page.items,
                  old.filter((x) => !page.items.some((y) => y.id === x.id)),
                  (x) => x.id,
                )
              : page.items,
        );
        if (!silent) setCursor(page.nextCursor);
      } catch {
        if (mounted.current && !silent) setError('Could not load your audiobook requests. Try refreshing.');
      } finally {
        historyLock.current = false;
        if (mounted.current && !silent) setHistoryBusy(false);
      }
    },
    [api],
  );
  useEffect(() => {
    if (tab !== 'requests' || !foreground || !options?.configured || !options.allowed) return;
    void history();
    const timer = setInterval(() => {
      void history(undefined, true);
    }, options.pollAfterSeconds * 1000);
    return () => clearInterval(timer);
  }, [tab, options, foreground, history]);

  const search = async (more = false) => {
    const term = query.trim(),
      start = more ? offset : 0;
    if (term.length < 2 || start == null || (more && (term !== searched || searchBusy))) return;
    const version = ++searchVersion.current;
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    setError('');
    setSelection(undefined);
    setSearchBusy(true);
    if (!more) {
      setReleases([]);
      setOffset(undefined);
      setSearched(term);
      setMatchedTerm(undefined);
    }
    try {
      const page: EditionResults = more ? await api.search(matchedTerm ?? term, start)
        : await searchBookEditions(api, term, controller.signal, suggestSpelling);
      if (version !== searchVersion.current || !mounted.current) return;
      page.items.forEach((i) => expiry.current.set(i.candidateId, Date.parse(page.expiresUtc)));
      setReleases((old) => appendUnique(more ? old : [], page.items, (x) => x.candidateId));
      setOffset(page.nextOffset);
      if (!more) setMatchedTerm(page.matchedTerm);
    } catch {
      if (version === searchVersion.current && mounted.current) setError('Could not search audiobook sources. Try again.');
    } finally {
      if (version === searchVersion.current && mounted.current) setSearchBusy(false);
    }
  };
  const create = async (item: BookRelease) => {
    if (sendLock.current) return;
    const saved = operations.current.get(item.candidateId);
    if (!saved && (expiry.current.get(item.candidateId) || 0) <= Date.now()) {
      setError('This search result expired. Search again to request it.');
      return;
    }
    const operation = saved || uuid.v4();
    operations.current.set(item.candidateId, operation);
    setError('');
    sendLock.current = true;
    setSending(true);
    try {
      const result = await api.create(operation, item.candidateId);
      if (!mounted.current) return;
      setRequests((old) => [result, ...old.filter((x) => x.id !== result.id)]);
      setSelection(undefined);
      setTab('requests');
    } catch (e) {
      if (mounted.current)
        setError(
          e && typeof e === 'object' && 'code' in e && e.code === 'request_candidate_expired'
            ? 'This search result expired. Search again to request it.'
            : 'Could not confirm the request. Retry this edition to check it.',
        );
    } finally {
      sendLock.current = false;
      if (mounted.current) setSending(false);
    }
  };
  const chooseTab = (next: Tab) => {
    ++searchVersion.current;
    searchController.current?.abort();
    setSearchBusy(false);
    setTab(next);
    setSelection(undefined);
    setError('');
  };
  const row = (title: string, author: string | undefined, detail: string, onPress?: () => void) => {
    const content = (
      <>
        <View style={[styles.glyph, { backgroundColor: colors.soft }]}>
          <Icon name="book" size={22} color={colors.accent} />
        </View>
        <View style={styles.copy}>
          <Label style={styles.name}>{title}</Label>
          {author ? <Label tone="secondary">{author}</Label> : null}
          {detail ? (
            <Label tone="secondary" style={styles.meta}>
              {detail}
            </Label>
          ) : null}
        </View>
        {onPress ? <Icon name="chevron" size={18} color={colors.secondary} /> : null}
      </>
    );
    return onPress ? (
      <MotionPressable
        accessibilityRole="button"
        onPress={onPress}
        style={[styles.row, { borderColor: colors.border }]}
      >
        {content}
      </MotionPressable>
    ) : (
      <View style={[styles.row, { borderColor: colors.border }]}>{content}</View>
    );
  };
  const ready = !!options?.configured && options.allowed;
  return (
    <MotionScene destination={selection?.candidateId || tab} style={styles.page}>
      <View style={styles.heading}>
        <IconButton name="back" label={selection ? "Back to editions" : "Back to audiobooks"} disabled={sending} onPress={() => { if (selection) { setSelection(undefined); setError(''); } else onBack(); }} />
        <Title style={styles.title}>{selection ? 'Review edition' : tab === 'find' ? 'Find audiobooks' : 'Book requests'}</Title>
      </View>
      {optionsError ? (
        <Notice
          error
          message="Could not check audiobook request access."
          action={() => setRetry((v) => v + 1)}
          actionLabel="Try again"
        />
      ) : !options ? (
        <Label tone="secondary">Checking access…</Label>
      ) : !ready ? (
        <Notice
          message={
            !options.configured
              ? 'Your server has no audiobook request source configured.'
              : 'Ask your server owner to enable requests for this device.'
          }
          action={() => setRetry((v) => v + 1)}
          actionLabel="Check again"
        />
      ) : (
        <>
          <View style={styles.tabs}>
            {(['find', 'requests'] as const).map((t) => (
              <MotionPressable
                key={t}
                accessibilityRole="tab"
                accessibilityState={{ selected: t === tab }}
                disabled={sending}
                onPress={() => chooseTab(t)}
                style={[styles.tab, { backgroundColor: t === tab ? colors.accent : colors.surface }]}
              >
                <Label style={{ color: t === tab ? colors.onAccent : colors.text, fontWeight: '700' }}>
                  {t === 'find' ? 'Find a book' : 'My requests'}
                </Label>
              </MotionPressable>
            ))}
          </View>
          {error ? <Notice error message={error} /> : null}
          {tab === 'find' ? (
            <FlatList
              key="find"
              data={selection ? [] : releases}
              keyExtractor={(r) => r.candidateId}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.list}
              ListHeaderComponent={
                <View style={styles.form}>
                  {selection ? (
                    <>
                      <Label tone="secondary">Selected edition</Label>
                      <Title>{selection.title}</Title>
                      {selection.author ? <Label>{selection.author}</Label> : null}
                      <Label tone="secondary">{releaseDetails(selection)}</Label>
                      <ActionButton
                        label="Request this audiobook"
                        icon="plus"
                        busy={sending}
                        onPress={() => void create(selection)}
                      />
                      <ActionButton
                        secondary
                        label="Back to results"
                        disabled={sending}
                        onPress={() => {
                          setSelection(undefined);
                          setError('');
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <TextInput
                        accessibilityLabel="Audiobook title or author"
                        placeholder="Title or author"
                        placeholderTextColor={colors.secondary}
                        value={query}
                        maxLength={160}
                        onChangeText={(s) => {
                          setQuery(s);
                          ++searchVersion.current;
                          searchController.current?.abort();
                          setMatchedTerm(undefined);
                          setSearchBusy(false);
                          setOffset(undefined);
                          setSearched('');
                          setReleases([]);
                          setError('');
                        }}
                        style={[
                          styles.input,
                          { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border },
                        ]}
                        returnKeyType="search"
                        onSubmitEditing={() => void search()}
                      />
                      <ActionButton
                        label="Search audiobooks"
                        icon="search"
                        disabled={query.trim().length < 2}
                        busy={searchBusy && !releases.length}
                        onPress={() => void search()}
                      />
                      {matchedTerm ? <Label tone="secondary">Showing editions for “{matchedTerm}”</Label> : null}
                    </>
                  )}
                </View>
              }
              renderItem={({ item }) =>
                row(item.title, item.author, releaseDetails(item), () => {
                  setSelection(item);
                  setError('');
                })
              }
              ListEmptyComponent={
                !selection && searched && !searchBusy && !error ? (
                  <Label tone="secondary">No audiobook editions found. Try the author or a shorter title.</Label>
                ) : undefined
              }
              ListFooterComponent={
                !selection && offset !== undefined ? (
                  <ActionButton secondary label="More editions" busy={searchBusy} onPress={() => void search(true)} />
                ) : undefined
              }
            />
          ) : (
            <FlatList
              key="requests"
              data={requests}
              keyExtractor={(r) => r.id}
              contentContainerStyle={styles.list}
              refreshing={historyBusy && !requests.length}
              onRefresh={() => void history()}
              renderItem={({ item }) =>
                row(
                  item.title,
                  item.author,
                  item.bookId
                    ? 'Open audiobook'
                    : [requestStatusLabels[item.status], item.detail].filter(Boolean).join(' · '),
                  item.bookId ? () => onOpen(item.bookId!, item.title) : undefined,
                )
              }
              ListHeaderComponent={
                <ActionButton
                  secondary
                  label="Refresh requests"
                  icon="refresh"
                  busy={historyBusy}
                  onPress={() => void history()}
                />
              }
              ListEmptyComponent={
                !historyBusy && !error ? (
                  <Label tone="secondary">Your audiobook requests will appear here.</Label>
                ) : undefined
              }
              ListFooterComponent={
                cursor ? (
                  <ActionButton secondary label="Older requests" busy={historyBusy} onPress={() => void history(cursor)} />
                ) : undefined
              }
            />
          )}
        </>
      )}
    </MotionScene>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 16, gap: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 26, flex: 1 },
  tabs: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  tab: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 22 },
  list: { gap: 10, paddingBottom: 24 },
  form: { gap: 12, paddingVertical: 4 },
  input: { minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, fontSize: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  glyph: { width: 42, height: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  copy: { flex: 1, gap: 3 },
  name: { fontWeight: '700', fontSize: 16 },
  meta: { fontSize: 13 },
});
