import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Label } from './components';
import { Icon } from './Icons';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';

export function ArtistAlbumTile({ title, detail, size, children, onPress, checked, selected, disabled }: React.PropsWithChildren<{
  title: string; detail?: string; size: number; onPress: () => void; checked?: boolean; selected?: boolean; disabled?: boolean;
}>) {
  const { colors } = useCadenceTheme();
  return <MotionPressable accessibilityRole={checked === undefined ? 'button' : 'checkbox'} accessibilityLabel={[title, detail].filter(Boolean).join('. ')}
    accessibilityState={{ checked, selected, disabled }} disabled={disabled} onPress={onPress}
    style={[styles.tile, { width: size, opacity: disabled ? .5 : 1 }]}>
    <View style={[styles.sleeve, { width: size, height: size, backgroundColor: colors.surface }]}>
      {children}
      {(checked || selected) && <View pointerEvents="none" style={[styles.frame, { borderColor: colors.accent }]} />}
      {checked !== undefined && <View style={[styles.badge, { backgroundColor: checked ? colors.accent : colors.surface, borderColor: checked ? colors.accent : colors.text }]}>
        <Icon name={checked ? 'check' : 'plus'} size={16} color={checked ? colors.onAccent : colors.text} />
      </View>}
    </View>
    <Label numberOfLines={2} style={styles.title}>{title}</Label>
    {detail ? <Label numberOfLines={2} tone="secondary" style={styles.detail}>{detail}</Label> : null}
  </MotionPressable>;
}
const styles = StyleSheet.create({
  tile: { paddingBottom: 18 }, sleeve: { overflow: 'hidden', borderRadius: 10 }, frame: { ...StyleSheet.absoluteFill, borderWidth: 2, borderRadius: 10 },
  badge: { position: 'absolute', right: 8, top: 8, width: 26, height: 26, borderWidth: 1.5, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '700', marginTop: 8 }, detail: { fontSize: 13, lineHeight: 18, marginTop: 2 },
});
