import React, { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';
import { albumImports } from '../music-requests/youtube-batch-native';
import type { AlbumImport } from '../music-requests/youtube-batch';
import type { MusicRequestActions } from '../music-requests/types';
import type { VideoMatch } from '../discovery/music-sources';
import { ActionButton, Label, Notice, Title } from './components';
import { useCadenceTheme } from './theme';

export function useAlbumImport(scope: string) {
  const [job,setJob] = useState<AlbumImport>(), [ready,setReady] = useState(false), [error,setError] = useState('');
  const [busy,setBusy] = useState(false), mounted = useRef('');
  useEffect(() => {
    if (!scope) return;
    mounted.current = scope;
    let version = 0;
    async function read() {
      const ticket = ++version;
      try {
        const saved = await albumImports.read(scope);
        if (mounted.current === scope && version === ticket) { setJob(saved); setReady(true); setBusy(albumImports.busy(scope)); }
      } catch { if (mounted.current === scope) setError('Cadence could not read the saved import.'); }
    }
    const stop = albumImports.observe(() => void read()); void read();
    return () => { mounted.current = ''; ++version; stop(); albumImports.pause(scope); };
  },[scope]);
  async function execute(fn:() => Promise<void>) {
    setError('');
    try { await fn(); } catch { if (mounted.current === scope) setError('The import was interrupted. Retry to continue with the saved tracks.'); }
  }
  return {job,busy,ready,error,start:(newJob?:AlbumImport) => execute(() => albumImports.run(scope,newJob)),
    pause:() => albumImports.pause(scope),clear:() => job && execute(() => albumImports.clear(scope,job.id))};
}
type Props = {batch: ReturnType<typeof useAlbumImport>; actions: MusicRequestActions; playlist?: VideoMatch; count: number; onBack():void;
  onConfirm(album:string,artist:string):Promise<void>};
export function YouTubeAlbumControls({batch,actions,playlist,count,onBack,onConfirm}: Props) {
  const {colors} = useCadenceTheme();
  const [album,setAlbum] = useState(''), [artist,setArtist] = useState(''), [reviewError,setReviewError] = useState('');
  const lock = useRef(false);
  useEffect(() => { setAlbum(playlist?.title.slice(0,200) ?? ''); setArtist(''); setReviewError(''); },[playlist?.id]);
  const job = batch.job;
  if (job) {
    const completed = job.tracks.filter(t => t.receipt);
    const done = completed.length === job.tracks.length;
    const last = completed.at(-1)?.receipt;
    function cancel() { Alert.alert('Cancel remaining tracks?', 'Tracks already imported will stay in your library.', [
      {text:'Keep import',style:'cancel'},{text:'Cancel remaining',onPress:() => { void batch.clear(); }}]); }
    return <View style={[styles.box,{borderColor:colors.border}]}><Title>{job.album}</Title>
      <Label accessibilityLiveRegion="polite">{completed.length} of {job.tracks.length} imported</Label>
      {batch.error ? <Notice error message={batch.error} /> : null}
      {batch.busy ? <ActionButton secondary label="Pause after current track" onPress={batch.pause} /> :
        done ? <ActionButton secondary label="Done" onPress={() => { void batch.clear(); }} /> : <>
          <ActionButton label="Resume import" onPress={() => { void batch.start(); }} />
          <ActionButton secondary label="Cancel remaining tracks" onPress={cancel} /></>}
      {last && actions.onPlayImported && <ActionButton secondary icon="play" label="Play last imported song" onPress={() => {
        void actions.onPlayImported!(last.trackId,last.assetId).catch(() => setReviewError('Open the song in your library to play it.'));
      }} />}{reviewError ? <Notice error message={reviewError} /> : null}</View>;
  }
  if (!playlist) return batch.error ? <Notice error message={batch.error} /> : null;
  const field = {color:colors.text,borderColor:colors.border};
  return <View style={[styles.box,{borderColor:colors.border}]}><Title>Review YouTube import</Title>
    <Label>{count} selected {count === 1 ? 'track' : 'tracks'} in playlist order</Label>
    <Label>Album title</Label><TextInput accessibilityLabel="Album title" value={album} maxLength={200} style={[styles.field,field]} onChangeText={setAlbum} />
    <Label>Album artist (optional)</Label><TextInput accessibilityLabel="Album artist" value={artist} maxLength={200} style={[styles.field,field]} onChangeText={setArtist} />
    {reviewError || batch.error ? <Notice error message={reviewError || batch.error} /> : null}
    <ActionButton label={'Import ' + count + ' selected ' + (count === 1 ? 'track' : 'tracks')} disabled={!album.trim() || !batch.ready}
      onPress={() => { if (lock.current) return; lock.current = true;
        void onConfirm(album,artist).catch(() => setReviewError('Check the album details and selected tracks.')).finally(() => { lock.current = false; });
      }} /><ActionButton secondary label="Back to selection" onPress={onBack} /></View>;
}
const styles = StyleSheet.create({box:{gap:8,padding:12,borderRadius:12,borderWidth:1},field:{minHeight:44,borderWidth:1,borderRadius:8,paddingHorizontal:10}});
