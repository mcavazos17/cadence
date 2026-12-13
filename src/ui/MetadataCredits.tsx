import React, { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import type { ArtworkCredit } from '../artwork/credit';
import { Label } from './components';
import { Icon } from './Icons';
import { useCadenceTheme } from './theme';

export interface CreditLine { role: string; credit: ArtworkCredit }

/** Keep attribution and license links alongside the work without interrupting the listening view. */
export function MetadataCredits({ entries, title = 'Credits' }: { entries: CreditLine[]; title?: string }) {
  const [expanded, setExpanded] = useState(false);
  const { colors } = useCadenceTheme();
  if (!entries.length) return null;
  const open = (url: string) => { if (/^https:\/\//i.test(url)) void Linking.openURL(url).catch(() => undefined); };
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={styles.toggle}>
      <Label tone="secondary" style={styles.caption}>{title}</Label>
      <Icon name={expanded ? 'down' : 'chevron'} color={colors.secondary} size={15} />
    </Pressable>
    {expanded && <View style={[styles.entries, { borderColor: colors.border }]}>
      {entries.map(({ role, credit }) => <View key={role + credit.label + credit.url} style={styles.entry}>
        <Label tone="secondary" style={styles.caption}>{role}</Label>
        {credit.url ? <Pressable accessibilityRole="link" onPress={() => open(credit.url!)} style={styles.link}>
          <Label tone="accent">{credit.label}</Label></Pressable> : <Label>{credit.label}</Label>}
        {credit.license && (credit.licenseUrl ? <Pressable accessibilityRole="link" accessibilityLabel={'License, ' + credit.license}
          onPress={() => open(credit.licenseUrl!)} style={styles.link}><Label tone="secondary">{credit.license}</Label></Pressable>
          : <Label tone="secondary">{credit.license}</Label>)}
      </View>)}
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  toggle: { alignSelf: 'flex-start', minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 4 },
  caption: { fontSize: 13, lineHeight: 19, fontWeight: '600' },
  entries: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8, gap: 9 },
  entry: { alignItems: 'flex-start', gap: 2 }, link: { minHeight: 48, justifyContent: 'center', maxWidth: '100%' },
});
