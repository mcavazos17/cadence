import { INTELLIGENCE_CAPABILITY } from '../src/session/intelligence';
import { DownloadsScreen } from './downloads';
import { DiscoveryPane } from './discovery';
import { SavedPane } from './saved';
import { TimedMix, type TimedMixActions } from '../src/ui/TimedMix';
import type { GatefoldAdapter } from '../src/ui/gatefold-model';
import { downloadedMixTracks, loadGatefold, mixSources, requireListeningScope, serverMixTracks } from '../src/library/fold-listening';
import { listeningScopeKey } from '../src/listening/types';
import { useAppearancePreference } from '../src/ui/AppearancePreferences';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { downloads } from '../src/offline/native';
import { playback, usePlayback } from '../src/playback';
import { musicContinuation, musicQueueWindow } from '../src/playback/music-continuation';
import { session } from '../src/session/native';
import { SessionError, trackItem } from '../src/session/client';
import { ProofScreen, type ProofScreenProps } from '../src/ui/ProofScreen';
import type { ArtistTab } from '../src/ui/ArtistProfile';
import { CatalogPager, musicCreditDestination, parseCatalogPage, type Album, type CatalogScope } from '../src/session/catalog';
import type { SpokenSelection } from '../src/session/spoken';
import type { MediaQueueItem, PlaybackSnapshot, QueueItem } from '../src/contracts/playback';
import { useSpokenProgress } from '../src/listening/use-spoken-progress';
import { attachPhoneProgress } from '../src/car/phone-controls';
import { clearArtwork } from '../src/artwork/cache';
import { clearMusicMetadata, verifiedReleaseFacts } from '../src/metadata/native';
import { uuid } from 'expo';
import { readShelfProgress as readProgress } from '../src/listening/native';
import { cachedBook, forgetCachedBook } from '../src/listening/book-cache-native';
import { useRecentListens, clearRecentListens, forgetRecentListen } from '../src/listening/recent-native';
import { mergeRecentListens, resumeRecentSpoken, type RecentListen } from '../src/listening/recent';
import { MusicHistoryRecorder, recentPlayableMusic } from '../src/session/music-history';
import { requestLibraryPage, clearLibraryCache, libraryCatalogChanged, cachedMixTracks, librarySearchFeed } from '../src/library/native';
import { resolveRequestedMusic, restoreQueueJournal } from '../src/offline/queue-restore';
import { ALBUM_REVIEW_CAPABILITY, type MusicRequest } from '../src/music-requests/types';
import { clearQueueJournal, prepareQueueReapproval, readQueueScope } from '../src/offline/queue-journal';
import { clearPlaybackPreferences } from '../src/playback/preferences-native';
import { OfflineRequestGate, parseOfflineRequest } from '../src/listening/offline-request';
import { OfflineSpokenError } from '../src/listening/offline-spoken';
import { DownloadError } from '../src/offline/model';
import { PlaybackCommandError } from '../src/playback/controller';



const resolveCoverTrack = session.trackForAsset.bind(session);
const albumReviewApi = { get: session.albumImportReview.bind(session), decide: session.decideAlbumImportReview.bind(session) };
const requestApi = {
  options: session.musicRequestOptions.bind(session),
  list: session.musicRequests.bind(session),
  search: session.searchMusicRequests.bind(session),
  create: session.createMusicRequest.bind(session),
  get: session.musicRequest.bind(session),
};
const supportsProtectedDeletion = () => {
  const capabilities = session.capabilities;
  return ['music-deletion', 'music-deletion-eligibility', 'torrent-protected-deletion'].every(capability => capabilities.includes(capability));
};

interface QueueRestoreIssue {
  generation: number;
  origin: string | undefined;
  scope: string;
  queue: PlaybackSnapshot['queue'];
  offline: boolean;
  network: boolean;
  retrying: boolean;
}

