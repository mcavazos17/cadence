import { MetadataCredits } from './MetadataCredits';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { FlatList, ScrollView } from './DockScroll';
import { DeleteTrackAction, type MusicDeletion } from './DeleteTrackAction';
import { GlassSheet, SheetFlatList, SheetScrollView } from './GlassSheet';
import { MediaRowsSkeleton, SkeletonBlock, SkeletonGroup } from './LoadingSkeleton';
import { parsePodcastDetail, parseSpoken, spokenPath, SpokenPager, SpokenPartUnavailable, type SpokenEntry, type SpokenScope, type SpokenPage, type SpokenSelection } from '../session/spoken';
import type { DownloadProvenance } from '../listening/offline-spoken';
import type { ProgressEntity, ProgressPoint } from '../listening/types';
import type { RecentListen } from '../listening/recent';
import { ActionButton, durationLabel, IconButton, Label, Notice, SectionHeading, Title } from './components';
import { Icon } from './Icons';
import type { BookSpotlight } from './BookCoverRoute';
import { ListenArtwork } from './ListeningShelf';
import { glassMaterial } from './glass';
import { MotionPressable, MotionScene } from './Motion';
import { useCadenceTheme } from './theme';
import { FeedSubscription } from './FeedSubscription';
import { SpokenArtwork } from './SpokenArtwork';
import { SpokenLibrarySearch } from './SpokenLibrarySearch';
import { SpokenImportHelp } from './SpokenImportHelp';
import { ListeningDetails } from './ListeningNotes';
import { AudiobookRequests } from './AudiobookRequests';
import type { AudiobookRequestsClient } from '../audiobook-requests/client';
import { PodcastLanding, type PodcastLandingProps } from './PodcastLanding';
import { PodcastLandingData } from './podcast-landing-data';
import { bookProgress, entryEntity, listeningLabel, matchesSpokenFilter, plainDescription, progressKey, rankResumeBooks, spokenTime, SpokenProgressReader, type SpokenFilter } from './spoken-presentation';

export type SpokenDestination = 'shelf' | 'book' | 'detail';

export interface SpokenBrowserActions {
  bookDeletion?: MusicDeletion;
  deletedBook?: { id: string; revision: number };
  recentListens?: readonly RecentListen[];
  offline?: boolean;
  readOfflineBook?: (item: RecentListen) => Promise<SpokenPage | undefined>;
  playOfflineChapter?: (item: RecentListen, selection: SpokenSelection) => Promise<void>;
  playRecent?: (item: RecentListen) => Promise<void>;
  bookRequests?: { scope: string; api: AudiobookRequestsClient };
  capabilities: readonly string[];
  request: (path: string) => Promise<unknown>;
  play: (selection: SpokenSelection) => Promise<void>;
  readProgress?: (entity: ProgressEntity) => Promise<ProgressPoint>;
  resolveCoverTrack?: (assetId: string) => Promise<string>;
  checkServer?: () => void | Promise<void>;
  download?: (entry: SpokenEntry, mediaKind: 'audiobook' | 'podcast', collectionTitle: string, spoken: DownloadProvenance) => Promise<void>;
  openDownloads?: () => void;
}
type Trail = { scope: SpokenScope; title: string; entry?: SpokenEntry };
type Row = { entry: SpokenEntry; chapter?: { title: string; startSeconds: number }; key: string; ordinal?: number };
const scopeKey = (scope: SpokenScope) => `${scope.kind}:${'id' in scope ? scope.id : ''}`;
const isShelfScope = (scope: SpokenScope) => ['books', 'shows', 'feeds'].includes(scope.kind);
const booksScope: SpokenScope = {kind:'books'};
const published = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : undefined;

