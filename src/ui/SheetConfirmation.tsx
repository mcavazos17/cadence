import { StyleSheet } from 'react-native';
import { ActionButton, Label, Title } from './components';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';

interface Props {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm(): void;
  onCancel(): void;
}

export function SheetConfirmation({ visible, title, message, confirmLabel, cancelLabel = 'Cancel', destructive, onConfirm, onCancel }: Props) {
  const { colors } = useCadenceTheme();
  return <GlassSheet visible={visible} accessibilityLabel={cancelLabel} onRequestClose={onCancel}>
    <SheetScrollView contentContainerStyle={styles.content}>
      <Title>{title}</Title>
      <Label tone="secondary" style={styles.message}>{message}</Label>
      {destructive
        ? <MotionPressable accessibilityRole="button" accessibilityLabel={confirmLabel} onPress={onConfirm}
            style={[styles.destructive, { borderColor: colors.error }]}>
            <Label tone="error" style={styles.actionLabel}>{confirmLabel}</Label>
          </MotionPressable>
        : <ActionButton label={confirmLabel} onPress={onConfirm} />}
      <ActionButton secondary label={cancelLabel} onPress={onCancel} />
    </SheetScrollView>
  </GlassSheet>;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, gap: 12 },
  message: { marginBottom: 12 },
  destructive: { minHeight: 50, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontWeight: '600', textAlign: 'center' },
});
