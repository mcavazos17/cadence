import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SessionError, type MusicDeletionEligibility } from '../session/client';
import { ActionButton, Label } from './components';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';

export interface MusicDeletion {
  eligibility: (trackId: string) => Promise<MusicDeletionEligibility>;
  remove: (trackId: string) => Promise<void>;
}

type InspectionStatus = MusicDeletionEligibility | 'denied' | 'unsupported' | 'offline' | 'unpaired';
const bookStatusMessages: Partial<Record<InspectionStatus | 'checking', string>> = {
  checking: 'Checking whether this audiobook can be deleted from the server…',
  denied: 'This device doesn’t have permission to delete from the server. The server owner can enable deletion for this device.',
  unsupported: 'Protected audiobook deletion is unavailable on this server. The server owner can enable it in Cadence Server.',
  offline: 'Couldn’t reach Cadence Server. Connect to the server to check deletion.',
  unpaired: 'Reconnect this device to your Cadence Server to check deletion.',
  unavailable: 'Cadence Server couldn’t verify that this audiobook can be safely deleted.',
};
function failedInspection(error: unknown): InspectionStatus {
  if (!(error instanceof SessionError)) return 'unavailable';
  switch (error.code) {
    case 'music_deletion_denied':
    case 'access_denied': return 'denied';
    case 'incompatible': return 'unsupported';
    case 'network': return 'offline';
    case 'approval_required':
    case 'identity_changed':
    case 'superseded': return 'unpaired';
    default: return 'unavailable';
  }
}

/** Mount for one selected library item. Closing the action sheet discards its confirmation. */
export function DeleteTrackAction({ track, book = false, deletion, onDone, onCancel, children }: React.PropsWithChildren<{
  book?: boolean; track: { id: string; title: string; artist?: string }; deletion: MusicDeletion; onDone: () => void; onCancel?: () => void;
}>) {
  const { colors } = useCadenceTheme();
  const { eligibility } = deletion;
  const [revision, setRevision] = useState(0);
  const [inspection, setInspection] = useState<{
    trackId: string; reader: MusicDeletion['eligibility']; revision: number; ticket: number; status: InspectionStatus;
  }>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const pending = useRef(false);
  const visit = useRef(0);
  useEffect(() => {
    const ticket = ++visit.current;
    pending.current = false; setBusy(false); setConfirm(false);
    void eligibility(track.id).then(status => {
      if (visit.current === ticket) setInspection({trackId:track.id, reader:eligibility, revision, ticket, status});
    }).catch((error: unknown) => {
      if (visit.current !== ticket) return;
      setInspection({trackId:track.id, reader:eligibility, revision, ticket, status:failedInspection(error)});
    });
    return () => { ++visit.current; };
  }, [track.id, eligibility, revision]);
  const status = inspection?.trackId === track.id && inspection.reader === eligibility && inspection.revision === revision
    ? inspection.status : undefined;
  const bookStatus = book && bookStatusMessages[status ?? 'checking'];
  const canDelete = status === 'deletable';
  const confirming = canDelete && confirm;
  const noun = book ? 'audiobook' : 'song';
  const seedingNotice = book ? 'This audiobook can’t be deleted because a torrent is using one or more of its files for seeding.'
    : 'This song can’t be deleted because a torrent is using its file for seeding.';
  const label = confirming ? 'Permanently delete ' + noun : 'Delete from server…';
  async function press() {
    if (!canDelete || inspection?.ticket !== visit.current || pending.current) return;
    if (!confirming) { setConfirm(true); setMessage(undefined); return; }
    const ticket = visit.current;
    pending.current = true; setBusy(true); setMessage(undefined);
    try {
      await deletion.remove(track.id);
      if (ticket === visit.current) onDone();
    } catch (failure) {
      if (ticket !== visit.current) return;
      setConfirm(false);
      setMessage(failure instanceof SessionError ? (failure.code === 'torrent_seeding' ? seedingNotice : failure.message) : 'Could not confirm this change. Refresh your library and try again.');
      setRevision(n => n + 1);
    } finally { if (ticket === visit.current) { pending.current = false; setBusy(false); } }
  }
  return <View style={styles.group}>
    {!confirming && children}
    {bookStatus && <Label accessibilityLiveRegion="polite" tone="secondary">{bookStatus}</Label>}
    {bookStatus && status !== undefined && <ActionButton secondary label="Check again" onPress={() => { setMessage(undefined); setRevision(n => n + 1); }} />}
    {status === 'read-only' && <Label tone="secondary" accessibilityLiveRegion="polite">{book ? 'Stored in your read-only audiobook library.' : 'Stored in your read-only music library.'}</Label>}
    {status === 'seeding' && <Label accessibilityRole="alert" accessibilityLiveRegion="polite">{seedingNotice}</Label>}
    {confirming && <Label accessibilityLiveRegion="polite">Permanently delete “{track.title}”{track.artist ? ' by ' + track.artist : ''} from Cadence Server? {book ? 'This deletes the book, its chapters, bookmarks, listening progress and audio files used only by this book for everyone in this library. Audio files used by another library item are kept.' : 'This deletes its stored music files and song metadata for everyone using this library.'}</Label>}
    {message && status !== 'read-only' && status !== 'seeding' && !(book && status === 'denied') && <Label tone="error" accessibilityRole="alert" accessibilityLiveRegion="polite">{message}</Label>}
    {canDelete && <MotionPressable accessibilityRole="button" accessibilityLabel={label} disabled={busy}
      accessibilityState={{ busy, disabled: busy }} onPress={() => void press()}
      style={[styles.action, { borderColor: colors.error, opacity: busy ? .6 : 1 }]}>
      <Label tone="error" style={styles.text}>{label}</Label>
    </MotionPressable>}
    {confirming && <ActionButton secondary label={'Keep ' + noun} disabled={busy} onPress={() => setConfirm(false)} />}
    {!confirming && onCancel && <ActionButton secondary label="Cancel" onPress={onCancel} />}
  </View>;
}
const styles = StyleSheet.create({
  group: { gap: 12 }, action: { minHeight: 48, borderWidth: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center', padding: 10 },
  text: { fontWeight: '600', textAlign: 'center' },
});