export function SpokenBrowser({ kind, actions, spotlight, active = true, onDetailChange, onExitRequests, openEntry, searchSignal = 0, requestsSignal = 0, addSignal = 0 }: { kind: 'books' | 'podcasts'; actions: SpokenBrowserActions; spotlight?: BookSpotlight; active?: boolean; openEntry?: { entry: SpokenEntry }; searchSignal?: number; requestsSignal?: number; addSignal?: number; onExitRequests?: (openedBook: boolean) => void; onDetailChange?: (kind: 'books' | 'podcasts', destination: SpokenDestination) => void }) {
  const { colors, appearance, solidSurfaces } = useCadenceTheme(), { width, fontScale } = useWindowDimensions();
  const glass = glassMaterial(colors, appearance, solidSurfaces);
  const imported = actions.capabilities.includes('spoken-collections'), rss = actions.capabilities.includes('podcast-rss');
  const subscriptions = actions.capabilities.includes('feed-subscriptions');
  const offlineBooks = !!actions.offline && kind === 'books';
  const sourceBook = spotlight?.item;
  const homeBook = useMemo(() => {
    if (!sourceBook || sourceBook.progressKind === 'books' || sourceBook.artworkRef?.kind !== 'books') return sourceBook;
    return { ...sourceBook, id: sourceBook.artworkRef.id, progressKind: 'books' as const };
  }, [sourceBook]);
  const localDetail = !!homeBook && (offlineBooks || !imported || homeBook.progressKind !== 'books');
  const supported = kind === 'books' ? !!homeBook || imported || offlineBooks : imported || rss;
  const first = useMemo<SpokenScope>(() => homeBook ? {kind:'book', id:homeBook.id}
    : {kind:kind === 'books' ? 'books' : rss ? 'feeds' : 'shows'}, [homeBook?.id, kind, rss]);
  const actionsRef = useRef(actions); actionsRef.current = actions;
  const [pager] = useState(() => new SpokenPager(path => actionsRef.current.request(path), first));
  const [podcastData] = useState(() => new PodcastLandingData(path => actionsRef.current.request(path)));
  const page = useSyncExternalStore(pager.subscribe, pager.getSnapshot);
  const bookShelf = useRef<typeof page | undefined>(undefined);
  useEffect(() => {
    if (page.scope.kind === 'books' && page.revision && !page.loading && !page.error) bookShelf.current = page;
  }, [page]);
  const cachedBooks = page.scope.kind === 'books' && !page.items.length && (page.loading || page.error) ? bookShelf.current?.items : undefined;
  const offlineItems = useMemo(() => offlineBooks ? rankResumeBooks([], actions.recentListens ?? [], true) : [], [offlineBooks, actions.recentListens]);
  const [cached, setCached] = useState<{ id:string; page?: SpokenPage; error?:string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!homeBook || !localDetail) return;
    let live = true;
    const missing = 'Chapter details are unavailable offline. Open this book while connected to save them.';
    const lookup = homeBook.progressKind === 'books' ? actionsRef.current.readOfflineBook?.(homeBook) : undefined;
    void Promise.resolve(lookup).then(page => {
      if (live) setCached({ id:homeBook.id, page, error:page ? undefined : missing });
    }, () => { if (live) setCached({id:homeBook.id,error:missing}); });
    return () => { live = false; };
  }, [homeBook, localDetail, attempt]);
  const local = cached?.id === homeBook?.id ? cached : undefined;
  const state = homeBook && localDetail ? { ...page, ...local?.page, scope:first, items:local?.page?.items ?? [], loading:!local, error:local?.error }
    : offlineBooks ? { ...page, scope: booksScope, items: offlineItems, next: undefined, loading: false, error: undefined }
    : cachedBooks ? { ...page, items: cachedBooks } : page;
  const [reader] = useState(() => new SpokenProgressReader(entity => actionsRef.current.readProgress!(entity)));
  const checkedBook = useRef('');
  const progress = useSyncExternalStore(reader.subscribe, reader.getSnapshot);
  const canReadProgress = !!actions.readProgress && (offlineBooks || actions.capabilities.includes('listening-progress'));
  const firstTitle = homeBook?.title ?? (kind === 'books' ? 'Audiobooks' : 'Podcasts');
  const [trail, setTrail] = useState<Trail[]>([{ scope: first, title: firstTitle }]);
  const [bookMenu, setBookMenu] = useState<string>();
  const [episode, setEpisode] = useState<SpokenEntry>(), [chapterPart, setChapterPart] = useState<SpokenEntry>();
  const [help, setHelp] = useState(false), [filter, setFilter] = useState<SpokenFilter>('all'), [addingFeed, setAddingFeed] = useState(false);
  const [requestingBook, setRequestingBook] = useState<false | 'find' | 'requests'>(false);
  const [searchingLibrary, setSearchingLibrary] = useState(false);
  const [directory, setDirectory] = useState<PodcastLandingProps['directory']>(kind === 'podcasts' && !supported ? 'open' : 'unvisited');
  const directoryOpen = directory === 'open';
  const handled = useRef({ search: 0, requests: 0, add: 0 });
  const shelfEntries = useRef<readonly SpokenEntry[]>([]);
  const [showEarlier, setShowEarlier] = useState(false);
  const [detailTab, setDetailTab] = useState<'chapters' | 'about' | 'files'>('chapters');
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>(), [downloaded, setDownloaded] = useState(false);
  const [pulling, setPulling] = useState(false);
  const pullPending = useRef(false);
  const [paneWidth, setPaneWidth] = useState(width), [coverTrack, setCoverTrack] = useState<{ asset: string; track: string }>();
  const [publisherDetail, setPublisherDetail] = useState<{ key: string; entry: SpokenEntry }>();
  const operation = useRef(false), lifecycle = useRef(0), initialized = useRef<string | undefined>(undefined), list = useRef<FlatList<Row>>(null);
  const offsets = useRef(new Map<string, number>()), restoreOffset = useRef<number | undefined>(undefined);
  const latest = useRef({ scope: state.scope, canReadProgress }); latest.current = { scope: state.scope, canReadProgress: active && canReadProgress };
  const shelf = isShelfScope(state.scope) && !episode;
  const detailVisible = searchingLibrary || directoryOpen || !shelf || help || !!requestingBook || !!chapterPart;
  const bookVisible = supported && state.scope.kind === 'book' && !searchingLibrary && !requestingBook && !help;
  const destination: SpokenDestination = bookVisible ? 'book' : detailVisible ? 'detail' : 'shelf';
  useEffect(() => { onDetailChange?.(kind, destination); }, [kind, destination, onDetailChange]);
  const hasMaster = !shelf && paneWidth >= 595 && fontScale <= 1.35 && shelfEntries.current.length > 0;
  const columns = shelf && fontScale <= 1.35 && paneWidth >= 320 ? Math.min(3, Math.max(2, Math.floor((paneWidth - 24) / 160))) : 1;
  const cardWidth = (paneWidth - 40 - (columns - 1) * 16) / columns;
  const currentTrail = trail[trail.length - 1]!;
  const title = state.title || currentTrail.title;
  const detailEntry = episode || currentTrail.entry;
  const atBook = state.scope.kind === 'book';
  const bookEntity: ProgressEntity | undefined = state.scope.kind === 'book' ? { kind: 'books', id: state.scope.id } : undefined;
  const knownPoint = bookEntity ? progress.points[progressKey(bookEntity)] : undefined;
  const bookPoint = knownPoint?.partId || knownPoint?.completed || !homeBook?.partId ? knownPoint
    : { partId:homeBook.partId, positionMs:Math.round(homeBook.positionSeconds * 1000), completed:false, revision:0, epoch:0 };
  const bookState = bookProgress(state.items, bookPoint);
  const episodeEntity = episode ? entryEntity(episode, state.scope) : undefined;
  const episodePoint = episodeEntity ? progress.points[progressKey(episodeEntity)] : undefined;
  const deletion = bookEntity && !localDetail && !offlineBooks && active ? actions.bookDeletion : undefined;
  const bookDeletionHint = offlineBooks ? 'Connect to Cadence Server to check deletion. Your downloaded audio stays on this device.'
    : localDetail && homeBook?.progressKind !== 'books' ? 'This download isn’t linked to a server audiobook. Open the book from your server library to check deletion.'
    : 'Protected audiobook deletion is unavailable on this server.';
  const isBookShelf = state.scope.kind === 'books';
  const recentBooks = (actions.recentListens ?? []).filter(item => item.progressKind === 'books');
  const recentBookById = new Map(recentBooks.map(item => [item.id.toLowerCase(), item]));
  const resumeCandidates = isBookShelf ? rankResumeBooks(state.items, recentBooks, !!state.next || !!state.error || state.loading) : state.items;
  const progressFor = (entry: SpokenEntry) => {
    const entity = entryEntity(entry, state.scope), point = entity && progress.points[progressKey(entity)];
    const local = isBookShelf && recentBookById.get(entry.id.toLowerCase());
    if (local && local.partId && !point?.completed && !point?.partId) {
      return { revision: 0, epoch: 0, partId: local.partId, positionMs: Math.round(local.positionSeconds * 1000), completed: false };
    }
    return point;
  };
  const publisherKey = state.scope.kind === 'episodes' ? episode?.kind === 'episode' ? `episode:${episode.id}` : `feed:${state.scope.id}` : '';
  const publisherEntry = publisherDetail?.key === publisherKey ? publisherDetail.entry : undefined;
  const description = plainDescription(publisherEntry?.description || episode?.description || state.description || detailEntry?.description);
  useEffect(() => {
    if (!active || state.scope.kind !== 'episodes' || !publisherKey) return;
    let current = true;
    const feedId = state.scope.id, episodeId = episode?.kind === 'episode' ? episode.id : undefined;
    void actions.request(`/podcasts/${episodeId ? 'episodes' : 'feeds'}/${episodeId || feedId}`).then(raw => {
      const entry = parsePodcastDetail(raw, episodeId || feedId, episodeId ? feedId : undefined);
      if (current) setPublisherDetail({ key: publisherKey, entry });
    }).catch(() => { /* Keep the publisher's existing summary if full metadata is unavailable. */ });
    return () => { current = false; };
  }, [active, publisherKey, actions.request]);
  const coverAsset = episode?.kind === 'part' ? episode.id : state.scope.kind === 'book' || state.scope.kind === 'show' ? state.items[0]?.id : undefined;
  useEffect(() => {
    let current = true;
    if (!atBook && coverAsset && actions.resolveCoverTrack) void actions.resolveCoverTrack(coverAsset).then(track => {
      if (current) setCoverTrack({ asset: coverAsset, track });
    }).catch(() => { /* A missing cover does not block the collection. */ });
    return () => { current = false; };
  }, [atBook, coverAsset, actions.resolveCoverTrack]);

  useEffect(() => {
    if (!active) return;
    const key = `${supported}:${rss}:${imported}:${offlineBooks}:${localDetail}:${scopeKey(first)}:${kind}`;
    if (initialized.current === key) return;
    initialized.current = key;
    ++lifecycle.current;
    setTrail([{ scope: first, title: firstTitle }]);
    if (kind === 'podcasts') { podcastData.configure(rss, imported); pager.clear(); }
    else if (supported && !offlineBooks && !localDetail) void pager.select(first); else pager.clear();
  }, [active, pager, podcastData, supported, rss, imported, offlineBooks, localDetail, first, kind, firstTitle]);
  useEffect(() => {
    if (!active) return;
    const find = searchSignal !== handled.current.search, requests = requestsSignal !== handled.current.requests;
    const add = addSignal !== handled.current.add;
    if (!find && !requests && !add) return;
    handled.current = { search: searchSignal, requests: requestsSignal, add: addSignal };
    setHelp(false); setChapterPart(undefined); setEpisode(undefined);
    setSearchingLibrary(find && !requests && !add);
    if (add) {
      if (kind === 'podcasts') setDirectory('open');
      else if (actions.bookRequests) setRequestingBook('find');
      else setHelp(true);
    } else if (requests && kind === 'books') {
      if (actions.bookRequests) setRequestingBook('requests');
      else setError('This device needs audiobook request access to view requests.');
    }
  }, [active, kind, searchSignal, requestsSignal, addSignal, actions.bookRequests]);
  useEffect(() => () => {
    ++lifecycle.current;
    // React may replay effect cleanup while retaining refs (Strict Mode/Fast
    // Refresh). Clearing data must also permit the next setup to load it again.
    initialized.current = undefined;
    bookShelf.current = undefined;
    pager.clear(); reader.clear(); podcastData.clear();
  }, [pager, reader, podcastData]);
  useEffect(() => {
    setShowEarlier(false); setFilter('all'); setDetailTab('chapters'); setDownloaded(false); setAddingFeed(false);
  }, [state.scope.kind, 'id' in state.scope ? state.scope.id : '']);
  useEffect(() => {
    if (active) reader.clear(kind === 'books');
  }, [active, kind, reader, state.scope.kind, 'id' in state.scope ? state.scope.id : '']);
  useEffect(() => {
    if (!active || !canReadProgress || !supported) return;
    const recent = isBookShelf && recentBooks[0];
    if (recent && checkedBook.current !== recent.id + ':' + recent.playedAt) {
      checkedBook.current = recent.id + ':' + recent.playedAt;
      reader.invalidate({ kind: 'books', id: recent.id });
    }
    const entities = atBook && bookEntity ? [bookEntity] : resumeCandidates.slice(0, filter === 'all' ? 8 : resumeCandidates.length).flatMap(entry => { const entity = entryEntity(entry, state.scope); return entity ? [entity] : []; });
    if (episodeEntity) entities.push(episodeEntity);
    reader.ensure(entities);
  }, [active, reader, state.items, canReadProgress, supported, state.scope, episode, filter, actions.recentListens]);
  const refresh = () => {
    reader.clear(kind === 'books'); setError(undefined); setDownloaded(false);
    if (localDetail) { setAttempt(n => n + 1); return actions.checkServer?.(); }
    if (offlineBooks) return actions.checkServer?.();
    if (supported) return pager.refresh();
  };
  const pullRefresh = async () => {
    if (!active || busy || pullPending.current) return;
    pullPending.current = true; setPulling(true);
    try { await refresh(); }
    catch { setError('Your library could not be refreshed. Try again when connected.'); }
    finally { pullPending.current = false; setPulling(false); }
  };
  const browse = (scope: SpokenScope, label: string, entry?: SpokenEntry, reset = false, sibling = false) => {
    if (shelf && !reset && !sibling) shelfEntries.current = kind === 'books' ? state.items : scope.kind === 'show' ? podcastData.getSnapshot().shows.items : podcastData.getSnapshot().feeds.items;
    setEpisode(undefined); setError(undefined); setDownloaded(false);
    setTrail(previous => reset ? [{ scope, title: label }] : [...(sibling ? previous.slice(0, 1) : previous), { scope, title: label, entry }]);
    restoreOffset.current = 0;
    if (kind === 'podcasts' && reset && isShelfScope(scope)) { pager.clear(); void podcastData.refreshFeeds(); }
    else void pager.select(scope);
  };
  const back = () => {
    if (searchingLibrary) { setSearchingLibrary(false); return; }
    if (requestingBook) { setRequestingBook(false); if (requestingBook === 'requests') onExitRequests?.(false); return; }
    if (help) { setHelp(false); return; }
    if (chapterPart) { setChapterPart(undefined); return; }
    if (episode) { setEpisode(undefined); restoreOffset.current = offsets.current.get(scopeKey(state.scope)) || 0; return; }
    if (kind === 'podcasts' && trail.length === 1 && directoryOpen) {
      setDirectory('closed'); return;
    }
    if (spotlight) { spotlight.onBack(); return; }
    if (trail.length < 2) return;
    const previous = trail.slice(0, -1), target = previous[previous.length - 1]!;
    setTrail(previous); restoreOffset.current = offsets.current.get(scopeKey(target.scope)) || 0;
    if (kind === 'podcasts' && previous.length === 1) pager.clear(); else void pager.select(target.scope);
  };
  useEffect(() => {
    if (!active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (searchingLibrary || requestingBook || help || episode || chapterPart || trail.length > 1 || directoryOpen) { back(); return true; } return false;
    });
    return () => subscription.remove();
  }, [active, searchingLibrary, requestingBook, help, episode, chapterPart, trail, state.scope, directoryOpen]);
  async function act(action: () => Promise<void>, failure: string) {
    if (operation.current) return;
    operation.current = true; const generation = lifecycle.current;
    setBusy(true); setError(undefined); setDownloaded(false);
    try { await action(); }
    catch (error) { if (generation === lifecycle.current) setError(error instanceof SpokenPartUnavailable ? error.message : failure); }
    finally { operation.current = false; if (generation === lifecycle.current) setBusy(false); }
  }
  const play = (entry: SpokenEntry, startSeconds = 0, resume = false) => act(async () => {
    const partIndex = state.items.findIndex(part => part.id === entry.id);
    const entity = bookEntity || { kind: entry.kind === 'episode' ? 'rss' as const : 'episodes' as const, id: entry.id };
    const selection: SpokenSelection = { entry, parts: atBook && partIndex >= 0 ? state.items.slice(partIndex, partIndex + 100) : undefined,
      allParts: atBook ? state.items : undefined, entity, resume, collectionTitle: title, collectionAuthor: state.author || currentTrail.entry?.author || entry.author, collectionNarrator: state.narrator, completeBook: atBook, mediaKind: kind === 'books' ? 'audiobook' : 'podcast', startSeconds };
    if (homeBook && localDetail) {
      if (resume && actions.playRecent) await actions.playRecent(homeBook);
      else if (entry.id === homeBook.partId && homeBook.downloadId && actions.playOfflineChapter) await actions.playOfflineChapter(homeBook, selection);
      else throw new Error('Part is not downloaded');
    } else await actions.play(selection);
    setChapterPart(undefined);
  }, 'This audio could not be played. Check your connection or open Downloads to listen offline.');
  const continueEntry = (entry: SpokenEntry) => entry.kind === 'book' ? act(async () => {
    const recent = recentBookById.get(entry.id.toLowerCase());
    if (recent && actions.playRecent) return actions.playRecent(recent);
    const generation = lifecycle.current;
    const page = parseSpoken(await actions.request(spokenPath({ kind: 'book', id: entry.id })), { kind: 'book', id: entry.id });
    if (generation !== lifecycle.current) return;
    if (!page.items[0]) throw Error('No playable parts');
    await actions.play({ entry: page.items[0], parts: page.items.slice(0, 100), allParts: page.items, entity: { kind: 'books', id: entry.id },
      resume: true, mediaKind: 'audiobook', collectionTitle: entry.title, collectionAuthor: page.author || entry.author, collectionNarrator: page.narrator, completeBook: true, startSeconds: 0 });
  }, 'This book could not be resumed. Open it to check its audio and try again.') : play(entry, 0, true);
  const download = (entry: SpokenEntry) => act(async () => {
    if (!actions.download) return;
    const entity = bookEntity || { kind: entry.kind === 'episode' ? 'rss' as const : 'episodes' as const, id: entry.id };
    const lastPartId = atBook ? state.items.at(-1)?.id : entry.id;
    if (!lastPartId) throw Error('Unavailable final part');
    const generation = lifecycle.current;
    await actions.download(entry, kind === 'books' ? 'audiobook' : 'podcast', title, { entity, lastPartId });
    if (generation === lifecycle.current) setDownloaded(true);
  }, 'This audio could not be added to Downloads. Check available storage and your connection, then try again.');
  const open = (entry: SpokenEntry, sibling = false) => {
    if (offlineBooks) { void continueEntry(entry); return; }
    if (entry.kind === 'book' || entry.kind === 'show') browse({ kind: entry.kind, id: entry.id }, entry.title, entry, false, sibling);
    else if (entry.kind === 'feed') browse({ kind: 'episodes', id: entry.id }, entry.title, entry, false, sibling);
    else if (kind === 'podcasts') { setEpisode(entry); restoreOffset.current = 0; setError(undefined); setDownloaded(false); }
    else void play(entry);
  };
  const handledEntry = useRef<typeof openEntry>(undefined);
  useEffect(() => {
    if (!active || !openEntry || handledEntry.current === openEntry) return;
    handledEntry.current = openEntry;
    setSearchingLibrary(false);
    setRequestingBook(false); setHelp(false); setChapterPart(undefined); setDirectory('closed');
    open(openEntry.entry, true);
  }, [openEntry, active]);
  const viewable = useRef(({ viewableItems }: { viewableItems: { item: Row }[] }) => {
    if (!latest.current.canReadProgress) return;
    reader.ensure(viewableItems.slice(0, 12).flatMap(token => { const entity = entryEntity(token.item.entry, latest.current.scope); return entity ? [entity] : []; }));
  }).current;
  const filterable = canReadProgress && !episode && (state.scope.kind === 'books' || state.scope.kind === 'show' || state.scope.kind === 'episodes');
  const filtered = state.items.filter(entry => !filterable || matchesSpokenFilter(progressFor(entry), filter));
  let chapterOrdinal = 0;
  const allRows: Row[] = episode || detailTab === 'about' && !shelf ? [] : filtered.flatMap(entry => atBook && detailTab === 'chapters' && entry.chapters?.length
    ? entry.chapters.map((chapter, index) => ({ entry, chapter, key: `${entry.id}:${index}`, ordinal: ++chapterOrdinal })) : [{ entry, key: entry.id, ordinal: atBook && detailTab === 'chapters' ? ++chapterOrdinal : undefined }]);
  const continued = filter === 'all' && !episode && !atBook ? resumeCandidates.filter(entry => matchesSpokenFilter(progressFor(entry), 'started')).slice(0, 2) : [];
  const statusWindow = filter === 'all' ? resumeCandidates.slice(0, 8) : resumeCandidates;
  const firstUnresolved = isBookShelf && canReadProgress ? statusWindow.findIndex(entry => !reader.hasResult({kind:'books', id:entry.id})) : -1;
  const firstContinue = continued[0] ? resumeCandidates.indexOf(continued[0]) : -1;
  // Wait for the first stable resume choice. A later book can finish its request
  // first; exposing it now would swap the card underneath the listener's finger.
  const pendingShelf = isBookShelf && !continued.length && !state.error && !cachedBooks && !state.items.length && (state.loading || !initialized.current);
  const pendingResume = isBookShelf && filter === 'all' && firstUnresolved >= 0 && (firstContinue < 0 || firstUnresolved < firstContinue);
  const pendingFilter = isBookShelf && filter !== 'all' && firstUnresolved >= 0;
  const continueWidth = Math.max(160, Math.min(400, paneWidth - 44));
  // Allow two title lines, the author, the saved position, and the Resume button.
  // Matching the real card's text metrics also keeps the skeleton aligned at larger font sizes.
  const continueCopyHeight = fontScale * (2 * 23 + 2 * 20 + 22) + 2 * 4 + 9 + 10;
  const bookCardHeight = Math.ceil(Math.max(78 * 1.3, continueCopyHeight) + 28 + 2 * StyleSheet.hairlineWidth);
  const hideEmpty = localDetail && !!local?.error || pendingShelf || !!episode || !shelf && detailTab === 'about'
    || isBookShelf && filter !== 'all' && progress.failed && !pendingFilter;
  const loadingEmpty = state.loading && !cachedBooks || !isBookShelf && progress.pending > 0 && filter !== 'all';
  const totalDuration = state.items.length && state.items.every(entry => entry.durationSeconds !== undefined) ? state.items.reduce((sum, entry) => sum + entry.durationSeconds!, 0) : undefined;
  const chapterCount = state.items.reduce((sum, entry) => sum + (entry.chapters?.length || 1), 0);
  const sectionLabel = shelf ? kind === 'books' ? offlineBooks ? 'Recently played books' : 'All audiobooks' : state.scope.kind === 'feeds' ? 'Your subscriptions' : 'Imported shows' : atBook ? detailTab === 'files' ? 'Audio files' : 'Chapters' : 'Episodes';
  const detailHeading = episode?.title || title;
  const currentIndex = bookPoint?.partId && !bookPoint.completed ? allRows.findLastIndex(row =>
    row.entry.id === bookPoint.partId && (row.chapter?.startSeconds ?? 0) * 1000 <= bookPoint.positionMs) : -1;
  const lastStartedChapter = allRows[currentIndex];
  const earlierHidden = atBook && detailTab === 'chapters' && currentIndex > 0 && !showEarlier;
  const rows = earlierHidden ? allRows.slice(currentIndex) : allRows;
  const bookSize = Math.min(244, Math.round(paneWidth * .54));
  const offlineResume = !!homeBook && localDetail && !!actions.playRecent && !!homeBook.downloadId;
  const bookCredit = episode?.author || state.author || detailEntry?.author || homeBook?.artist;
  const problem = error || state.error;
  const notice = problem ? <Notice error message={problem} action={state.error ? refresh : actions.openDownloads} actionLabel={state.error ? 'Try again' : 'Open Downloads'} /> : null;
  const header = <View style={styles.listHeader}>
    {!atBook && notice}
    {downloaded ? <Notice message="Added to Downloads. Check its progress before going offline." action={actions.openDownloads} actionLabel="Open Downloads" /> : null}
    {shelf ? <>
      <View style={styles.shelfToolbar}>{pendingResume ? <SkeletonBlock style={{width:150, height:23}} /> : <Title style={styles.sectionHeading}>{continued.length ? 'Continue listening' : kind === 'books' ? 'Your audiobooks' : state.scope.kind === 'feeds' ? 'Your subscriptions' : 'Imported shows'}</Title>}<IconButton name={kind === 'podcasts' && state.scope.kind === 'feeds' && subscriptions ? 'plus' : 'info'} label={kind === 'podcasts' && state.scope.kind === 'feeds' && subscriptions ? 'Add podcast feed' : kind === 'books' ? 'How to add audiobooks' : 'How to add podcast files'} onPress={() => kind === 'podcasts' && state.scope.kind === 'feeds' && subscriptions ? setAddingFeed(true) : setHelp(true)} /><IconButton name="refresh" label="Refresh collection" onPress={refresh} disabled={state.loading || state.loadingMore || busy} /></View>

      {addingFeed && kind === 'podcasts' && state.scope.kind === 'feeds' && subscriptions ? <FeedSubscription initiallyOpen onClose={() => setAddingFeed(false)} onChange={() => { setAddingFeed(false); refresh(); }} /> : null}
      {pendingResume ? <SkeletonGroup label="Checking saved places"><ResumeCardSkeleton width={continueWidth} height={bookCardHeight} /></SkeletonGroup> : continued.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.continueStrip}>{continued.map(entry =>
        <MotionPressable key={entry.id} disabled={busy} accessibilityRole="button" accessibilityLabel={`Continue ${entry.title}, ${listeningLabel(progressFor(entry))}`} onPress={() => void continueEntry(entry)}
          style={[styles.continueCard, glass.panel, { width: continueWidth }, isBookShelf && {minHeight: bookCardHeight}]}>
          <SpokenArtwork title={entry.title} bookId={entry.kind === 'book' ? entry.id : undefined} book={kind === 'books'} artworkRef={entry.artworkRef} assetId={progressFor(entry)?.partId ?? undefined} resolveCoverTrack={active ? actions.resolveCoverTrack : undefined} size={78} />
          <View style={styles.copy}><Label style={styles.itemTitle} numberOfLines={2}>{entry.title}</Label>{entry.author ? <Label tone="secondary" style={styles.small}>{entry.author}</Label> : null}
            <Label tone="secondary" style={styles.small}>{listeningLabel(progressFor(entry))}</Label>
            <View style={[styles.resume, { backgroundColor: colors.accent }]}><Icon name="play" size={15} color={colors.onAccent} /><Label style={{ color: colors.onAccent, fontWeight: '700' }}>Resume</Label></View>
          </View>
        </MotionPressable>)}</ScrollView> : null}
      {kind === 'books' && actions.bookRequests ? <ActionButton label="Find and request audiobooks" icon="search" onPress={() => setRequestingBook('find')} /> : null}
    </> : <>
      <View style={[styles.detailHero, (atBook || paneWidth < 335 || fontScale > 1.35) && styles.stacked]}>
        {homeBook && spotlight ? <View ref={spotlight.anchor} collapsable={false} style={{opacity:spotlight.hideJacket ? 0 : 1}}>
          <ListenArtwork item={spotlight.uri ? {...homeBook,artworkUri:spotlight.uri} : homeBook} size={bookSize} portrait /></View> :
          <SpokenArtwork title={detailHeading} bookId={bookEntity?.id} book={atBook} size={atBook ? bookSize : 104} entityId={coverTrack?.asset === coverAsset ? coverTrack?.track : undefined} artworkRef={publisherEntry?.artworkRef || detailEntry?.artworkRef} />}
        <View style={atBook ? styles.bookCopy : styles.copy}>
        <Title style={atBook ? styles.bookTitle : styles.detailTitle}>{detailHeading}</Title>
        {bookCredit ? <Label tone="secondary" style={styles.byline}>{bookCredit}</Label> : null}
        {state.series && !episode ? <Label tone="secondary" style={styles.byline}>{state.series}</Label> : null}{state.narrator && !episode ? <Label tone="secondary" style={styles.byline}>Narrated by {state.narrator}</Label> : null}
        <Label tone="secondary" style={styles.metadata}>{episode ? [published(episode.publishedUtc), episode.durationSeconds ? `${episode.kind === 'episode' ? 'About ' : ''}${spokenTime(episode.durationSeconds)}` : undefined].filter(Boolean).join(' · ') : atBook ? [spokenTime(totalDuration), lastStartedChapter?.ordinal ? `Chapter ${lastStartedChapter.ordinal} of ${chapterCount}` : chapterCount ? `${chapterCount} ${chapterCount === 1 ? 'chapter' : 'chapters'}` : homeBook?.chapterLabel].filter(Boolean).join(' · ') : `${state.items.length}${state.next ? '+' : ''} ${state.items.length === 1 && !state.next ? 'episode' : 'episodes'}`}</Label>
      </View></View>
      {atBook && notice}
      {atBook && !state.loading && bookState.label ? <View style={styles.bookProgress}><Label tone={bookPoint?.completed ? 'accent' : 'secondary'}>{bookState.label}</Label>{bookState.fraction !== undefined ? <View accessible accessibilityRole="progressbar" accessibilityLabel="Book progress" accessibilityValue={{ min: 0, max: 100, now: Math.round(bookState.fraction * 100) }} style={[styles.progressTrack, { backgroundColor: colors.raised }]}><View style={[styles.progressFill, { backgroundColor: colors.accent, width: `${bookState.fraction * 100}%` }]} /></View> : null}</View> : null}
      {episodePoint ? <Label tone={episodePoint.completed ? 'accent' : 'secondary'}>{listeningLabel(episodePoint)}</Label> : null}
      {(atBook && state.items[0]) || episode || offlineResume ? <View style={[styles.detailActions, atBook && styles.bookActions]}><ActionButton icon="play" label={atBook ? homeBook && !bookPoint?.completed ? 'Resume' : bookPoint?.completed ? 'Listen again' : bookPoint?.partId ? 'Continue book' : canReadProgress && bookPoint ? 'Start book' : 'Play or resume book' : episodePoint?.completed ? 'Listen again' : episodePoint?.partId ? 'Continue episode' : 'Play episode'} busy={busy} disabled={localDetail && !offlineResume} style={atBook && styles.bookResume} onPress={() => { if (offlineResume && homeBook) void act(() => actions.playRecent!(homeBook), 'This download could not be resumed.'); else void play(episode || state.items[0]!, 0, true); }} />
        {actions.download && !localDetail && episode ? <ActionButton secondary icon="download" label="Download episode" busy={busy} onPress={() => void download(episode)} /> : null}
        {actions.download && !localDetail && atBook && state.items.length === 1 ? <IconButton name="download" label="Download audio" style={glass.pill} disabled={busy} onPress={() => void download(state.items[0]!)} /> : null}</View> : null}
      {bookEntity && <ActionButton secondary label="Server deletion options" onPress={() => setBookMenu(bookEntity.id)} />}
      {description && (episode || detailTab === 'about') ? <View style={styles.about}><SectionHeading title={episode ? 'About this episode' : atBook ? 'About this book' : 'About this show'} /><Label tone="secondary">{description}</Label></View> : null}
      {!episode ? <View style={[styles.tabs, { borderBottomColor: colors.border }]}>{([{ id: 'chapters', label: atBook ? 'Chapters' : 'Episodes' }, ...(atBook && state.items.length > 1 ? [{ id: 'files', label: 'Audio files' }] : []), { id: 'about', label: 'About' }] as const).map(tab => <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: detailTab === tab.id }} onPress={() => setDetailTab(tab.id as 'chapters' | 'about' | 'files')} style={[styles.tab, { borderBottomColor: detailTab === tab.id ? colors.accent : 'transparent' }]}><Label tone={detailTab === tab.id ? 'accent' : 'secondary'} style={styles.tabText}>{tab.label}</Label></Pressable>)}</View> : null}
      {detailTab === 'about' && atBook && state.metadataSource ? <MetadataCredits key={title} entries={[{ role: 'Book information', credit: { label: state.metadataSource } }]} /> : null}
      {detailTab === 'about' && !episode && atBook ? <ListeningDetails kind="book" title={title} author={state.author || detailEntry?.author || ''} hasDescription={!!description} /> : null}
      {detailTab === 'about' && !episode && !atBook && !description ? <Label tone="secondary">No description is available for this show.</Label> : null}
    </>}
    {!episode && (shelf ? pendingResume || continued.length > 0 : detailTab !== 'about') && state.items.length && !atBook ? <View style={styles.sectionTitle}><Title style={styles.sectionHeading}>{sectionLabel}</Title><Label tone="secondary">{state.items.length}{state.next ? '+' : ''} {shelf ? kind === 'books' ? state.items.length === 1 ? 'book' : 'books' : state.items.length === 1 ? 'show' : 'shows' : atBook ? state.items.length === 1 ? 'file' : 'files' : state.items.length === 1 ? 'episode' : 'episodes'}</Label></View> : null}
    {earlierHidden && <Pressable accessibilityRole="button" onPress={() => setShowEarlier(true)}
      accessibilityLabel="Show previous chapters" style={styles.previousChapters}><Label tone="secondary">Show previous chapters</Label></Pressable>}
    {filterable && state.items.length && detailTab !== 'about' ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>{([{ id: 'all', label: 'All' }, { id: 'started', label: 'In progress' }, { id: 'finished', label: 'Finished' }] as const).map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: filter === item.id }} onPress={() => setFilter(item.id)} style={[styles.filter, { backgroundColor: filter === item.id ? colors.accent : colors.surface }]}><Label style={{ color: filter === item.id ? colors.onAccent : colors.text }}>{item.label}</Label></Pressable>)}</ScrollView> : null}
    {progress.failed && filterable ? <Notice message="Some saved places could not be loaded. Your audio is still available; try refreshing when connected." /> : null}
  </View>;

  if (searchingLibrary) return active ? <SpokenLibrarySearch kind={kind} actions={actions} offlineBooks={offlineItems} onBack={back}
    onOpen={entry => { setSearchingLibrary(false); setRequestingBook(false); setDirectory('closed'); open(entry); }} /> : null;
  if (requestingBook && kind === 'books' && actions.bookRequests) return active ? <AudiobookRequests key={actions.bookRequests.scope + requestingBook} initialTab={requestingBook} api={actions.bookRequests.api} onBack={back}
    onOpen={(id, title) => { setRequestingBook(false); if (requestingBook === 'requests') onExitRequests?.(true); browse({ kind: 'book', id }, title, { kind: 'book', id, title }); }} /> : null;
  if (help) return <SpokenImportHelp kind={kind} serverReady={imported} onBack={back} onRefresh={() => { setHelp(false); refresh(); }} />;
  if (kind === 'podcasts' && trail.length === 1 && !episode) return <PodcastLanding directory={directory} active={active}
    onDirectoryChange={open => { if (open) setDirectory('open'); else if (directoryOpen) setDirectory('closed'); }} data={podcastData} capabilities={actions.capabilities}
    onOpen={open} onEpisode={(feed, selected) => { browse({ kind: 'episodes', id: feed.id }, feed.title, feed); setEpisode(selected); }}
    playError={error} busy={busy} onPlayEpisode={(feed, entry) => void act(async () => {
      await actions.play({ entry, entity: { kind: 'rss', id: entry.id }, resume: true, mediaKind: 'podcast',
        collectionTitle: feed.title, collectionAuthor: feed.author || entry.author, startSeconds: 0 });
    }, 'This episode could not be played. Check your connection and try again.')}
    onImport={() => setHelp(true)} onDownloads={actions.openDownloads} onCheckServer={actions.checkServer} />;
  if (!supported) return <ScrollView contentContainerStyle={styles.unavailable}><SpokenArtwork title={kind === 'books' ? 'Audiobooks' : 'Podcasts'} book={kind === 'books'} size={112} /><Title>{kind === 'books' ? 'A home for your audiobooks.' : 'Make room for your podcasts.'}</Title><Label tone="secondary">Your connected server does not support {kind === 'books' ? 'audiobooks' : 'podcasts'} yet. Update Cadence Server to add {kind === 'books' ? 'books, chapters and saved places' : 'RSS subscriptions and your own episode files'}.</Label><ActionButton secondary label={kind === 'books' ? 'How to add audiobooks' : 'How to add podcast files'} onPress={() => setHelp(true)} />{actions.checkServer ? <ActionButton label="Check server again" icon="refresh" busy={busy} onPress={() => void act(async () => { await actions.checkServer!(); }, 'Your server could not be checked. Try again when connected.')} /> : null}{error ? <Notice error message={error} /> : null}{actions.openDownloads ? <ActionButton secondary icon="download" label="Open Downloads" onPress={actions.openDownloads} /> : null}</ScrollView>;
  return <View style={styles.root} onLayout={event => setPaneWidth(event.nativeEvent.layout.width)}>
    {!shelf ? <View style={styles.heading}>{spotlight ? <IconButton name="back" label="Back to Home" onPress={back} /> : trail.length > 1 || episode ? <IconButton name="back" label={episode ? 'Back to episodes' : 'Back to your library'} onPress={back} disabled={busy} /> : null}<View style={{flex:1}}>{!spotlight && <Title style={styles.pageTitle}>{episode ? 'Episode' : atBook ? 'Audiobook' : 'Podcast'}</Title>}</View><IconButton name="refresh" label="Refresh collection" onPress={refresh} disabled={state.loading || state.loadingMore || busy} /></View> : null}
    {kind === 'podcasts' && imported && rss && shelf ? <View style={[styles.sources, { backgroundColor: colors.surface }]}>{([{ kind: 'feeds', label: 'Subscriptions' }, { kind: 'shows', label: 'Imported files' }] as const).map(source => <Pressable key={source.kind} accessibilityRole="tab" accessibilityState={{ selected: source.kind === state.scope.kind }} onPress={() => browse({ kind: source.kind }, 'Podcasts', undefined, true)} style={[styles.source, { backgroundColor: source.kind === state.scope.kind ? colors.raised : 'transparent' }]}><Label tone={source.kind === state.scope.kind ? 'accent' : 'secondary'} style={styles.tabText}>{source.label}</Label></Pressable>)}</View> : null}
    <View style={styles.panes}>
      {hasMaster ? <FlatList<SpokenEntry> accessibilityLabel={kind === 'books' ? 'Audiobook library' : 'Podcast library'}
        style={[styles.master, { borderRightColor: colors.border }]} contentContainerStyle={styles.masterContent}
        data={shelfEntries.current} keyExtractor={item => item.id}
        ListHeaderComponent={<Title style={styles.masterTitle}>{kind === 'books' ? 'Your audiobooks' : 'Your shows'}</Title>}
        renderItem={({ item }) => {
          const selected = currentTrail.entry?.id === item.id;
          return <MotionPressable accessibilityRole="button" accessibilityLabel={`Open ${item.title}`} accessibilityState={{ selected }}
            disabled={busy} onPress={() => open(item, true)} style={[styles.masterItem, { backgroundColor: selected ? colors.soft : 'transparent', borderColor: selected ? colors.highlight : 'transparent' }]}>
            <SpokenArtwork title={item.title} bookId={item.kind === 'book' ? item.id : undefined} book={kind === 'books'} artworkRef={item.artworkRef} size={44} />
            <View style={styles.copy}><Label numberOfLines={2} style={styles.masterText}>{item.title}</Label>{item.author ? <Label numberOfLines={1} tone="secondary" style={styles.small}>{item.author}</Label> : null}</View>
          </MotionPressable>;
        }} /> : null}
      <MotionScene destination={scopeKey(state.scope) + (episode?.id || '') + detailTab} style={styles.detailPane}>
    <FlatList<Row> ref={list} refreshing={pulling} onRefresh={pullRefresh} key={shelf ? `shelf-${columns}` : 'detail'} data={pendingShelf ? [] : rows} numColumns={shelf ? columns : 1}
      keyExtractor={row => row.key} contentContainerStyle={[styles.list, shelf && styles.libraryShelf]} columnWrapperStyle={shelf && columns > 1 ? styles.columns : undefined}
      keyboardShouldPersistTaps="handled" initialNumToRender={10} maxToRenderPerBatch={10} windowSize={7}
      onViewableItemsChanged={viewable} viewabilityConfig={{ itemVisiblePercentThreshold: 30 }}
      onScroll={event => { if (!episode) offsets.current.set(scopeKey(state.scope), event.nativeEvent.contentOffset.y); }} scrollEventThrottle={100}
      onContentSizeChange={() => { if (restoreOffset.current !== undefined && !state.loading && !pendingShelf) { list.current?.scrollToOffset({ offset: restoreOffset.current, animated: false }); restoreOffset.current = undefined; } }}
      onEndReachedThreshold={.5} onEndReached={() => { if (!state.error && state.next && filter === 'all') void pager.more(); }}
      ListHeaderComponent={pendingShelf ? <BookShelfLoading columns={columns} cardWidth={cardWidth} continueWidth={continueWidth} continueHeight={bookCardHeight} progress={canReadProgress} requests={!!actions.bookRequests} /> : header}
      renderItem={({ item: row }) => shelf ? <Pressable accessibilityRole="button" accessibilityLabel={`Open ${row.entry.title}${row.entry.author ? ` by ${row.entry.author}` : ''}${listeningLabel(progressFor(row.entry)) ? `, ${listeningLabel(progressFor(row.entry))}` : ''}`} disabled={busy} onPress={() => open(row.entry)} style={({ pressed }) => [styles.shelfItem, columns === 1 ? styles.shelfRow : { width: cardWidth }, { opacity: pressed ? .75 : 1 }]}>
        <SpokenArtwork title={row.entry.title} bookId={row.entry.kind === 'book' ? row.entry.id : undefined} book={kind === 'books'} artworkRef={row.entry.artworkRef} size={columns === 1 ? 76 : cardWidth} /><View style={styles.shelfCopy}><Label style={styles.itemTitle} numberOfLines={3}>{row.entry.title}</Label>{row.entry.author ? <Label tone="secondary" numberOfLines={2}>{row.entry.author}</Label> : null}<Label tone={progressFor(row.entry)?.completed ? 'accent' : 'secondary'} style={styles.small}>{listeningLabel(progressFor(row.entry)) || (row.entry.kind === 'feed' ? 'RSS podcast' : kind === 'books' ? 'Audiobook' : 'Imported show')}</Label></View>
      </Pressable> : <View style={[styles.row, atBook && glass.panel, atBook && styles.bookRow, { borderBottomColor: colors.border }]}><View style={styles.rowMain}><Pressable accessibilityRole="button" accessibilityLabel={`${atBook ? 'Play' : 'Open'} ${row.chapter?.title || row.entry.title}`} disabled={busy || !!homeBook && localDetail && (row.entry.id !== homeBook.partId || !homeBook.downloadId || !actions.playOfflineChapter)} accessibilityState={{selected:atBook && row === lastStartedChapter}} onPress={() => row.chapter ? void play(row.entry, row.chapter.startSeconds) : atBook ? void play(row.entry) : open(row.entry)} style={styles.mainRow}>
        {atBook ? <View style={[styles.chapterNumber, { backgroundColor: colors.surface }]}>{row === lastStartedChapter ? <Icon name="play" color={colors.accent} size={18} /> : row.ordinal ? <Label tone="secondary">{row.ordinal}</Label> : <Icon name="play" color={colors.accent} size={20} />}</View> : <SpokenArtwork title={row.entry.title} size={56} artworkRef={row.entry.artworkRef} />}
        <View style={styles.copy}><Label style={styles.itemTitle}>{row.chapter?.title || row.entry.title}</Label><Label tone="secondary" style={styles.small}>{row.chapter ? `Starts at ${durationLabel(row.chapter.startSeconds)}${state.items.length > 1 ? ` · ${row.entry.title}` : ''}` : [published(row.entry.publishedUtc), row.entry.durationSeconds ? `${row.entry.kind === 'episode' ? 'About ' : ''}${spokenTime(row.entry.durationSeconds)}` : undefined, listeningLabel(progressFor(row.entry))].filter(Boolean).join(' · ') || 'Audio available'}</Label></View><Icon name={atBook ? 'play' : 'chevron'} color={colors.secondary} size={20} />
      </Pressable>{!row.chapter && actions.download ? <IconButton name="download" label={`Download ${row.entry.title}`} onPress={() => void download(row.entry)} disabled={busy} /> : null}</View>
      {detailTab === 'files' && row.entry.chapters?.length ? <ActionButton secondary label={`View ${row.entry.chapters.length} chapters`} onPress={() => setChapterPart(row.entry)} style={styles.fileChapters} /> : null}
    </View>}
      ListEmptyComponent={hideEmpty ? undefined : pendingFilter ? <SkeletonGroup label="Checking saved places"><BookGridBlocks columns={columns} cardWidth={cardWidth} /></SkeletonGroup> : loadingEmpty ? <MediaRowsSkeleton label={state.loading ? 'Loading your collection' : 'Checking saved places'} /> : <View style={styles.empty}>{!state.items.length ? <SpokenArtwork title={kind === 'books' ? 'Your next book' : 'Your next listen'} book={kind === 'books'} size={104} /> : null}<Title style={styles.emptyTitle}>{state.error ? 'Your library is still yours.' : filter !== 'all' ? filter === 'finished' ? 'No finished listens here yet.' : 'Ready when you are.' : kind === 'books' ? 'A good book starts here.' : state.scope.kind === 'feeds' ? 'Follow your next favorite show.' : 'Your own episodes, together.'}</Title><Label tone="secondary" style={styles.centered}>{state.error ? 'Check your connection, then refresh to see your library.' : filter !== 'all' ? 'Choose All to find something to listen to. Saved places appear as you listen.' : state.scope.kind === 'feeds' && subscriptions ? 'Use the Add button above to follow a public RSS feed. New episodes will appear here.' : shelf ? `Import ${kind === 'books' ? 'a book' : 'your podcast files'} on your server, then refresh this library.` : 'There is no audio in this collection yet. Refresh after it has been imported.'}</Label>{filter !== 'all' ? <ActionButton secondary label="Show all" onPress={() => setFilter('all')} /> : <ActionButton secondary label="Refresh collection" icon="refresh" onPress={refresh} />}{actions.openDownloads ? <ActionButton secondary icon="download" label="Open Downloads" onPress={actions.openDownloads} /> : null}</View>}
      ListFooterComponent={<View style={styles.footer}>{!episode && state.next ? <ActionButton secondary label="Load more" busy={state.loadingMore} onPress={() => void pager.more()} /> : null}{!episode && state.scope.kind === 'episodes' && subscriptions ? <FeedSubscription feed={state.scope.id} name={title} onChange={() => browse({ kind: 'feeds' }, 'Podcasts', undefined, true)} /> : null}</View>} />
      </MotionScene>
    </View>
    {active && bookEntity && bookMenu === bookEntity.id && <GlassSheet visible accessibilityLabel="Dismiss audiobook actions" onRequestClose={() => setBookMenu(undefined)}>
      <SheetScrollView contentContainerStyle={styles.list}><Title>{title}</Title>
        {deletion ? <DeleteTrackAction key={bookEntity.id} book track={{ id: bookEntity.id, title, artist: state.author ?? detailEntry?.author }}
          deletion={deletion} onCancel={() => setBookMenu(undefined)} onDone={() => { setBookMenu(undefined); back(); }} /> : <>
          <Label accessibilityLiveRegion="polite" tone="secondary">{bookDeletionHint}</Label>
          <ActionButton secondary label="Close" onPress={() => setBookMenu(undefined)} />
        </>}
      </SheetScrollView>
    </GlassSheet>}
    <GlassSheet visible={active && !!chapterPart} accessibilityLabel="Dismiss chapters" onRequestClose={() => setChapterPart(undefined)}>
      <View style={styles.heading}><View style={styles.copy}><Title style={styles.pageTitle}>Chapters</Title><Label tone="secondary">{chapterPart?.title}</Label></View><IconButton name="close" label="Close chapters" onPress={() => setChapterPart(undefined)} /></View>
      {error ? <Notice error message={error} /> : null}
      <SheetFlatList data={chapterPart?.chapters || []} keyExtractor={(_, index) => String(index)} contentContainerStyle={styles.list}
        renderItem={({ item, index }) => <Pressable accessibilityRole="button" accessibilityLabel={`Play chapter ${index + 1}: ${item.title}`} disabled={busy}
          onPress={() => { if (chapterPart) void play(chapterPart, item.startSeconds); }}
          style={[styles.mainRow, styles.row, { borderBottomColor: colors.border }]}>
          <View style={styles.copy}><Label>{item.title}</Label><Label tone="secondary">{durationLabel(item.startSeconds)}</Label></View><Icon name="play" color={colors.accent} size={22} />
        </Pressable>} />
    </GlassSheet>
  </View>;
}
function BookGridBlocks({ columns, cardWidth }: { columns: number; cardWidth: number }) {
  const jacket = columns === 1 ? 76 : cardWidth;
  return <View>{[0, 1].map(row => <View key={row} style={styles.skeletonGridRow}>
    {Array.from({ length:columns }, (_, col) => <View key={col} style={[styles.shelfItem, columns === 1 ? styles.shelfRow : { width:cardWidth }]}>
      <SkeletonBlock style={{ width:jacket, height:jacket * 1.3, borderRadius:10 }} />
      <View style={[styles.shelfCopy, columns === 1 && {flex:1}]}>
        <SkeletonBlock style={styles.skeletonTitle} /><SkeletonBlock style={styles.skeletonByline} />
      </View>
    </View>)}
  </View>)}</View>;
}

