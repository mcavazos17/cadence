import React from 'react';
import { requireNativeView } from 'expo';
import { type ViewProps } from 'react-native';
import { castModule } from './native';
import { useCadenceTheme } from '../ui/theme';

const Button = castModule ? requireNativeView<ViewProps & { iconColor: string }>('CadenceCast') : null;
export function CastOutputButton() {
  const { colors } = useCadenceTheme();
  return Button ? <Button iconColor={colors.text} style={{ width: 48, height: 48 }} /> : null;
}
