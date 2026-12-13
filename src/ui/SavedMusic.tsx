import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MediaRowsSkeleton } from './LoadingSkeleton';
import { BackHandler, StyleSheet, TextInput, View } from 'react-native';
import { FlatList } from './DockScroll';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { SheetConfirmation } from './SheetConfirmation';
import { SafeAreaView } from 'react-native-safe-area-context';
import { movePlaylistEntry, PlaylistDetails, resolveMusicEntries, type MusicCollectionsApi, type Playlist, type PlaylistEdit, type PlaylistSummary, type ResolvedMusicEntry } from '../session/collections';
import { ActionButton, Artwork, IconButton, Label, Notice, Title } from './components';
import { Icon } from './Icons';
import { MotionPressable, MotionScene } from './Motion';
import { useCadenceTheme } from './theme';
import { musicQueueWindow } from '../playback/music-continuation';

type Tab = 'favorites' | 'playlists' | 'recent';
type Row = { kind: 'playlist'; list: PlaylistSummary } | { kind: 'track'; music: ResolvedMusicEntry };

export function SavedMusic({ api, addTrackId, onBack, onImports, embedded }: { api: MusicCollectionsApi; embedded?: boolean; addTrackId?: string; onBack: () => void; onImports?: () => void }) {
  const { colors, material } = useCadenceTheme();
  const favorites = api.capabilities.includes('favorite-tracks'), collections = api.capabilities.includes('music-collections');
  const [tab, setTab] = useState<Tab>(addTrackId && collections ? 'playlists' : favorites ? 'favorites' : 'playlists');
  const [playlistId, setPlaylistId] = useState<string>();
  const [playlist, setPlaylist] = useState<Playlist>();
  const [deleteTarget, setDeleteTarget] = useState<Playlist>();
  const [rows, setRows] = useState<Row[]>([]);
  const collectionKey = JSON.stringify([tab, playlistId]);
  const rowOwner = useRef<string | undefined>(undefined);
  const rowsKey = rowOwner.current;
  const visibleRows = rowsKey === collectionKey ? rows : [];
  const [next, setNext] = useState<string | number>();
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [target, setTarget] = useState(addTrackId);
  const [nameMode, setNameMode] = useState<'create' | 'rename'>();
  const [name, setName] = useState('');
  const revision = useRef(0), pending = useRef<string | undefined>(undefined), mutating = useRef(false);
  const openPlaylist = useRef<{list: Playlist; details: PlaylistDetails} | undefined>(undefined);
  const showPlaylist = useCallback(async (list: Playlist, details: PlaylistDetails, start: number, end: number, current: number) => {
    const owns = () => revision.current === current;
    const publish = (count: number) => {
      openPlaylist.current = {list, details}; setPlaylist(list);
      rowOwner.current = collectionKey;
      setRows(details.rows(list.entries.slice(0, count)).map(music => ({kind: 'track', music})));
      setNext(count < list.entries.length ? count : undefined);
    };
    const incremental = rowOwner.current !== collectionKey || start > 0;
    const limit = Math.min(end, list.entries.length);
    for (let from = start; from < limit && owns(); from += 12) {
      const until = Math.min(from + 12, limit);
      await details.fill(list.entries.slice(from, until), owns);
      if (owns() && (incremental || until === limit)) publish(until);
    }
    if (owns() && start === limit) publish(limit);
  }, [collectionKey]);
  const load = useCallback(async (cursor?: string | number) => {
    if ((tab === 'favorites' && !favorites) || (tab !== 'favorites' && !collections)) return;
    const key = `${tab}:${playlistId || ''}`;
    if (pending.current === key) return;
    pending.current = key;
    const current = ++revision.current;
    setError(undefined); cursor === undefined ? setLoading(true) : setMore(true);

    try {
      let pageRows: Row[], nextPage: string | number | undefined;
      if (playlistId) {
        let view = openPlaylist.current;
        if (cursor === undefined || !view || view.list.id !== playlistId) {
          const list = await api.playlist(playlistId);
          if (revision.current !== current) return;
          view = {list, details: new PlaylistDetails(api)};
        }
        const start = typeof cursor === 'number' ? cursor : 0;
        await showPlaylist(view.list, view.details, start, start + 48, current);
        return;
      } else if (tab === 'playlists') {
        const page = await api.playlists(typeof cursor === 'string' ? cursor : undefined);
        pageRows = page.items.map(list => ({ kind: 'playlist', list })); nextPage = page.nextCursor;
      } else if (tab === 'favorites') {
        const page = await api.favorites(typeof cursor === 'string' ? cursor : undefined);
        pageRows = (await resolveMusicEntries(page.items.map(trackId => ({ key: trackId, trackId })), api.track, api, () => revision.current === current)).map(music => ({ kind: 'track', music })); nextPage = page.nextCursor;
      } else {
        const page = await api.history(typeof cursor === 'number' ? cursor : undefined);
        pageRows = (await resolveMusicEntries(page.items.map((item, index) => ({ ...item, key: `${cursor || 0}:${index}:${item.trackId}:${item.playedUtc}` })), api.track, api, () => revision.current === current)).map(music => ({ kind: 'track', music })); nextPage = page.nextCursor;
      }
      if (revision.current !== current) return;
      if (cursor !== undefined && nextPage === cursor) throw new Error('Repeated cursor');
      rowOwner.current = collectionKey;
      setRows(previous => cursor === undefined ? pageRows : [...previous, ...pageRows]); setNext(nextPage);
    } catch { if (revision.current === current) setError('Saved music could not be loaded. Check your connection and try again.'); }
    finally { if (revision.current === current) { pending.current = undefined; setLoading(false); setMore(false); } }
  }, [api, tab, playlistId, favorites, collections, showPlaylist, collectionKey]);
  useEffect(() => { void load(); return () => { ++revision.current; pending.current = undefined; }; }, [load]);

  async function act(operation: () => Promise<void>) {
    if (mutating.current) return;
    ++revision.current; pending.current = undefined; setLoading(false); setMore(false);
    mutating.current = true; setBusy(true); setError(undefined); setNotice(undefined);
    try { await operation(); }
    catch { setError('This change did not save. Refresh and try again; the playlist may have changed on another device.'); }
    finally { mutating.current = false; setBusy(false); }
  }
  async function edit(list: Playlist, change: Omit<PlaylistEdit, 'baseRevision'>) {
    const current = revision.current, view = openPlaylist.current;
    const updated = await api.editPlaylist(list.id, { ...change, baseRevision: list.revision });
    if (current !== revision.current || !view || view.list.id !== list.id) return;
    if (updated) {
      openPlaylist.current = {...view, list: updated};
      setPlaylist(updated);
      const count = Math.min(updated.entries.length, rows.length || 48);
      await view.details.fill(updated.entries.slice(0, count), () => revision.current === current);
      if (current !== revision.current) return;
      setRows(view.details.rows(updated.entries.slice(0, count)).map(music => ({kind: 'track', music})));
      setNext(count < updated.entries.length ? count : undefined);
    } else { setPlaylistId(undefined); setPlaylist(undefined); }
  }
  function chooseList(id: string) {
    if (!target) { setPlaylistId(id); setPlaylist(undefined); return; }
    void act(async () => {
      const list = await api.playlist(id);
      await api.editPlaylist(id, { action: 'add', baseRevision: list.revision, entryId: api.createId(), trackId: target, after: list.entries.at(-1)?.id });
      setTarget(undefined); setNotice(`Added to ${list.name}.`); setPlaylistId(id);
    });
  }
  const openName = (mode: 'create' | 'rename') => { setNameMode(mode); setName(mode === 'rename' ? playlist?.name || '' : ''); };
  const submitName = () => {
    const value = name.trim(); if (!value || value.length > 128 || /[\u0000-\u001f]/.test(value)) return;
    void act(async () => {
      if (nameMode === 'rename' && playlist) await edit(playlist, { action: 'rename', name: value });
      else {
        const id = api.createId();
        const created = await api.editPlaylist(id, { action: 'create', baseRevision: 0, name: value });
        if (target && created) {
          await api.editPlaylist(id, { action: 'add', baseRevision: created.revision, entryId: api.createId(), trackId: target });
          setTarget(undefined); setNotice(`Added to ${value}.`);
        }
        setPlaylistId(id);
      }
      setNameMode(undefined);
    });
  };
  const back = useCallback(() => {
    if (busy) return;
    if (nameMode) setNameMode(undefined);
    else if (playlistId) { setPlaylistId(undefined); setPlaylist(undefined); }
    else onBack();
  }, [busy, nameMode, playlistId, onBack]);
  useEffect(() => {
    if (!embedded && !playlistId && !nameMode) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => listener.remove();
  }, [embedded, playlistId, nameMode, back]);
  const heading = playlistId ? playlist?.name || 'Playlist' : 'Saved music';
  const tabs = [...(favorites ? [{ key: 'favorites' as const, label: 'Favorites' }] : []), ...(collections ? [{ key: 'playlists' as const, label: 'Playlists' }, { key: 'recent' as const, label: 'Recent' }] : [])];
  return <SafeAreaView edges={embedded ? [] : undefined} style={[styles.root, material.backdrop]}>
    <View style={styles.heading}><IconButton name="back" label={playlistId ? 'Back to playlists' : 'Back to library'} disabled={busy} onPress={back} /><Title style={styles.headingTitle}>{heading}</Title><IconButton name="refresh" label="Refresh saved music" onPress={() => void load()} disabled={loading || more || busy} /></View>
    {!favorites && !collections ? <View style={styles.content}><Notice message="Saved music is not available from this server yet." /></View> : <>
      {!playlistId ? <View style={styles.tabs}>{tabs.map(item => <MotionPressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: item.key === tab }} disabled={busy} onPress={() => { setTab(item.key); setNotice(undefined); }} style={[styles.tab, { borderBottomColor: item.key === tab ? colors.accent : colors.border }]}><Label tone={item.key === tab ? 'accent' : 'secondary'}>{item.label}</Label></MotionPressable>)}</View> : null}
      {target ? <View style={styles.content}><Notice message="Choose a playlist for this song, or save it to Favorites." />{favorites ? <ActionButton secondary label="Save to Favorites" disabled={busy} onPress={() => { void act(async () => { await api.setFavorite(target, true); setTarget(undefined); setNotice('Saved to Favorites.'); if (tab === 'favorites') await load(); }); }} /> : null}</View> : null}
      {tab === 'playlists' && !playlistId ? <ActionButton secondary label="Create playlist" disabled={busy} onPress={() => openName('create')} style={styles.create} /> : null}
      {onImports && tab === 'playlists' && !playlistId && !target ? <ActionButton secondary icon="queue" label="Playlists from Spotify" onPress={onImports} style={styles.create} /> : null}
      {playlist ? <View style={styles.actions}><ActionButton label="Rename" secondary disabled={busy} onPress={() => openName('rename')} /><ActionButton label="Delete playlist" secondary disabled={busy} onPress={() => setDeleteTarget(playlist)} /></View> : null}
      {error || notice ? <View style={styles.content}><Notice error={!!error} message={error || notice || ''} action={error ? () => void load() : undefined} actionLabel="Refresh" /></View> : null}
      <MotionScene style={styles.root} destination={playlistId || tab}><FlatList<Row> key={`${tab}:${playlistId || ''}`} data={visibleRows} refreshing={loading && rowsKey === collectionKey} onRefresh={busy ? undefined : () => void load()} keyExtractor={row => row.kind === 'playlist' ? row.list.id : row.music.key} contentContainerStyle={styles.list} initialNumToRender={10} windowSize={7}
        onEndReachedThreshold={.5} onEndReached={() => { if (rowsKey === collectionKey && next !== undefined && !loading && !error && !busy) void load(next); }}
        ListEmptyComponent={error ? undefined : loading || rowsKey !== collectionKey ? <MediaRowsSkeleton label="Loading saved music" /> : <View style={styles.empty}><Icon name="library" size={42} color={colors.accent} /><Title style={styles.emptyTitle}>{playlistId ? 'Make this playlist yours.' : tab === 'favorites' ? 'Keep your favorites close.' : tab === 'recent' ? 'Your listening starts here.' : 'A place for every mood.'}</Title><Label tone="secondary" style={styles.centered}>{playlistId ? 'Open a song’s Save action to add it to this playlist.' : tab === 'recent' ? 'Songs appear after playback starts.' : tab === 'favorites' ? 'Open a song’s Save action to add it here.' : 'Create a playlist, then add songs from your library.'}</Label></View>}
        ListFooterComponent={next !== undefined ? <ActionButton label="Load more" secondary busy={more} onPress={() => void load(next)} style={styles.create} /> : undefined}
        renderItem={({ item, index }) => item.kind === 'playlist' ? <MotionPressable accessibilityRole="button" accessibilityLabel={`${target ? 'Add song to' : 'Open'} ${item.list.name}`} onPress={() => chooseList(item.list.id)} disabled={busy} style={[styles.row, { borderBottomColor: colors.border }]}><Icon name="queue" color={colors.secondary} /><Label style={styles.copy}>{item.list.name}</Label><Icon name="chevron" color={colors.secondary} /></MotionPressable> : <View style={[styles.track, { borderBottomColor: colors.border }]}>
          <MotionPressable accessibilityRole="button" accessibilityLabel={`Play ${item.music.track?.title || 'unavailable track'}`} accessibilityState={{ disabled: !item.music.track?.available }} disabled={!item.music.track?.available || busy} onPress={() => {
            void act(async () => {
              const current = revision.current, view = openPlaylist.current;
              const queue = playlist && view?.list.id === playlist.id
                ? await view.details.queue(playlist, index, () => current === revision.current)
                : musicQueueWindow(rows.map(row => row.kind === 'track' && row.music.track?.available ? row.music.track : undefined), index);
              if (current === revision.current) await api.play(queue);
            });
          }} style={styles.row}>
            <Artwork release={item.music.track?.artist && item.music.track.album ? { artist: item.music.track.artist, title: item.music.track.album } : undefined} entityId={item.music.track?.id} title={item.music.track?.title || 'Unavailable track'} size={48} /><View style={styles.copy}><Label style={styles.bold}>{item.music.track?.title || 'Track details unavailable'}</Label><Label tone="secondary">{item.music.track?.artist || (item.music.track ? 'Unknown artist' : 'Refresh to try again')}</Label>{item.music.playedUtc ? <Label tone="secondary" style={styles.small}>{new Date(item.music.playedUtc).toLocaleString()}</Label> : null}</View><Icon name="play" color={colors.secondary} size={20} />
          </MotionPressable>
          {playlist ? <View style={styles.rowActions}><ActionButton label="Move up" secondary disabled={busy || index === 0} onPress={() => { const change = movePlaylistEntry(playlist, item.music.key, -1); if (change) void act(() => edit(playlist, change)); }} /><ActionButton label="Move down" secondary disabled={busy || index === playlist.entries.length - 1} onPress={() => { const change = movePlaylistEntry(playlist, item.music.key, 1); if (change) void act(() => edit(playlist, change)); }} /><ActionButton label="Remove" secondary disabled={busy} onPress={() => { void act(() => edit(playlist, { action: 'remove', entryId: item.music.key })); }} /></View> : tab === 'favorites' ? <ActionButton label="Remove from Favorites" secondary disabled={busy} onPress={() => { void act(async () => { await api.setFavorite(item.music.trackId, false); setRows(previous => previous.filter(row => row.kind !== 'track' || row.music.key !== item.music.key)); }); }} style={styles.remove} /> : null}
        </View>} /></MotionScene>
    </>}
    <GlassSheet visible={!!nameMode} accessibilityLabel="Dismiss playlist editor" dismissDisabled={busy} onRequestClose={() => setNameMode(undefined)}>
      <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialog}>
        <Title style={styles.emptyTitle}>{nameMode === 'create' ? 'Create playlist' : 'Rename playlist'}</Title>
        <TextInput value={name} onChangeText={setName} maxLength={128} accessibilityLabel="Playlist name" placeholder="Playlist name"
          placeholderTextColor={colors.secondary} selectionColor={colors.accent} style={[styles.input, { color: colors.text, borderColor: colors.border }]} returnKeyType="done" onSubmitEditing={submitName} />
        <ActionButton label="Save playlist" busy={busy} disabled={!name.trim()} onPress={submitName} />
        <ActionButton label="Cancel" secondary disabled={busy} onPress={() => setNameMode(undefined)} />
        {error ? <Notice error message={error} /> : null}
      </SheetScrollView>
    </GlassSheet>
    <SheetConfirmation visible={!!deleteTarget && deleteTarget.id === playlistId} title="Delete this playlist?"
      message="The songs stay in your library." confirmLabel="Delete playlist" destructive onCancel={() => setDeleteTarget(undefined)}
      onConfirm={() => { setDeleteTarget(undefined); if (deleteTarget?.id === playlistId && deleteTarget) void act(() => edit(deleteTarget, { action: 'delete' })); }} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  root: { flex: 1 }, heading: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 8 }, headingTitle: { flex: 1, fontSize: 26, lineHeight: 32 }, tabs: { flexDirection: 'row', marginHorizontal: 20, marginBottom: 12 }, tab: { flex: 1, minHeight: 48, borderBottomWidth: 2, alignItems: 'center', justifyContent: 'center' }, content: { marginHorizontal: 20, marginBottom: 12, gap: 10 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginHorizontal: 20, marginBottom: 12 }, create: { marginHorizontal: 20, marginBottom: 16 }, list: { paddingHorizontal: 20, paddingBottom: 24 }, row: { minHeight: 80, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth }, track: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 12 }, copy: { flex: 1, minWidth: 0 }, bold: { fontWeight: '600' }, small: { fontSize: 12, lineHeight: 18 }, rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 8 }, remove: { alignSelf: 'flex-start' }, empty: { alignItems: 'center', gap: 18, paddingVertical: 40 }, emptyTitle: { fontSize: 24, lineHeight: 31 }, centered: { textAlign: 'center' }, dialog: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20, gap: 16 }, input: { minHeight: 52, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16 },
});