function ResumeCardSkeleton({width, height}: {width: number; height: number}) {
  const { colors } = useCadenceTheme();
  return <View style={[styles.continueCard, {width, minHeight:height, backgroundColor:colors.surface, borderColor:colors.border}]}>
    <SkeletonBlock style={{width:78, height:78 * 1.3, borderRadius:10}} />
    <View style={[styles.copy, {gap:10}]}><SkeletonBlock style={styles.skeletonTitle} /><SkeletonBlock style={styles.skeletonByline} /><SkeletonBlock style={{width:84, height:30, borderRadius:8}} /></View>
  </View>;
}

function BookShelfLoading({ columns, cardWidth, continueWidth, continueHeight, progress, requests }: {
  columns: number; cardWidth: number; continueWidth: number; continueHeight: number; progress: boolean; requests: boolean;
}) {
  return <SkeletonGroup label="Loading your audiobooks">
    <View style={styles.listHeader}>
      <View style={[styles.shelfToolbar, {minHeight:48}]}><SkeletonBlock style={{width:150, height:23}} /></View>
      {progress ? <ResumeCardSkeleton width={continueWidth} height={continueHeight} /> : null}
      {requests ? <SkeletonBlock style={{height:48, borderRadius:12}} /> : null}
      {progress ? <>
        <View style={[styles.sectionTitle, {minHeight:28}]}><SkeletonBlock style={{width:130, height:21}} /></View>
        <View style={[styles.skeletonGridRow, styles.filters]}>{[50, 90, 80].map(w => <SkeletonBlock key={w} style={{width:w, height:48, borderRadius:24}} />)}</View>
      </> : null}
    </View>
    <BookGridBlocks columns={columns} cardWidth={cardWidth} />
  </SkeletonGroup>;
}

