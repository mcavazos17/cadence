import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { SheetConfirmation } from './SheetConfirmation';
import { session } from '../session/native';
import { ActionButton, Label, Notice, Title } from './components';
import { feedAddress } from './spoken-presentation';
import { useCadenceTheme } from './theme';

export function FeedSubscription({ feed, name, onChange, initiallyOpen = false, onClose, initialUrl = '', initialTitle, hideHeading = false, onSubscribed, onBusyChange }: { feed?: string; name?: string; onChange: () => void; initiallyOpen?: boolean; onClose?: () => void; initialUrl?: string; initialTitle?: string; hideHeading?: boolean; onSubscribed?: (id: string) => void; onBusyChange?: (value: boolean) => void }) {
  const { colors } = useCadenceTheme();
  const [editing, setEditing] = useState(initiallyOpen), [busy, setBusy] = useState(false);
  const [confirmFeed, setConfirmFeed] = useState<string>();
  // The parent keys the form by selection; an edit is never overwritten by rerenders.
  const [url, setUrl] = useState(initialUrl), [error, setError] = useState('');
  const pending = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function submit() {
    if (pending.current) return;
    const address = feedAddress(url);
    if (!feed && !address) { setError('Enter the show’s public HTTPS RSS address. A podcast website or episode link may not be a feed.'); return; }
    pending.current = true; onBusyChange?.(true); setBusy(true); setError('');
    try {
      const id = feed ? (await session.unsubscribeFeed(feed), undefined) : await session.subscribeFeed(address!);
      if (!mounted.current) return;
      setUrl(''); setEditing(false); if (typeof id === 'string') onSubscribed?.(id); onChange();
    } catch {
      if (mounted.current) setError(feed ? 'This subscription could not be removed. Check your connection and try again.' : 'This feed could not be added. Check its RSS address and your connection, then try again.');
    } finally { pending.current = false; if (mounted.current) { setBusy(false); onBusyChange?.(false); } }
  }
  if (feed) return <View style={styles.form}>
    {error ? <Notice error message={error} /> : null}
    <ActionButton secondary busy={busy} label="Unsubscribe from show" onPress={() => setConfirmFeed(feed)} />
    <SheetConfirmation visible={confirmFeed === feed} title="Unsubscribe from this show?"
      message={`${name || 'This show'} will leave your subscriptions. Audio you have already downloaded stays in Downloads.`}
      confirmLabel="Unsubscribe" destructive onCancel={() => setConfirmFeed(undefined)}
      onConfirm={() => { setConfirmFeed(undefined); if (confirmFeed === feed) void submit(); }} />
  </View>;
  return <View style={[styles.form, editing && !hideHeading && { backgroundColor: colors.surface, padding: 16 }]}>
    {editing ? <>
      {!hideHeading ? <Title style={styles.title}>{initialTitle || 'Add a podcast'}</Title> : null}
      <Label tone="secondary">{initialTitle ? 'Subscribe in Cadence to add this show and its episodes to your library.' : 'Paste a show’s public RSS address. Its episodes will appear in your subscriptions.'}</Label>
      <Label style={styles.fieldLabel}>RSS feed address</Label>
      <TextInput accessibilityLabel="Podcast RSS feed address" placeholder="https://…/feed.xml"
        placeholderTextColor={colors.secondary} selectionColor={colors.accent} value={url} onChangeText={setUrl}
        editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="url" textContentType="URL"
        maxLength={4096} returnKeyType="go" onSubmitEditing={() => void submit()}
        style={[styles.input, { color: colors.text, borderColor: error ? colors.error : colors.border, backgroundColor: colors.background }]} />
      {error ? <Notice error message={error} /> : null}
      <View style={styles.actions}><ActionButton label="Subscribe" busy={busy} disabled={!url.trim()} onPress={() => void submit()} style={styles.action} />
        <ActionButton secondary label="Cancel" disabled={busy} onPress={() => { setEditing(false); setError(''); setUrl(''); onClose?.(); }} style={styles.action} /></View>
    </> : <ActionButton secondary label="Add podcast feed" icon="plus" onPress={() => setEditing(true)} />}
  </View>;
}
const styles = StyleSheet.create({
  form: { gap: 12, borderRadius: 13 }, title: { fontSize: 23, lineHeight: 30 }, fieldLabel: { fontWeight: '600', marginTop: 4 },
  input: { minHeight: 52, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, lineHeight: 23 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, action: { flexGrow: 1, minWidth: 110 },
});
