import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';
import { validReviewTracks, type AlbumReview, type AlbumReviewAction, type MusicRequest, type MusicRequestActions } from '../music-requests/types';
import { ActionButton, Label, Notice } from './components';
import { useCadenceTheme } from './theme';

const reasons: Record<string, string> = {
  catalog_release_missing: 'Quarry could not find the requested release in its catalog.',
  edition_tracklist_mismatch: 'The downloaded edition has a different track list from the requested release.',
  edition_file_count_mismatch: 'The download contains a different number of audio files than the requested edition.',
  missing_tracklist: 'Quarry could not find a track list for the requested release.',
  album_tags_mismatch: 'The album or artist in the downloaded files differs from the requested release.',
  release_group_mismatch: 'The downloaded files identify a different MusicBrainz release group.',
  missing_track_title: 'At least one downloaded track is missing its title.',
  missing_track_position: 'At least one downloaded track is missing its disc or track number.',
};
const choices: Record<AlbumReviewAction, string> = {
  'accept-edition': 'Use the downloaded edition', 'provide-tracklist': 'Use tracklist', retry: 'Retry this album request', dismiss: 'Cancel this request',
};
const errorCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? error.code : undefined;

function TrackList({ title, tracks }: { title: string; tracks: string[] }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={styles.tracks}><Label style={styles.heading}>{title}{tracks.length ? ` (${tracks.length})` : ''}</Label>
    {tracks.length ? (expanded ? tracks : tracks.slice(0, 6)).map((track, i) =>
      <Label key={i} tone="secondary">{i + 1}. {track}</Label>) : <Label tone="secondary">Track titles unavailable</Label>}
    {tracks.length > 6 && <ActionButton secondary label={expanded ? 'Show fewer tracks' : `Show all ${tracks.length} tracks`}
      accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} ${title.toLowerCase()}`} onPress={() => setExpanded(!expanded)} />}
  </View>;
}

export function AlbumImportReview({ request, actions, onUpdate }: {
  request: MusicRequest; actions: MusicRequestActions; onUpdate(row: MusicRequest): void;
}) {
  const { colors } = useCadenceTheme();
  const [review, setReview] = useState<AlbumReview>();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState('');
  const titles = draft.split(/\r\n|\r|\n/).map(line => line.trim()).filter(Boolean);
  const valid = validReviewTracks(titles);
  const active = useRef(0), busy = useRef(false);
  const api = actions.albumReview;
  async function refreshStatus() {
    try { onUpdate(await actions.get(request.id)); } catch { /* The saved request remains available for a manual refresh. */ }
  }
  async function run(action?: AlbumReviewAction) {
    if (!api || busy.current || (action && !review?.actions.includes(action)) || (action === 'provide-tracklist' && !valid)) return;
    const generation = active.current;
    busy.current = true; setLoading(true); setMessage('');
    try {
      if (action && review) {
        const result = await api.decide(request.id, review.revision, action, action === 'provide-tracklist' ? titles : undefined);
        onUpdate(result);
        if (generation === active.current && result.status === 'needs_review') {
          const current = await api.get(request.id);
          if (generation === active.current) setReview(current);
        }
      } else {
        const latest = await api.get(request.id);
        if (generation === active.current) setReview(latest);
      }
    } catch (error) {
      if (generation !== active.current) return;
      // A timeout may follow a committed decision. Fetch the saved request before showing another choice.
      if (action || errorCode(error) === 'review_conflict') await refreshStatus();
      if (generation !== active.current) return;
      setReview(undefined);
      setMessage(errorCode(error) === 'access_denied' ? 'This device needs music request access to review the album.'
        : errorCode(error) === 'review_conflict' ? 'The request changed. Reload its current review before choosing an action.'
        : action ? 'Cadence could not confirm the change. Reload the review to check the saved request.'
        : 'Cadence could not load Quarry’s review. The request is saved.');
    } finally {
      if (generation === active.current) { busy.current = false; setLoading(false); }
    }
  }
  useEffect(() => {
    void run();
    return () => { active.current++; busy.current = false; };
  }, [api, request.id]);

  if (!api) return <Notice message="Update Cadence Server and its Quarry adapter to review this album here. Your request is saved." />;
  return <View style={styles.review}>
    {loading && <ActivityIndicator color={colors.accent} accessibilityLabel="Checking album review" />}
    {!!message && <Notice error message={message} />}
    {review && <>
      <Label>{reasons[review.reason] ?? 'Quarry needs to verify the downloaded release before it can add the album.'}</Label>
      <TrackList title="Requested tracks" tracks={review.expectedTracks} />
      <TrackList title="Downloaded tracks" tracks={review.observedTracks} />
      {review.actions.includes('accept-edition') && <Label tone="secondary">Use this edition to import the downloaded track list shown above.</Label>}
      {!review.actions.length && <Label tone="secondary">Quarry has no available action for this release. Leave the request saved and check again later.</Label>}
      {review.actions.includes('provide-tracklist') && <View style={styles.tracks}>
        <Label style={styles.heading}>Enter the release track list</Label>
        <Label tone="secondary">Paste one title per line in album order. Quarry will check the downloaded audio against these titles.</Label>
        <TextInput accessibilityLabel="Release track list, one title per line" multiline editable={!loading} value={draft} onChangeText={setDraft}
          autoCapitalize="sentences" style={[styles.input, {color: colors.text, backgroundColor: colors.surface, borderColor: colors.border}]} />
        {!!draft && <Label tone={valid ? 'secondary' : 'error'}>{valid ? titles.length + (titles.length === 1 ? ' track' : ' tracks') :
          'Enter 1–256 titles, up to 300 characters each. Remove control characters.'}</Label>}
        <ActionButton label={choices['provide-tracklist']} disabled={loading || !valid} onPress={() => void run('provide-tracklist')} />
      </View>}
      {review.actions.filter(action => action !== 'provide-tracklist').map(action => <ActionButton key={action} secondary={action === 'dismiss'}
        label={action === 'retry' && review.reason === 'missing_tracklist' ? 'Check release metadata again' : choices[action]}
        onPress={() => void run(action)} disabled={loading} />)}
    </>}
    {!loading && (!review || !review.actions.length) && <ActionButton secondary label="Reload album review" onPress={() => void run()} />}
  </View>;
}
const styles = StyleSheet.create({ review: { gap: 14 }, tracks: { gap: 6 }, input: { borderWidth: 1, borderRadius: 10, minHeight: 112, padding: 12, textAlignVertical: 'top', fontSize: 16 }, heading: { fontWeight: '700' } });
