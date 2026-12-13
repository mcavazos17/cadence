import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Comparison, DuplicatePage, IntelligenceApi, Model, Recording } from '../session/intelligence';
import { ActionButton, Artwork, durationLabel, IconButton, Label, Notice, Title } from './components';
import { SheetFlatList } from './GlassSheet';
import { Icon } from './Icons';
import { MediaRowsSkeleton } from './LoadingSkeleton';
import { useCadenceTheme } from './theme';

const source: Record<Model, string> = { local: 'Library analysis', 'gpt-6-luna': 'GPT-6 Luna', 'gpt-6.2-sol': 'GPT-6.2 Sol' };

/** The containing view is keyed by library, query or review revision. Never reuse a late response. */
function useCheck<T>() {
  const [result, setResult] = useState<T>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => { current.current?.abort(); current.current = null; }, []);
  async function check(load: (signal: AbortSignal) => Promise<T>) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setError('');
    setBusy(true);
    try {
      const value = await load(controller.signal);
      if (!controller.signal.aborted) setResult(value);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const code = (failure as { code?: string } | null)?.code;
      setError(code === 'review_conflict' ? 'This video changed. Reopen the song to check its latest match.'
        : code === 'rate_limited' ? 'Review limit reached. Try again later.'
        : code === 'access_denied' ? 'This device does not have access to Cadence Intelligence.'
        : 'Cadence could not finish this check. Try again when connected.');
    } finally {
      if (current.current === controller) { current.current = null; setBusy(false); }
    }
  }
  return { result, busy, error, check };
}

function Song({ track }: { track: Recording }) {
  const { colors } = useCadenceTheme();
  return <View style={[styles.row, { borderTopColor: colors.border }]}>
    <Artwork title={track.title} entityId={track.id} kind="tracks" size={42} />
    <View style={styles.flex}>
      <Label style={styles.heading}>{track.title}</Label>
      <Label tone="secondary" style={styles.small}>{[track.artist, track.album].filter(Boolean).join(' · ')}</Label>
    </View>
    {track.durationMs != null && <Label tone="secondary" style={styles.small}>{durationLabel(track.durationMs / 1000)}</Label>}
  </View>;
}

type ComparisonProps = { api: IntelligenceApi; id: string } & ({ kind: 'track' } | { kind: 'review'; revision: number });
export function RecordingComparison(props: ComparisonProps) {
  const { api, kind, id } = props;
  const { result, busy, error, check } = useCheck<Comparison>();
  const { colors, material } = useCadenceTheme();
  const label = kind === 'review' ? 'Compare recordings' : 'Check metadata & duplicates';
  if (!result) return <View style={styles.stack}>
    <ActionButton label={error ? 'Retry comparison' : label} icon="info" secondary busy={busy} disabled={busy}
      onPress={() => void check(signal => kind === 'track' ? api.track(id, signal) : api.review(id, props.revision, signal))} />
    <Label tone="secondary" style={styles.small}>Uses song details with OpenAI when configured. No changes are made.</Label>
    {!!error && <Notice error message={error} />}
  </View>;
  return <View style={[material.panel, styles.panel]}>
    <Label tone="accent" style={styles.smallBold} accessibilityRole="header">Cadence Intelligence · {source[result.model]}</Label>
    <Label accessibilityLiveRegion="polite">{result.summary}</Label>
    {result.signals.map((text, i) => <View key={i} style={styles.line}>
      <Icon name="check" size={17} color={colors.accent} /><Label style={styles.flex}>{text}</Label>
    </View>)}
    {!!result.cautions.length && <Label style={styles.heading}>Check before choosing</Label>}
    {result.cautions.map((text, i) => <View key={i} style={styles.line}>
      <Icon name="info" size={17} color={colors.secondary} /><Label style={styles.flex}>{text}</Label>
    </View>)}
    {result.fields.map((field, i) => <View key={i} style={[styles.field, { borderTopColor: colors.border }]}>
      <Label style={styles.smallBold}>{field.name}</Label>
      <Label tone="secondary" style={styles.small}>Current · {field.current ?? 'Missing'}</Label>
      <Label>Suggested · {field.suggested}</Label>
      <Label tone="accent" style={styles.small}>{field.source}</Label>
    </View>)}
    {!!result.duplicates.length && <Label style={styles.heading}>Possible duplicates</Label>}
    {result.duplicates.map(track => <Song key={track.id} track={track} />)}
  </View>;
}

/** Only the local duplicate index is requested when opening this sheet. */
export function DuplicateLibrary({ api, back }: { api: IntelligenceApi; back: () => void }) {
  const { material } = useCadenceTheme();
  const { result, busy, error, check } = useCheck<DuplicatePage>();
  function load() {
    void check(async signal => {
      const page = await api.duplicates(result?.nextAfter ?? 0, signal);
      return { ...page, groups: [...(result?.groups ?? []), ...page.groups] };
    });
  }
  useEffect(() => { load(); }, []);
  return <SheetFlatList data={result?.groups ?? []} contentContainerStyle={styles.sheet}
    initialNumToRender={4} keyExtractor={(group, index) => index + ':' + group.tracks[0]!.id}
    ListHeaderComponent={<View style={styles.stack}>
      <View style={styles.line}>
        <IconButton label="Back to library options" name="back" onPress={back} />
        <Title style={styles.flex}>Possible duplicates</Title>
      </View>
      <Label tone="secondary">Compare versions across your library. These songs remain separate.</Label>
    </View>}
    renderItem={({item}) => <View style={[material.panel, styles.panel]}>
      <Label tone="accent" style={styles.smallBold}>{item.reason}</Label>
      {item.tracks.map(track => <Song key={track.id} track={track} />)}
    </View>}
    ListEmptyComponent={result && !error ? <Label>No possible duplicates found.</Label> : undefined}
    ListFooterComponent={busy ? <MediaRowsSkeleton label="Checking duplicates" /> : error ?
      <Notice error message={error} actionLabel="Try again" action={load} /> : result?.nextAfter != null ?
        <ActionButton label="Load more matches" secondary onPress={load} /> : undefined} />;
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: 22, paddingBottom: 28, gap: 14 },
  panel: { padding: 16, gap: 10, borderRadius: 20 },
  stack: { gap: 8 }, line: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 10, minHeight: 48 },
  field: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 4 },
  flex: { flex: 1, minWidth: 0 }, heading: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  small: { fontSize: 13, lineHeight: 19 }, smallBold: { fontSize: 13, lineHeight: 19, fontWeight: '700' },
});