export default function Cadence() {
  const snapshot = usePlayback('browse');
  const [connection, setConnection] = useState<ProofScreenProps['connection']>({ phase: 'restoring' });
  const reapprovalOrigin = useSyncExternalStore(session.subscribeReapproval, () => session.reapprovalOrigin);
  const [pager] = useState(() => new CatalogPager(requestLibraryPage));
  const catalog = useSyncExternalStore(pager.subscribe, pager.getSnapshot);
  const catalogTracks = catalog.items.filter(item => item.kind === 'track');
  const playableTracks = () => catalogTracks.filter(item => item.available).map(trackItem);
  const [trail, setTrail] = useState<{ scope: CatalogScope; title: string; artistTab?: ArtistTab; mixedLibraryScope?: string }[]>([{ scope: { kind: 'tracks', query: '' }, title: 'Your music' }]);
  const {theme, setTheme} = useAppearancePreference();
  const generation = useRef(0);
  const operation = useRef<number | undefined>(undefined);
  const operationSequence = useRef(0);
  const [openingBook, setOpeningBook] = useState<{ operationId: number; generation: number; title: string }>();
  const restoringQueue = useRef<number | undefined>(undefined);
  const [queueIssue, setQueueIssue] = useState<QueueRestoreIssue>();
  const pendingQueue = useRef<QueueRestoreIssue | undefined>(undefined);
  const retryReconnectedQueue = useRef<() => Promise<void>>(async () => {});
  const reconnectAfterRestore = useRef<{ generation:number; scope:string } | undefined>(undefined);
  const sessionRecoveryPending = useRef(false);
  const enteringRenewalCode = useRef(false);
  const retryingConnection = useRef<{ generation: number; promise: Promise<boolean> } | undefined>(undefined);
  const started = useRef(false);
  const [initialized, setInitialized] = useState(false);
  const [offlineRequests] = useState(() => new OfflineRequestGate());
  const route = useLocalSearchParams<{ offlineId?: string; offlineRequest?: string }>();
  const progress = useSpokenProgress(snapshot, session.capabilities.includes('listening-progress'), playSpoken);
  useEffect(() => attachPhoneProgress(progress), [progress]);
  const identity = session.listeningIdentity;
  const scopeKey = !reapprovalOrigin && connection.phase === 'connected' && identity ? JSON.stringify([identity.origin, identity.serverId,
    identity.libraryId, identity.principalId, identity.deviceSessionId]) : '';
  const [albumShelf, setAlbumShelf] = useState<{ scope: string; albums: Album[] }>();
  const [songShelf, setSongShelf] = useState<{ scope: string; items: QueueItem[] }>();
  useEffect(() => {
    if (!scopeKey) { setSongShelf(undefined); return; }
    if (catalog.revision > 0 && catalog.scope.kind === 'tracks' && !catalog.scope.query && !catalog.loading && !catalog.error) {
      setSongShelf({ scope: scopeKey, items: catalog.items.flatMap(item => item.kind === 'track' && item.available ? [trackItem(item)] : []).slice(0, 8) });
    }
  }, [scopeKey, catalog]);
  const homeSongs = songShelf?.scope === scopeKey ? songShelf.items : [];
  const [deletedBook, setDeletedBook] = useState<{ scope: string; id: string; revision: number }>();
  const [shelfRevision, setShelfRevision] = useState(0);
  const parentScope = trail[trail.length - 2]?.scope;
  const artistId = catalog.scope.kind === 'artistTracks' ? catalog.scope.id
    : catalog.scope.kind === 'albumTracks' && parentScope?.kind === 'artistTracks' ? parentScope.id : undefined;
  const artistAlbums = useMemo(() => new CatalogPager(requestLibraryPage), [scopeKey]);
  const artistShelfRevision = useRef(shelfRevision);
  const artistPage = useSyncExternalStore(artistAlbums.subscribe, artistAlbums.getSnapshot);
  useEffect(() => {
    if (!scopeKey || !artistId) return;
    const refresh = artistShelfRevision.current !== shelfRevision;
    artistShelfRevision.current = shelfRevision;
    void artistAlbums.select({ kind: 'albums', artistId }, refresh).catch(() => {});
  }, [artistAlbums, scopeKey, artistId, shelfRevision]);
  useEffect(() => {
    if (!scopeKey) { setAlbumShelf(undefined); return; }
    let active = true;
    void session.requestCatalog('/albums?take=8&available=true').then(raw => {
      const albums = parseCatalogPage(raw, { kind: 'albums' }).items.filter((item): item is Album => item.kind === 'album' && item.available);
      if (active) setAlbumShelf({ scope: scopeKey, albums });
    }).catch(() => {
      if (active) setAlbumShelf(previous => previous?.scope === scopeKey ? previous : { scope: scopeKey, albums: [] });
    });
    return () => { active = false; };
  }, [scopeKey, shelfRevision]);
  const [recentShelf, setRecentShelf] = useState<{ scope: string; items: (QueueItem & { playedAt: number })[] }>();
  const hasHistory = session.capabilities.includes('music-collections');
  useEffect(() => {
    if (!scopeKey || !hasHistory) { setRecentShelf(undefined); return; }
    let active = true;
    const requestGeneration = generation.current;
    const since = Date.now();
    const current = () => active && requestGeneration === generation.current;
    void recentPlayableMusic(() => session.history(), id => session.requestCatalog('/tracks/' + id), current)
      .then(items => { if (current()) setRecentShelf(previous => {
        const added = previous?.scope === scopeKey ? previous.items.filter(item => item.playedAt >= since) : [];
        return { scope: scopeKey, items: [...added, ...items.filter(item => !added.some(row => row.id === item.id))].slice(0, 4) };
      }); })
      .catch(() => {
        if (current()) setRecentShelf(previous => previous?.scope === scopeKey ? previous : { scope: scopeKey, items: [] });
      });
    return () => { active = false; };
  }, [scopeKey, hasHistory, shelfRevision]);
  const recentSongs = useMemo(() => hasHistory && recentShelf?.scope === scopeKey ? recentShelf.items : [], [hasHistory, recentShelf, scopeKey]);
  const offline = connection.phase === 'error' || connection.phase === 'disconnected';
  const [downloadScope, setDownloadScope] = useState('');
  useEffect(() => {
    let current = true;
    setDownloadScope('');
    if (connection.offlineMix && downloads.available) void readQueueScope().then(value => {
      if (current) setDownloadScope(listeningScopeKey(value));
    }).catch(() => {});
    return () => { current = false; };
  }, [connection.offlineMix, connection.serverUrl]);
  const mixScope = scopeKey || (connection.offlineMix ? downloadScope : '');
  const [searchSession,setSearchSession] = useState<{scope: string; feed: ReturnType<typeof librarySearchFeed>}>();
  useEffect(() => { setSearchSession(mixScope ? {scope:mixScope,feed:librarySearchFeed(mixScope)} : undefined); }, [mixScope,shelfRevision]);
  const searchFeed = searchSession?.scope === mixScope ? searchSession.feed : undefined;
  const localListens = useRecentListens(scopeKey, connection.phase);
  const recentListens = useMemo(() => mergeRecentListens(localListens, recentSongs), [localListens, recentSongs]);
  const [history] = useState(() => new MusicHistoryRecorder(() => uuid.v4(), async (eventId, trackId) => {
    const requestGeneration = generation.current;
    const state = playback.getSnapshot();
    const track = state.queue[state.index];
    const identity = session.listeningIdentity;
    const key = identity && JSON.stringify([identity.origin, identity.serverId, identity.libraryId, identity.principalId, identity.deviceSessionId]);
    const recent = track?.id === trackId ? { ...track, playedAt: Date.now() } : undefined;
    await session.recordMusic(eventId, trackId);
    if (recent && key && requestGeneration === generation.current) setRecentShelf(previous => {
      const rows = previous?.scope === key ? previous.items : [];
      if (rows.some(item => item.id === trackId && item.playedAt > recent.playedAt)) return previous;
      return { scope: key, items: [recent, ...rows.filter(item => item.id !== trackId)].sort((a, b) => b.playedAt - a.playedAt).slice(0, 4) };
    });
  }));
  useEffect(() => {
    if (connection.phase === 'connected' && session.capabilities.includes('music-collections')) history.observe(snapshot);
    else history.clear();
  }, [connection.phase, history, snapshot]);

  function showInterruptedRenewal(failure?: unknown) {
    const origin = session.reapprovalOrigin;
    if (!origin && !(failure instanceof SessionError && failure.code === 'refresh_uncertain')) return false;
    sessionRecoveryPending.current = false;
    setConnection({ phase: enteringRenewalCode.current ? 'approval' : 'error', reapproval:true,
      serverUrl:origin ?? session.serverOrigin, serverLabel:session.serverName,
      message: enteringRenewalCode.current ? undefined : 'Your server needs a fresh device approval to renew this connection.' });
    return true;
  }

  function openRenewalApproval() {
    if (!session.reapprovalOrigin) return;
    enteringRenewalCode.current = true;
    showInterruptedRenewal();
  }
  useEffect(() => {
    if (reapprovalOrigin) showInterruptedRenewal();
  }, [reapprovalOrigin]);
  function cancelRenewalApproval() {
    if (operation.current !== undefined || !enteringRenewalCode.current) return;
    enteringRenewalCode.current = false;
    showInterruptedRenewal();
  }

  const load = useCallback(async (scope?: CatalogScope, more = false, checkServer = false) => {
    if (session.reapprovalOrigin) { showInterruptedRenewal(); return; }
    const requestGeneration = generation.current;
    const reconnecting = !session.isConnected || sessionRecoveryPending.current;
    let queueRetry: Promise<void> | undefined;
    // An offline queue can render the library before the HTTPS session restores.
    // Refresh must retry that session, not treat a missing in-memory token as denial.
    if (reconnecting) {
      let retry = retryingConnection.current;
      if (!retry || retry.generation !== requestGeneration) {
        retry = { generation: requestGeneration, promise: session.restore() };
        retryingConnection.current = retry;
      }
      try {
        const restored = await retry.promise;
        if (requestGeneration !== generation.current) return;
        if (!restored) { cancelQueueRecovery(); setConnection({ phase: 'disconnected' }); return; }
        sessionRecoveryPending.current = false;
        setConnection({ phase: 'connected', serverLabel: session.serverName, serverUrl: session.serverOrigin });
        queueRetry = retryReconnectedQueue.current();
      } catch (failure) {
        if (requestGeneration === generation.current) {
          if (showInterruptedRenewal(failure)) return;
          if (failure instanceof SessionError && ['approval_required', 'access_denied', 'identity_changed'].includes(failure.code)) cancelQueueRecovery();
          setConnection({ phase: 'error', serverUrl: session.serverOrigin, offlineMix: failure instanceof SessionError && failure.code === 'network',
            message: failure instanceof SessionError ? failure.message : 'Your saved connection could not be restored.' });
        }
        return;
      } finally { if (retryingConnection.current === retry) retryingConnection.current = undefined; }
    }
    let revision = pager.getSnapshot().revision;
    try {
      if (checkServer) {
        if (pager.getSnapshot().loading || pager.getSnapshot().loadingMore) return;
        await session.refreshCapabilities();
        if (requestGeneration !== generation.current || revision !== pager.getSnapshot().revision) return;
        pager.invalidate(true);
        setShelfRevision(value => value + 1);
      }
      const pending = more ? pager.loadMore() : scope ? pager.select(scope) : pager.refresh();
      revision = pager.getSnapshot().revision;
      await pending;
      if (requestGeneration !== generation.current || revision !== pager.getSnapshot().revision) return;
      if (showInterruptedRenewal()) return;
      setConnection({ phase: 'connected', serverLabel: session.serverName, serverUrl: session.serverOrigin });
    } catch (failure) {
      if (requestGeneration !== generation.current || revision !== pager.getSnapshot().revision) return;
      if (showInterruptedRenewal(failure)) return;
      if (failure instanceof SessionError && ['approval_required', 'access_denied', 'identity_changed'].includes(failure.code)) {
        cancelQueueRecovery();
        await playback.stop();
        if (requestGeneration !== generation.current) return;
        pager.clear();
        try { clearMusicMetadata(); await clearRecentListens(); } finally { await session.logout(failure.code !== 'identity_changed'); }
        if (requestGeneration !== generation.current) return;
        setConnection({ phase: 'error', message: failure.message });
      } else if (checkServer) setConnection(previous => ({ ...previous, message: 'Could not refresh your server. Try again when the connection is available.' }));
    } finally { await queueRetry; }
  }, [pager]);

  function browse(scope: CatalogScope, title: string, reset = false, origin?: 'mixedLibrary') {
    const entry = {scope, title, mixedLibraryScope: origin === 'mixedLibrary' ? scopeKey : undefined};
    setTrail(previous => reset ? [entry] : [...previous, entry]);
    return load(scope);
  }
  function back() {
    if (trail.length < 2) return;
    const previous = trail.slice(0, -1);
    setTrail(previous);
    return load(previous[previous.length - 1]!.scope);
  }

  function reportQueueIssue(issue?: QueueRestoreIssue) {
    pendingQueue.current = issue;
    setQueueIssue(issue);
  }

  function cancelQueueRecovery() {
    if (operation.current !== undefined && operation.current === restoringQueue.current) operation.current = undefined;
    restoringQueue.current = undefined;
    reconnectAfterRestore.current = undefined;
    reportQueueIssue();
  }

  async function restorePlayback(restoreGeneration: number, retry?: QueueRestoreIssue, offlineAttempt = false) {
    const initialQueue = playback.getSnapshot().queue;
    const scope = listeningScopeKey(session.listeningIdentity);
    const origin = session.serverOrigin;
    if (restoreGeneration !== generation.current || operation.current !== undefined) return;
    if (retry && (pendingQueue.current !== retry || retry.queue !== initialQueue || !origin || retry.origin !== origin ||
      (scope && retry.scope && retry.scope !== scope))) return;
    const id = ++operationSequence.current;
    operation.current = id;
    restoringQueue.current = id;
    let savedScope = retry ? retry.scope : scope;
    const ownsOperation = () => restoreGeneration === generation.current && operation.current === id;
    const owns = () => {
      if (!ownsOperation() || session.serverOrigin !== origin) return false;
      const liveScope = listeningScopeKey(session.listeningIdentity);
      return offlineAttempt ? !liveScope || liveScope === savedScope : liveScope === scope;
    };
    if (retry) reportQueueIssue({ ...retry, generation: restoreGeneration, retrying: true });
    try {
      if (!savedScope && (offlineAttempt || retry?.offline)) {
        savedScope = listeningScopeKey(await readQueueScope());
        if (!ownsOperation() || session.serverOrigin !== origin) return;
        const connectedScope = listeningScopeKey(session.listeningIdentity);
        if (connectedScope && connectedScope !== savedScope) { reportQueueIssue(); return; }
      }
      if (!owns()) return;
      const recovered = await progress.recover(owns, true);
      if (!owns()) return;
      const live = playback.getSnapshot().queue;
      if (live.length) {
        // The running player may belong to Auto or a newer selection. Never reinstall
        // the old queue; reattach only the queue present when recovery started.
        if (live === initialQueue) await progress.reattach(recovered, owns);
      } else if (await restoreQueueJournal(owns) && owns()) {
        await progress.reattach(recovered, owns);
      }
      if (owns()) reportQueueIssue();
    } catch (failure) {
      const unbound = !savedScope && (offlineAttempt || !!retry?.offline);
      if (!owns() && !(unbound && ownsOperation() && session.serverOrigin === origin)) return;
      if (showInterruptedRenewal(failure)) return;
      reportQueueIssue({ generation: restoreGeneration, origin, scope: savedScope, offline: offlineAttempt || unbound,
        network: failure instanceof SessionError && (failure.code === 'network'
          || offlineAttempt && !scope && failure.code === 'approval_required'),
        queue: playback.getSnapshot().queue, retrying: false });
    } finally {
      if (operation.current === id) operation.current = undefined;
      if (restoringQueue.current === id) restoringQueue.current = undefined;
      const next = reconnectAfterRestore.current;
      if (next?.generation === restoreGeneration && generation.current === restoreGeneration) {
        reconnectAfterRestore.current = undefined;
        if (next.scope === listeningScopeKey(session.listeningIdentity)) await retryReconnectedQueue.current();
      }
    }
  }

  const currentScope = listeningScopeKey(identity);
  const queueIssueCurrent = !!queueIssue && queueIssue.generation === generation.current && queueIssue.queue === snapshot.queue
    && queueIssue.origin === session.serverOrigin && (currentScope && queueIssue.scope ? queueIssue.scope === currentScope : queueIssue.offline);
  retryReconnectedQueue.current = async () => {
    const scope = listeningScopeKey(session.listeningIdentity);
    if (!scope) return;
    if (restoringQueue.current !== undefined && operation.current === restoringQueue.current) {
      reconnectAfterRestore.current = { generation:generation.current, scope };
      return;
    }
    const issue = pendingQueue.current;
    if (issue?.offline && issue.origin === session.serverOrigin && (!issue.scope || issue.scope === scope))
      await restorePlayback(issue.generation, issue);
  };
  useEffect(() => {
    if (queueIssue && !queueIssueCurrent && pendingQueue.current === queueIssue) reportQueueIssue();
  }, [queueIssue, queueIssueCurrent]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const restoreGeneration = generation.current;
      try {
        if (await session.restore()) {
          if (restoreGeneration !== generation.current) return;
          setConnection({ phase: 'connected', serverLabel: session.serverName, serverUrl: session.serverOrigin });
          await Promise.all([load(), restorePlayback(restoreGeneration)]);
        } else if (restoreGeneration === generation.current) setConnection({ phase: 'disconnected' });
      } catch (failure) {
        if (restoreGeneration !== generation.current) return;
        if (showInterruptedRenewal(failure)) return;
        setConnection({ phase: 'error', serverUrl: session.serverOrigin, offlineMix: failure instanceof SessionError && failure.code === 'network',
          message: failure instanceof SessionError ? failure.message : 'Your saved connection could not be restored.' });
        if (failure instanceof SessionError && failure.code === 'network') {
          sessionRecoveryPending.current = true;
          await restorePlayback(restoreGeneration, undefined, true);
        }
      } finally { setInitialized(true); }
    })();
  }, [load]);

  useEffect(() => {
    const request = parseOfflineRequest(route.offlineId, route.offlineRequest);
    if (request && offlineRequests.accept(request, generation.current)) router.setParams({ offlineId: undefined, offlineRequest: undefined });
    const ready = offlineRequests.take(generation.current, initialized);
    if (ready) void playOffline(ready.downloadId).catch(failure => {
      setConnection(previous => ({ ...previous, message: failure instanceof OfflineSpokenError || failure instanceof DownloadError || failure instanceof PlaybackCommandError
        ? failure.message : 'This saved audio could not be opened. Return to Downloads and try again.' }));
    });
  }, [route.offlineId, route.offlineRequest, initialized, connection.phase, offlineRequests]);

  async function connect(url: string) {
    if (session.reapprovalOrigin === url) { openRenewalApproval(); return; }
    if (operation.current !== undefined) return;
    const retrySaved = connection.phase === 'error' && url === session.serverOrigin;
    const replaceAccount = session.isConnected || connection.phase === 'error';
    const id = ++operationSequence.current; operation.current = id;
    const requestGeneration = ++generation.current;
    const interrupted = pendingQueue.current;
    if (retrySaved && interrupted?.offline && interrupted.queue === playback.getSnapshot().queue)
      reportQueueIssue({ ...interrupted, generation: requestGeneration });
    pager.clear();
    setTrail([{ scope: { kind: 'tracks', query: '' }, title: 'Your music' }]);
    setConnection({ phase: 'connecting', serverUrl: url });
    try {
      // Retrying the remembered origin after a network failure is not account replacement.
      if (retrySaved && ((!sessionRecoveryPending.current && session.isConnected) || await session.restore())) {
        if (requestGeneration !== generation.current) return;
        sessionRecoveryPending.current = false;
        setConnection({ phase: 'connected', serverLabel: session.serverName, serverUrl: session.serverOrigin });
        await load();
        if (requestGeneration === generation.current && operation.current === id) {
          operation.current = undefined;
          await retryReconnectedQueue.current();
        }
        return;
      }
      // A cold offline restore may retain native scope before JS has a connected session.
      sessionRecoveryPending.current = false;
      if (replaceAccount) { await progress.clear(); await playback.stop(); await clearQueueJournal(); await clearRecentListens(); await clearPlaybackPreferences(); await downloads.clear(); await clearArtwork(); clearMusicMetadata(); await clearLibraryCache(); await session.logout(); }
      const server = await session.connect(url);
      if (requestGeneration !== generation.current) return;
      setConnection({ phase: 'approval', serverUrl: session.serverOrigin, serverLabel: server.name });
    } catch (failure) {
      if (requestGeneration !== generation.current) return;
      if (showInterruptedRenewal(failure)) return;
      if (failure instanceof SessionError && ['approval_required', 'access_denied', 'identity_changed'].includes(failure.code)) cancelQueueRecovery();
      setConnection({ phase: 'error', serverUrl: url,
        message: failure instanceof SessionError ? failure.message : 'Could not connect to this server.' });
    } finally { if (operation.current === id) operation.current = undefined; }
  }
  async function enroll(code: string, name: string) {
    const renewal = enteringRenewalCode.current;
    if (renewal && !session.reapprovalOrigin) return;
    if (!renewal && session.reapprovalOrigin) { openRenewalApproval(); return; }
    if (renewal && restoringQueue.current !== undefined && operation.current === restoringQueue.current) cancelQueueRecovery();
    if (operation.current !== undefined) return;
    const id = ++operationSequence.current; operation.current = id;
    const requestGeneration = renewal ? ++generation.current : generation.current;
    const owns = () => requestGeneration === generation.current && operation.current === id;
    let approved = false;
    try {
      if (renewal) {
        try { await prepareQueueReapproval(); }
        catch {
          if (owns()) setConnection(previous => ({ ...previous, message:'Your saved queue could not be prepared. Try again with the same code while it is valid.' }));
          return;
        }
        if (!owns()) return;
        await session.reapprove(code, name);
        if (!owns()) return;
        approved = true;
        enteringRenewalCode.current = false;
        sessionRecoveryPending.current = false;
        reportQueueIssue();
        pager.clear();
        setTrail([{ scope:{ kind:'tracks', query:'' }, title:'Your music' }]);
        await playback.stop();
        if (!owns()) return;
      } else await session.enroll(code, name);
      if (!owns()) return;
      setConnection({ phase: 'connected', serverUrl: session.serverOrigin, serverLabel: session.serverName });
      if (renewal) {
        operation.current = undefined;
        await Promise.all([load(), restorePlayback(requestGeneration)]);
      } else await load();
    } catch (failure) {
      if (requestGeneration !== generation.current) return;
      if (approved) {
        setConnection({ phase:'connected', serverUrl:session.serverOrigin, serverLabel:session.serverName,
          message:'Device approved. Refresh your library to continue.' });
        return;
      }
      setConnection(previous => ({ ...previous, phase: 'approval',
        message: renewal && failure instanceof SessionError && ['approval_required', 'access_denied'].includes(failure.code)
          ? 'That code was not accepted. Get a fresh device approval code from your server and try again.'
          : failure instanceof SessionError ? failure.message : 'Could not approve this device.' }));
    } finally { if (operation.current === id) operation.current = undefined; }
  }
  async function disconnect() {
    const requestGeneration = ++generation.current;
    sessionRecoveryPending.current = false;
    enteringRenewalCode.current = false;
    const id = ++operationSequence.current; operation.current = id;
    setConnection({ phase: 'connecting', message: 'Signing out…' });
    pager.clear();
    try {
      await progress.clear();
      await playback.stop();
      if (requestGeneration !== generation.current) return;
      await clearQueueJournal(); await clearRecentListens();
      await clearPlaybackPreferences();
      await downloads.clear();
      await clearArtwork(); clearMusicMetadata();
      await clearLibraryCache();
      if (requestGeneration !== generation.current) return;
      const revoked = await session.logout();
      if (requestGeneration !== generation.current) return;
      setConnection({ phase: 'disconnected', message: revoked ? undefined
        : 'Signed out on this device. If the server was unreachable, revoke this device in server administration.' });
    } catch (failure) {
      if (requestGeneration === generation.current) setConnection({ phase: session.isConnected ? 'connected' : 'error', serverUrl: session.serverOrigin, serverLabel: session.serverName,
        message: 'Sign-out did not finish. Try again to remove this device’s downloads and connection.' });
      throw failure;
    } finally { if (operation.current === id) operation.current = undefined; }
  }
  async function continueSong(first: MediaQueueItem, owns: () => boolean): Promise<MediaQueueItem[]> {
    const current = playback.getSnapshot();
    let next = musicContinuation(first, current, [...recentSongs, ...homeSongs]);
    if (!next.length) {
      // A deep link can open before the home shelves load. Read a small available-music page without changing the visible library.
      try {
        const page = parseCatalogPage(await session.requestCatalog('/tracks?take=13&available=true'), { kind: 'tracks', query: '' });
        next = musicContinuation(first, current, page.items.flatMap(item => item.kind === 'track' && item.available ? [trackItem(item)] : []));
      } catch (error) {
        if (!(error instanceof SessionError && error.code === 'network')) throw error;
        // A failed optional catalog lookup must not prevent playing the selected original.
      }
    }
    if (!owns() || !next.length) return [first];
    return [first, ...await session.queue(next)];
  }
  async function playTrack(id: string, selection: QueueItem[], options: { shuffle?: boolean; continueSingle?: boolean } = {}) {
    if (restoringQueue.current !== undefined && operation.current === restoringQueue.current) { ++generation.current; operation.current = undefined; restoringQueue.current = undefined; }
    if (operation.current !== undefined) return;
    const operationId = ++operationSequence.current; operation.current = operationId;
    const requestGeneration = generation.current;
    try {
      const index = selection.findIndex(track => track.id === id);
      if (index < 0) return;
      const window = musicQueueWindow(selection, index);
      const owns = () => requestGeneration === generation.current && operation.current === operationId;
      let sources = await session.queue(window.items);
      if (!owns()) return;
      if (selection.length === 1 && options.continueSingle) sources = await continueSong(sources[0]!, owns);
      if (!owns()) return;
      await progress.clear();
      if (!owns()) return;
      await playback.setQueue(sources, options.shuffle ? Math.floor(Math.random() * sources.length) : window.index);
      if (owns() && options.shuffle !== undefined) await playback.setShuffle(options.shuffle);
      if (owns()) await playback.play();
    } finally { if (operation.current === operationId) operation.current = undefined; }
  }
  const requestSpoken = useCallback(async (path: string) => {
    const requestGeneration = generation.current;
    try { return await session.requestCatalog(path); }
    catch (failure) {
      if (requestGeneration === generation.current && showInterruptedRenewal(failure)) throw failure;
      if (requestGeneration === generation.current && failure instanceof SessionError && ['approval_required', 'access_denied', 'identity_changed'].includes(failure.code)) {
        cancelQueueRecovery();
        await playback.stop();
        if (requestGeneration === generation.current) {
          pager.clear(); try { clearMusicMetadata(); await clearRecentListens(); } finally { await session.logout(failure.code !== 'identity_changed'); }
          if (requestGeneration === generation.current) setConnection({ phase: 'error', message: failure.message });
        }
      }
      throw failure;
    }
  }, [pager, scopeKey, shelfRevision]);
  const foldGeneration = generation.current;
  const onlineScopeActive = () => !!scopeKey && generation.current === foldGeneration && listeningScopeKey(session.listeningIdentity) === scopeKey;
  const gatefold = useMemo<GatefoldAdapter | undefined>(() => scopeKey ? ({
    load: (item, isOpen) => loadGatefold(item, requestSpoken, () => onlineScopeActive() && isOpen(), (artist, title) => verifiedReleaseFacts(scopeKey, artist, title)),
    play: async (_item, track, album) => {
      requireListeningScope(onlineScopeActive);
      if (operation.current !== undefined) throw new Error('Another playback action is finishing.');
      const tracks = album.tracks.filter(song => song.available);
      if (!tracks.some(song => song.id === track.id)) throw new Error('This song is unavailable.');
      await playTrack(track.id, tracks.map(song => ({ id: song.id, title: song.title, artist: song.artist || album.artist,
        albumTitle: album.title, artworkAlbumId: album.albumId, durationSeconds: song.durationSeconds, mediaKind: 'music' })), { shuffle: false });
    },
  }) : undefined, [scopeKey, foldGeneration, requestSpoken]);
  const timedMix = useMemo<TimedMixActions>(() => {
    const owns = () => !!mixScope && generation.current === foldGeneration && (!scopeKey || onlineScopeActive());
    return {
      async load(visible) {
        const active = () => visible() && owns();
        requireListeningScope(active);
        const localScope = downloads.available ? listeningScopeKey(await readQueueScope()) : '';
        const saved = localScope && localScope === mixScope ? downloadedMixTracks((await downloads.snapshot()).items) : [];
        requireListeningScope(active);
        if (!scopeKey) return saved;
        try {
          const cached = await cachedMixTracks(active);
          requireListeningScope(active);
          // With a warm mirror, check reachability before offering stream-only songs.
          if (cached) await requestSpoken(session.capabilities.includes('library-baseline') ? '/library/baseline?take=1' : '/tracks?take=1&available=true');
          const catalog = cached ?? await serverMixTracks(requestSpoken, active);
          requireListeningScope(active);
          return [...saved, ...catalog];
        } catch (error) {
          requireListeningScope(active);
          if (error instanceof SessionError && error.code === 'network' && saved.length) return saved;
          throw error;
        }
      },
      async play(tracks, visible) {
        requireListeningScope(() => visible() && owns());
        if (operation.current !== undefined) throw new Error('Another playback action is finishing.');
        const id = ++operationSequence.current;
        operation.current = id;
        const active = () => owns() && operation.current === id;
        try {
          const sources = await mixSources(tracks, items => session.queue(items), downloads.resolve, () => visible() && active());
          if (sources.some(item => item.downloadId) && listeningScopeKey(await readQueueScope()) !== mixScope)
            throw new Error('The download account changed.');
          requireListeningScope(() => visible() && active());
          await progress.clear();
          requireListeningScope(() => visible() && active());
          await playback.setQueue(sources, 0);
          // Once committed, finish configuring the queue even if the preview closes.
          requireListeningScope(active); await playback.setShuffle(false);
          requireListeningScope(active); await playback.setRepeat('off');
          requireListeningScope(active); await playback.play();
        } finally { if (operation.current === id) operation.current = undefined; }
      },
    };
  }, [scopeKey, mixScope, foldGeneration, requestSpoken]);
  async function playRequest(request: MusicRequest, startIndex = 0) {
    const all = request.playable?.tracks;
    if (request.status !== 'available' || !all?.length || !Number.isInteger(startIndex) || startIndex < 0 || startIndex >= all.length) throw new Error('This request is not ready to play.');
    await playExactTracks(all.slice(startIndex, startIndex + 100));
  }
  async function playExactTracks(exact: readonly { trackId: string; assetId: string }[], continueSingle = false) {
    if (operation.current !== undefined) throw new Error('Another playback action is finishing.');
    const operationId = ++operationSequence.current;
    operation.current = operationId;
    const requestGeneration = generation.current;
    const owns = () => generation.current === requestGeneration && operation.current === operationId;
    try {
      const items = await resolveRequestedMusic(exact, owns);
      if (!owns()) return;
      const queue = continueSingle && items.length === 1 ? await continueSong(items[0]!, owns) : items;
      if (!owns()) return;
      await progress.clear();
      if (!owns()) return;
      await playback.setQueue(queue, 0);
      if (owns()) await playback.play();
    } finally { if (operation.current === operationId) operation.current = undefined; }
  }
  async function playSpoken(selection: SpokenSelection, play = true) {
    if (restoringQueue.current !== undefined && operation.current === restoringQueue.current) { ++generation.current; operation.current = undefined; restoringQueue.current = undefined; }
    if (operation.current !== undefined) return;
    const operationId = ++operationSequence.current; operation.current = operationId;
    const requestGeneration = generation.current;
    if (selection.mediaKind === 'audiobook') setOpeningBook({ operationId, generation: requestGeneration, title: selection.collectionTitle || selection.entry.title });
    try {
      const prepared = await progress.prepare(selection);
      if (!prepared || requestGeneration !== generation.current) return;
      const owns = () => requestGeneration === generation.current && operation.current === operationId;
      const { items, notice } = await session.queueSpoken(prepared.selection, owns);
      if (!owns()) return;
      const { startSeconds } = prepared.selection;
      const queueReady = playback.setQueue(items, 0, startSeconds, selection.resume && selection.mediaKind === 'audiobook').then(() => {
        if (!owns()) throw Error('The listening session changed.');
      });
      const [saved, queued] = await Promise.allSettled([progress.persistStart(prepared, items.map(item => item.id), queueReady), queueReady]);
      if (queued.status === 'rejected') throw queued.reason;
      if (saved.status === 'rejected') {
        if (owns()) await playback.stop();
        throw saved.reason;
      }
      if (!owns()) return;
      await progress.activate(prepared, notice, owns, saved.value);
      if (play && owns()) await playback.play();
    } catch (failure) {
      if (requestGeneration === generation.current) throw failure;
    } finally {
      if (operation.current === operationId) operation.current = undefined;
      if (selection.mediaKind === 'audiobook') setOpeningBook(previous => previous?.operationId === operationId ? undefined : previous);
    }
  }
  async function playOffline(downloadId: string, requested?: SpokenSelection, play = true) {
    if (operation.current !== undefined) throw new OfflineSpokenError('Finish the current connection or playback action, then choose Play offline again.');
    const id = ++operationSequence.current; operation.current = id;
    const requestGeneration = generation.current;
    const owns = () => requestGeneration === generation.current && operation.current === id;
    try {
      const plan = await downloads.resolveSpoken(downloadId);
      if (!owns()) return;
      const prepared = await progress.prepareOffline(plan, (selection, shouldPlay) => playOffline(downloadId, selection, shouldPlay), requested);
      if (!prepared || !owns()) return;
      await playback.setQueue([plan.item], 0, prepared.selection.startSeconds);
      if (!owns()) return;
      await progress.activate(prepared, undefined, owns);
      if (play && owns()) await playback.play();
    } catch (failure) { if (owns()) throw failure;
    } finally { if (operation.current === id) operation.current = undefined; }
  }

  async function playRecent(item: RecentListen) {
    const revision = generation.current;
    async function playDownload() {
      if (!item.downloadId || revision !== generation.current) throw new Error('Download unavailable');
      if (item.mediaKind !== 'music') return playOffline(item.downloadId);
      if (operation.current !== undefined) return;
      const id = ++operationSequence.current;
      operation.current = id;
      const owns = () => revision === generation.current && operation.current === id;
      try {
        const audio = await downloads.resolve(item.downloadId);
        if (!owns()) return;
        await progress.clear();
        if (!owns()) return;
        await playback.setQueue([audio]);
        if (owns()) await playback.play();
      } finally { if (operation.current === id) operation.current = undefined; }
    }
    if (item.downloadId && (offline || !session.isConnected || !item.progressKind && item.mediaKind !== 'music')) return playDownload();
    // A slower detail lookup must not take playback back from a later selection.
    const requested = ++operationSequence.current;
    try {
      if (item.mediaKind === 'music') await playTrack(item.id, [item], { continueSingle: true });
      else {
        let selection: SpokenSelection;
        try { selection = await resumeRecentSpoken(item, requestSpoken); }
        catch (error) {
          if (revision !== generation.current || requested !== operationSequence.current) return;
          throw error;
        }
        if (revision === generation.current && requested === operationSequence.current) await playSpoken(selection);
      }
    } catch (error) {
      if (!item.downloadId || !(error instanceof SessionError && error.code === 'network')) throw error;
      await playDownload();
    }
  }

  const refreshAfterReview = useCallback(() => {
    pager.invalidate();
    setShelfRevision(value => value + 1);
    void load();
  }, [load, pager]);
  const deletionGeneration = generation.current;
  const checkDeletionSession = useCallback(() => {
    const current = session.listeningIdentity;
    if (deletionGeneration !== generation.current || !scopeKey || !current || scopeKey !== JSON.stringify([
      current.origin, current.serverId, current.libraryId, current.principalId, current.deviceSessionId,
    ])) throw new SessionError('superseded');
  }, [scopeKey, deletionGeneration]);
  const eligibility = useCallback(async (id: string) => {
    checkDeletionSession();
    const status = await session.musicDeletionEligibility(id);
    checkDeletionSession();
    return status;
  }, [checkDeletionSession]);
  const bookEligibility = useCallback(async (id: string) => {
    checkDeletionSession();
    // Recheck a cached capability list when the user opens this book's options after a server upgrade.
    // The authenticated per-book lookup independently checks the current device grant.
    if (!supportsProtectedDeletion()) {
      await session.refreshCapabilities();
      checkDeletionSession();
    }
    const status = await session.bookDeletionEligibility(id);
    checkDeletionSession();
    return status;
  }, [checkDeletionSession]);
  const deletionEnabled = !!scopeKey && supportsProtectedDeletion();
  async function removeMedia(kind: 'music' | 'audiobook', id: string) {
    checkDeletionSession();
    if (kind === 'music') await session.deleteMusicTrack(id);
    else await session.deleteAudiobook(id);
    checkDeletionSession();
    libraryCatalogChanged();
    pager.invalidate();
    if (kind === 'music') {
      setSongShelf(previous => previous?.scope === scopeKey ? { ...previous, items: previous.items.filter(song => song.id !== id) } : previous);
      setRecentShelf(previous => previous?.scope === scopeKey ? { ...previous, items: previous.items.filter(song => song.id !== id) } : previous);
    } else setDeletedBook(previous => ({ scope: scopeKey, id, revision: (previous?.revision ?? 0) + 1 }));
    setShelfRevision(n => n + 1);
    const removedParts = kind === 'audiobook' ? progress.forgetBook(id) : undefined;
    const updateQueue = playback.removeServerTrack(id, kind, removedParts).then(async cleared => {
      checkDeletionSession();
      if (cleared && !playback.getSnapshot().queue.length) await clearQueueJournal();
    });
    try {
      await Promise.all([updateQueue.finally(() => forgetRecentListen(scopeKey, id, kind)),
        kind === 'audiobook' && identity ? forgetCachedBook(identity, id) : undefined, load()]);
    } catch (failure) {
      if (failure instanceof SessionError && failure.code === 'superseded') throw failure;
      throw new SessionError('deletion_refresh_failed');
    }
  }
  const musicDeletion = deletionEnabled ? { eligibility, remove: (id: string) => removeMedia('music', id) } : undefined;
  const bookDeletion = scopeKey ? { eligibility: bookEligibility, remove: (id: string) => removeMedia('audiobook', id) } : undefined;
  const destination = trail[trail.length - 1]!;
  const backToMixedLibrary = !!scopeKey && destination.mixedLibraryScope === scopeKey &&
    destination.scope.kind === 'albumTracks' && catalog.scope.kind === 'albumTracks' && destination.scope.id === catalog.scope.id;
  return <ProofScreen gatefold={gatefold} canBuildTimedMix={!!mixScope} libraryScope={scopeKey} libraryRevision={shelfRevision} renderTool={(page, close, open, trackId, openPlayer) => {
    if (page === 'timedMix') return mixScope ? <TimedMix key={mixScope} actions={timedMix} onBack={close} onOpenPlayer={openPlayer} /> : null;
    if (page === 'downloads') return <DownloadsScreen embedded onBack={close} />;
    if (page === 'saved') return <SavedPane embedded target={trackId} onBack={close} onImports={() => open('imports')} />;
    return <DiscoveryPane key={page} view={page} embedded onBack={close} onImported={refreshAfterReview} />;
  }} onDiscoverPodcasts={() => router.push('/discover-podcasts')} connection={{ ...connection, deviceReference: identity?.deviceSessionId.slice(-8) }} catalog={{ tracks: catalogTracks.map(trackItem),
    recentListens, onPlayRecent: playRecent, recentLoading: !!scopeKey && hasHistory && recentShelf?.scope !== scopeKey,
    albumsLoading: !!scopeKey && albumShelf?.scope !== scopeKey,
    homeLoading: !!scopeKey && songShelf?.scope !== scopeKey && catalog.scope.kind === 'tracks' && !catalog.scope.query && !catalog.error,
    homeSongs, onPlayHomeSong: id => playTrack(id, homeSongs, { continueSingle: true }), albums: albumShelf?.scope === scopeKey ? albumShelf.albums : [], loading: catalog.loading, loadingMore: catalog.loadingMore,
    hasMore: !!catalog.nextCursor, error: catalog.error }} browser={{ snapshot: catalog, title: destination.title, backToMixedLibrary,
    intelligence: scopeKey && session.capabilities.includes(INTELLIGENCE_CAPABILITY) ? session.intelligence : undefined,
    artistTab: trail[trail.length - 1]?.artistTab ?? 'Tracks',
    onArtistTab: tab => setTrail(previous => {
      const last = previous[previous.length - 1];
      return last?.scope.kind === 'artistTracks' && last.scope.id === artistId
        ? [...previous.slice(0, -1), { ...last, artistTab: tab }] : previous;
    }),
    artistShelf: artistId && artistPage.scope.kind === 'albums' && artistPage.scope.artistId === artistId ? {
      ...artistPage, albums: artistPage.items.filter((item): item is Album => item.kind === 'album' && item.available),
      refresh: () => artistAlbums.refresh().catch(() => {}), more: () => void artistAlbums.loadMore().catch(() => {}),
    } : undefined,
    musicDeletion, onPlayArtist: (id, shuffle) => playTrack(id, playableTracks(), { shuffle }),
    localSearch: searchFeed ? {scope:mixScope, feed:searchFeed, online:!offline, play:async track => {
      if (!offline) return playTrack(track.id, [trackItem(track)], {continueSingle:true});
      const revision = generation.current;
      if (listeningScopeKey(await readQueueScope()) !== mixScope) throw new Error('The saved account changed.');
      const saved = (await downloads.snapshot()).items.find(row => row.state === 'complete' && row.trackId === track.id && (!row.mediaKind || row.mediaKind === 'music'));
      if (revision !== generation.current) return;
      if (!saved) throw new Error('Connect to stream this song or choose a completed download.');
      await playRecent({...trackItem(track),downloadId:saved.id,playedAt:Date.now(),positionSeconds:0});
    }} : undefined,
    canGoBack: trail.length > 1, onBrowse: browse, onBack: back, musicRequests: scopeKey ? {
      ...requestApi, scopeKey, enabled: session.capabilities.includes('music-requests'),
      albumReview: session.capabilities.includes(ALBUM_REVIEW_CAPABILITY) ? albumReviewApi : undefined,
      onPlayReady: playRequest, checkServer: () => load(undefined, false, true),
    } : undefined }}
    onPlayImported={(trackId, assetId) => playExactTracks([{ trackId, assetId }], true)}
    onViewImported={async trackId => {
      const revision = generation.current;
      const raw = await requestSpoken('/tracks/' + encodeURIComponent(trackId));
      const [track] = parseCatalogPage({ items: [raw], total: 1 }, { kind: 'tracks', query: '' }).items;
      if (revision !== generation.current || track?.kind !== 'track' || track.id !== trackId || !track.available)
        throw new Error('The imported song is unavailable.');
      await browse({ kind: 'tracks', query: track.title.slice(0, 160) }, track.title);
      if (revision !== generation.current || pager.getSnapshot().error) throw new Error('Your library could not be loaded.');
    }}
    onMusicCredit={scopeKey ? async (item, credit) => {
      const revision = generation.current;
      const id = item.artworkTrackId ?? item.id;
      const destination = musicCreditDestination(await requestSpoken('/tracks/' + encodeURIComponent(id)), id, credit);
      if (revision !== generation.current) throw new Error('Your server connection changed.');
      await browse(destination.scope, destination.title);
    } : undefined}
    spoken={{ bookDeletion, deletedBook: deletedBook?.scope === scopeKey ? deletedBook : undefined, recentListens: localListens, offline, playRecent, capabilities: session.capabilities, request: requestSpoken, play: playSpoken, resolveCoverTrack,
      readOfflineBook: async item => item.progressKind === 'books' ? cachedBook(await readQueueScope(), item.id) : undefined,
      playOfflineChapter: async (item, selection) => {
        if (!item.downloadId || selection.entry.id !== item.partId) throw new OfflineSpokenError('Open Downloads to choose a saved part.');
        await playOffline(item.downloadId, selection);
      },
      bookRequests: scopeKey && session.capabilities.includes('music-requests') ? { scope: scopeKey, api: session.audiobookRequests } : undefined,
      readProgress: session.capabilities.includes('listening-progress') || (offline && localListens.length > 0) ? readProgress : undefined,
      openDownloads: () => router.push('/downloads'), download: downloads.available && session.capabilities.includes('managed-downloads') ? async (entry, mediaKind, collectionTitle, spoken) => {
        if (entry.kind === 'episode') await downloads.enqueueEpisode({ id: entry.id, title: entry.title, showTitle: collectionTitle, durationSeconds: entry.durationSeconds });
        else if (entry.kind === 'part') await downloads.enqueueAsset({ id: entry.id, title: entry.title, author: entry.author, durationSeconds: entry.durationSeconds, mediaKind, collectionTitle, spoken });
      } : undefined }}
    openingBook={openingBook?.generation === generation.current && connection.phase === 'connected' ? openingBook.title : undefined}
    queueRestore={queueIssueCurrent ? { retrying:queueIssue.retrying, network:queueIssue.network,
      onRetry:() => restorePlayback(queueIssue.generation, queueIssue) } : undefined}
    listening={progress.presentation} playback={{ snapshot, commands: { ...playback, pause: progress.pause, seek: progress.seek } }}
    downloads={{ available: downloads.available && session.capabilities.includes('managed-downloads'),
      open: () => router.push('/downloads'), enqueue: async id => { await downloads.enqueueTrack(id); } }}
    onRediscovery={scopeKey && session.capabilities.includes('spotify-history-profile') ? () => router.push({ pathname: '/discovery', params: {view:'rediscovery'} }) : undefined}
    onDiscovery={scopeKey && session.capabilities.includes('spotify-discovery') ? () => router.push('/discovery') : undefined}
    savedMusic={session.capabilities.some(value => value === 'favorite-tracks' || value === 'music-collections') ? { open: () => router.push('/saved'), save: id => router.push({ pathname: '/saved', params: { trackId: id } }) } : undefined}
    themePreference={theme} onThemePreferenceChange={setTheme}
    onConnect={connect} onEnroll={enroll} onDisconnect={disconnect} onCancelReapproval={cancelRenewalApproval}
    onRefresh={() => session.reapprovalOrigin ? openRenewalApproval() : load(undefined, false, true)} onLoadMore={() => load(undefined, true)}
    onPlayTrack={id => playTrack(id, playableTracks(), { continueSingle: catalog.scope.kind === 'tracks' })} />;
}
