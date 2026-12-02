import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SessionError } from '../session/client';
import { ActionButton, Label } from './components';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';

export interface MusicDeletion {
  allowed: () => Promise<boolean>;
  remove: (trackId: string) => Promise<void>;
}

/** Mount for one selected song. Closing the action sheet discards its confirmation. */
export function DeleteTrackAction({ track, deletion, onDone, onCancel, children }: React.PropsWithChildren<{
  track: { id: string; title: string; artist?: string }; deletion: MusicDeletion; onDone: () => void; onCancel?: () => void;
}>) {
  const { colors } = useCadenceTheme();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const pending = useRef(false);
  const label = confirm ? 'Permanently delete song' : 'Delete from server…';
  async function press() {
    if (pending.current) return;
    pending.current = true; setBusy(true); setMessage(undefined);
    try {
      if (confirm) { await deletion.remove(track.id); onDone(); }
      else if (await deletion.allowed()) setConfirm(true);
      else setMessage(new SessionError('music_deletion_denied').message);
    } catch (failure) {
      setConfirm(false);
      setMessage(failure instanceof SessionError ? failure.message : 'Could not confirm this change. Refresh your library and try again.');
    } finally { pending.current = false; setBusy(false); }
  }
  return <View style={styles.group}>
    {!confirm && children}
    {confirm && <Label accessibilityLiveRegion="polite">Permanently delete “{track.title}”{track.artist ? ' by ' + track.artist : ''} from Cadence Server? This deletes its stored music files and song metadata for everyone using this library.</Label>}
    {message && <Label tone="error" accessibilityLiveRegion="polite">{message}</Label>}
    <MotionPressable accessibilityRole="button" accessibilityLabel={label} disabled={busy}
      accessibilityState={{ busy, disabled: busy }} onPress={() => void press()}
      style={[styles.action, { borderColor: colors.error, opacity: busy ? .6 : 1 }]}>
      <Label tone="error" style={styles.text}>{label}</Label>
    </MotionPressable>
    {confirm && <ActionButton secondary label="Keep song" disabled={busy} onPress={() => setConfirm(false)} />}
    {!confirm && onCancel && <ActionButton secondary label="Cancel" onPress={onCancel} />}
  </View>;
}
const styles = StyleSheet.create({
  group: { gap: 12 }, action: { minHeight: 48, borderWidth: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center', padding: 10 },
  text: { fontWeight: '600', textAlign: 'center' },
});
