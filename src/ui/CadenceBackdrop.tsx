import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useCadenceTheme } from './theme';
import { AmbientLight } from './AmbientLight';
import { MidnightBackdrop } from './MidnightBackdrop';

export function CadenceBackdrop({ animate = true }: { animate?: boolean }) {
  const { material, cyberpunk } = useCadenceTheme();
  if (cyberpunk) return <MidnightBackdrop animate={animate} library />;
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, material.backdrop, { overflow: 'hidden' }]}>{animate && <AmbientLight />}</View>;
}
