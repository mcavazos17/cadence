import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { FlatList } from './DockScroll';
import { uuid } from 'expo';
import { session } from '../session/native';
import { exactMatch, type CatalogMatch, type VideoMatch } from '../discovery/music-sources';
import { releaseQuery, type MusicRequestActions, type MusicCandidate } from '../music-requests/types';
import { selectedAlbum } from '../music-requests/youtube-batch';
import { YouTubeAlbumControls, useAlbumImport } from './YouTubeAlbumControls';
import { CandidatePreview } from './CandidatePreview';
import { ActionButton, Label, Notice, Title } from './components';
import { useCadenceTheme } from './theme';

export function PlaylistTracks({playlist,actions,close}: {playlist:VideoMatch;actions:MusicRequestActions;close():void}) {
  const [rows,setRows]=useState<VideoMatch[]>([]), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const [skipped,setSkipped] = useState(0);
  const [selected,setSelected] = useState(new Set<string>()), [review,setReview] = useState(false);
  const offset = useRef<number | undefined>(0), active = useRef(false), generation = useRef(0);
  const seen = useRef(new Set<string>());
  const {colors} = useCadenceTheme();
  const batch = useAlbumImport(actions.scopeKey);
  const pending = useRef<AbortController|undefined>(undefined);
  async function load() {
    if (active.current || offset.current == null) return;
    const revision = generation.current;
    active.current = true; setBusy(true); setError('');
    try {
      pending.current = new AbortController();
      const page = await session.searchYouTubeMusic('tracks',playlist.id,offset.current,pending.current.signal);
      if (revision !== generation.current) return;
      offset.current = page.nextOffset;
      const additions = page.items.filter(row => {
        if (seen.current.has(row.id)) return false;
        seen.current.add(row.id); return true;
      });
      const omitted = (page.skipped ?? 0) + page.items.length - additions.length;
      if (omitted) setSkipped(previous => previous + omitted);
      setRows(previous => [...previous,...additions]);
    } catch (e) {
      if (revision === generation.current) setError(e && typeof e === 'object' && 'code' in e && ['access_denied','request_grant_required'].includes(String(e.code))
        ? 'Your account needs permission to search YouTube on this server.' : 'YouTube could not load these tracks.');
    }
    finally { if (revision === generation.current) { active.current = false; setBusy(false); } }
  }
  useEffect(() => {
    void load(); return () => { ++generation.current; pending.current?.abort(); active.current = false; };
  },[]);
  const videos = rows;
  function toggle(id:string) { setSelected(previous => { const next = new Set(previous); if (!next.delete(id)) next.add(id); return next; }); }
  return <FlatList style={styles.flex} contentContainerStyle={styles.body} data={review ? videos.filter(v => selected.has(v.id)) : rows} keyExtractor={item => item.id}
    keyboardShouldPersistTaps="handled" ListHeaderComponent={<View style={styles.head}>
      <ActionButton secondary label="Back to results" onPress={close}/><Title>{playlist.title}</Title>
      <YouTubeAlbumControls batch={batch} actions={actions} playlist={review ? playlist : undefined}
        count={selected.size} onBack={() => setReview(false)} onConfirm={async (album,artist) => {
          const job = selectedAlbum(actions.scopeKey,album,artist,videos,selected,() => uuid.v4());
          setReview(false); await batch.start(job);
        }} />
      {playlist && skipped > 0 && <Label tone="secondary">{skipped} unavailable or repeated {skipped === 1 ? 'entry was' : 'entries were'} omitted from this playlist.</Label>}
      {playlist && !review && !batch.job && !!videos.length && <View style={styles.actions}>
        <ActionButton secondary label="Select loaded tracks" onPress={() => setSelected(new Set(videos.map(v => v.id)))} />
        <ActionButton label={'Review selected (' + selected.size + ')'} disabled={!selected.size || !batch.ready} onPress={() => setReview(true)} /></View>}
    </View>} renderItem={({item,index}) => <View style={[styles.row,{borderColor:colors.border}]}>
      <View style={styles.identity}><Label style={styles.title}>{review ? (index + 1) + '. ' : ''}{item.title}</Label>
        <Label tone="secondary">{['YouTube', item.channel, item.durationSeconds ? Math.floor(item.durationSeconds / 60) + ':' + String(item.durationSeconds % 60).padStart(2,'0') : undefined].filter(Boolean).join(' · ')}</Label></View>
      <View style={styles.actions}><ActionButton secondary icon="play" label="Preview video" disabled={!actions.onYouTubeVideo} onPress={() => actions.onYouTubeVideo?.(item.id)} />
          {playlist && !review && !batch.job && <ActionButton secondary label={selected.has(item.id) ? 'Deselect' : 'Select'} accessibilityLabel={(selected.has(item.id) ? 'Deselect ' : 'Select ') + item.title}
            onPress={() => toggle(item.id)} />}</View>
    </View>} ListEmptyComponent={!busy && !error ? <Label tone="secondary">No matches in this source.</Label> : undefined}
    ListFooterComponent={<View style={styles.footer}>{busy ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading results" /> :
      error ? <Notice error message={error} action={() => void load()} actionLabel="Retry" /> :
      offset.current != null ? <ActionButton secondary label="Load more results" onPress={() => void load()} /> : null}</View>} />;
}
export function CatalogSelection({row,actions,onBack,onRequests}: {row:CatalogMatch;actions:MusicRequestActions;onBack():void;onRequests():void}) {
  const [candidate,setCandidate] = useState<MusicCandidate>(), [note,setNote] = useState(''), [busy,setBusy] = useState(true), [done,setDone] = useState(false);
  const op = useRef(uuid.v4()), lock = useRef(false), live = useRef(false), [retry,setRetry] = useState(0);
  useEffect(() => {
    let active = true; live.current = true; setBusy(true); setNote(''); setCandidate(undefined);
    void (async () => {
      const options = await actions.options();
      if (!options.allowed) throw new Error('Your account needs permission to request music.');
      const provider = options.providers.find(p => p.id === 'quarry' && p.kinds.includes(row.kind))?.id ??
        (row.kind === 'album' ? options.providers.find(p => p.id === 'lidarr' && p.kinds.includes('album'))?.id : undefined);
      if (provider !== 'lidarr' && provider !== 'quarry') throw new Error('No configured provider can request this MusicBrainz entry.');
      if (!active) return;
      const page = await actions.search(provider,row.kind,releaseQuery(provider,row.id));
      const match = exactMatch(row,page.items);
      if (!match) throw new Error('Your request provider has no exact match for this MusicBrainz entry.');
      if (active) setCandidate(match);
    })().catch(e => { if (active) setNote(e instanceof Error ? e.message : 'The provider could not check this entry.'); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; live.current = false; };
  },[actions.scopeKey,row.id,retry]);
  async function request() {
    if (!candidate || lock.current) return; lock.current = true; setBusy(true); setNote('');
    try { await actions.create(op.current,candidate.candidateId); if (live.current) setDone(true); }
    catch { if (live.current) setNote('The request was not confirmed. Retry to check the same submission.'); }
    finally { lock.current = false; if (live.current) setBusy(false); }
  }
  return <View style={styles.head}><ActionButton secondary label="Back to results" onPress={onBack} /><Title>{row.title}</Title>
    <Label tone="secondary">{[row.artist,row.year].filter(Boolean).join(' · ')}</Label><CandidatePreview candidate={{kind:row.kind,title:row.title,artist:row.artist,year:row.year ? Number(row.year) : undefined}} />
    {note ? <Notice message={note} action={candidate ? undefined : () => setRetry(i => i + 1)} actionLabel="Check again" /> : null}
    {done ? <ActionButton label="View requests" onPress={onRequests} /> : <ActionButton label={'Request ' + (row.kind === 'track' ? 'song' : 'album')} busy={busy} disabled={!candidate}
      onPress={() => void request()} />}</View>;
}
const styles = StyleSheet.create({flex:{flex:1,minHeight:0},tabs:{flexDirection:'row',flexWrap:'wrap',gap:6,paddingVertical:5},
  tab:{borderWidth:1,borderRadius:18,paddingHorizontal:12,minHeight:40,justifyContent:'center'},body:{paddingBottom:32},head:{gap:10},
  row:{gap:6,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth},identity:{gap:2},title:{fontWeight:'700'},actions:{flexDirection:'row',flexWrap:'wrap',gap:8},footer:{paddingVertical:12}});
