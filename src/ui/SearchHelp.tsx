import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { eligibleQuery, scheduleHelp, type SearchHelp, spellingOnly } from '../discovery/search-help';
import type { IntelligenceApi, QuerySuggestions } from '../session/intelligence';
import { MotionPressable } from './Motion';
import { Label } from './components';
import { useCadenceTheme } from './theme';

const key = 'cadence.search.assist';
let enabled: boolean | undefined;
let writes = Promise.resolve();
const listeners = new Set<() => void>();
function setEnabled(next: boolean) {
  enabled = next;
  listeners.forEach(notify => notify());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
export function useSearchPreference(available: boolean) {
  const value = useSyncExternalStore(subscribe, () => enabled);
  useEffect(() => {
    if (!available || enabled !== undefined) return;
    void SecureStore.getItemAsync(key).then(raw => {
      if (enabled === undefined) setEnabled(raw !== 'off');
    }).catch(() => { if (enabled === undefined) setEnabled(false); });
  }, [available]);
  return value;
}

export function LunaSwitch({ on }: { on: boolean }) {
  const { colors } = useCadenceTheme();
  return <MotionPressable accessibilityRole="switch" accessibilityState={{ checked: on }}
    accessibilityLabel="Luna search help" accessibilityHint="Send missed searches to OpenAI for spelling suggestions"
    style={styles.switch} onPress={() => {
      setEnabled(!on);
      writes = writes.then(() => SecureStore.setItemAsync(key, on ? 'off' : 'on')).catch(() => {});
    }}>
    <View style={[styles.pill, { borderColor: on ? colors.accent : colors.border }]}>
      <View style={[styles.dot, { backgroundColor: on ? colors.accent : colors.secondary }]} />
      <Label tone={on ? 'accent' : 'secondary'} style={styles.text}>{on ? 'Luna' : 'Luna off'}</Label>
    </View>
  </MotionPressable>;
}

type Advice = QuerySuggestions & { api: IntelligenceApi; term: string };
export function useSearchHelp(help: SearchHelp | undefined, term: string, weak: boolean, delay: number, paused = false) {
  const api = help?.api;
  const [advice, setAdvice] = useState<Advice>();
  const [dismissed, dismiss] = useState<string>();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const listener = AppState.addEventListener('change', value => setForeground(value === 'active'));
    return () => listener.remove();
  }, []);
  useEffect(() => { dismiss(undefined); setAdvice(undefined); }, [api, term]);
  const visible = !!api && weak && dismissed !== term && eligibleQuery(term);
  const current = visible && advice?.term === term && advice.api === api ? advice : undefined;
  useEffect(() => {
    if (api && visible && foreground && !paused && !current) {
      return scheduleHelp(api, term, delay, result => setAdvice({ api, term, ...result }));
    }
  }, [api, visible, foreground, paused, current, term, delay]);
  const best = current?.queries[0];
  const spelling = best && current.model !== 'local' && spellingOnly(term, best) ? best : undefined;
  return { checking: visible && foreground && !paused && !current, advice: current, spelling, dismiss: () => dismiss(term) };
}

export function SearchSuggestions({ help, result, included }: {
  help?: SearchHelp; result: ReturnType<typeof useSearchHelp>; included?: string;
}) {
  const { colors } = useCadenceTheme();
  if (!help || !result.advice?.queries.length) return null;
  return <View style={styles.inline}>
    <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
      style={styles.scroller} contentContainerStyle={styles.row}>
      <Label tone="secondary" style={styles.text} accessibilityLiveRegion="polite">
        {included ? 'Also showing' : 'Did you mean'}
      </Label>
      {result.advice.queries.map(q =>
        <MotionPressable key={q} accessibilityRole="button" accessibilityLabel={'Search for ' + q}
          style={styles.option} onPress={() => { Keyboard.dismiss(); help.choose(q); }}>
          <Label style={[styles.text, { color: colors.accent }]} numberOfLines={1}>{q}</Label>
        </MotionPressable>)}
    </ScrollView>
    <MotionPressable accessibilityRole="button" style={styles.dismiss}
      accessibilityLabel={included ? 'Show original results only' : 'Dismiss suggestions'} onPress={result.dismiss}>
      <Label style={styles.text} tone="secondary">{included ? 'Original only' : 'Dismiss'}</Label>
    </MotionPressable>
  </View>;
}
const styles = StyleSheet.create({
  switch: { minHeight: 44, justifyContent: 'center', marginRight: 20 },
  pill: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { height: 6, width: 6, borderRadius: 3 },
  text: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  inline: { flexDirection: 'row', alignItems: 'center', paddingRight: 20 },
  dismiss: { minHeight: 44, justifyContent: 'center', paddingLeft: 8, maxWidth: '40%' },
  scroller: { flex: 1, minWidth: 0 },
  row: { paddingHorizontal: 20, alignItems: 'center', gap: 12 },
  option: { minHeight: 44, justifyContent: 'center', maxWidth: 260 },
});
