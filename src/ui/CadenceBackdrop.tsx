import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useCadenceTheme } from './theme';
import { AmbientLight } from './AmbientLight';

export function CadenceBackdrop({ animate = true }: { animate?: boolean }) {
  const { material } = useCadenceTheme();
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, material.backdrop, { overflow: 'hidden' }]}>{animate && <AmbientLight />}</View>;
}