const styles = StyleSheet.create({
  skeletonGridRow: {flexDirection:'row', gap:16},
  skeletonTitle: {height:17, width:'91%', borderRadius:4}, skeletonByline: {height:13, width:'59%', borderRadius:4},
  panes: { flex: 1, flexDirection: 'row', minHeight: 0 }, detailPane: { flex: 1, minWidth: 0 }, master: { width: '34%', maxWidth: 325, flexGrow: 0, borderRightWidth: StyleSheet.hairlineWidth }, masterContent: { paddingHorizontal: 10, paddingBottom: 20, gap: 4 },
  masterTitle: { marginHorizontal: 6, marginBottom: 8, fontSize: 19, lineHeight: 25 }, masterItem: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 8 }, masterText: { fontSize: 14, lineHeight: 19, fontWeight: '700' },
  resume: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: 9, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 12 },
  bookCopy: {width:'100%'}, bookTitle: {fontSize:32,lineHeight:39,letterSpacing:-.5,fontWeight:'700'}, bookActions:{flexDirection:'row',flexWrap:'wrap'}, bookResume:{flexGrow:1,maxWidth:360,borderRadius:26},
  previousChapters:{minHeight:42,alignSelf:'flex-start',justifyContent:'center'},
  bookRow:{borderRadius:0,borderWidth:0,paddingHorizontal:12}, root: { flex: 1, minHeight: 0 }, heading: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, gap: 8 }, pageTitle: { fontSize: 27, lineHeight: 34, flex: 1 },
  copy: { flex: 1, minWidth: 0 }, sources: { flexDirection: 'row', marginHorizontal: 20, borderRadius: 13, padding: 4, marginBottom: 16 }, source: { flex: 1, minHeight: 48, padding: 10, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  libraryShelf: {paddingTop:12},
  list: { paddingHorizontal: 20, paddingBottom: 28 }, listHeader: { gap: 20 }, columns: { gap: 16 }, shelfItem: { marginBottom: 24, gap: 10 }, shelfRow: { flexDirection: 'row', alignItems: 'center', gap: 16 }, shelfCopy: { gap: 4, flexShrink: 1 },
  shelfToolbar: { flexDirection: 'row', alignItems: 'center', gap: 4 }, sectionHeading: { flexGrow: 1, fontSize: 22, lineHeight: 30, letterSpacing:-.38, fontWeight:'700', flexShrink: 1 }, continueStrip: { gap: 12 }, continueCard: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', minHeight: 110 }, itemTitle: { fontSize: 16, lineHeight: 23, fontWeight: '600' }, small: { fontSize: 13, lineHeight: 20, marginTop: 4 },
  detailHero: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingTop: 8 }, stacked: { flexDirection: 'column', alignItems: 'flex-start' }, detailTitle: { fontSize: 28, lineHeight: 35, letterSpacing:-.45, fontWeight:'700' }, byline: { marginTop: 8 }, metadata: { fontSize: 13, lineHeight: 20, marginTop: 12 },
  detailActions: { gap: 10 }, about: { gap: 12 }, bookProgress: { gap: 10 }, progressTrack: { height: 4, borderRadius: 2, overflow: 'hidden' }, progressFill: { height: 4 },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, flexWrap: 'wrap' }, tab: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 2 }, tabText: { fontWeight: '600' },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }, filters: { gap: 8, paddingBottom: 16 }, filter: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 24 },
  row: { borderBottomWidth: StyleSheet.hairlineWidth }, rowMain: { flexDirection: 'row', alignItems: 'center', gap: 8 }, mainRow: { flex: 1, minHeight: 84, flexDirection: 'row', alignItems: 'center', paddingVertical: 16, gap: 12 }, chapterNumber: { minWidth: 40, minHeight: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center' }, fileChapters: { alignSelf: 'flex-start', marginBottom: 14 },
  empty: { paddingVertical: 32, gap: 20, alignItems: 'center' }, emptyTitle: { fontSize: 24, lineHeight: 31, textAlign: 'center' }, centered: { textAlign: 'center' }, footer: { marginTop: 24, gap: 20 }, unavailable: { padding: 24, gap: 24, paddingBottom: 32 },
});
