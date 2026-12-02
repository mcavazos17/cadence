import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useCadenceTheme } from './theme';

/** A still field of light behind scrolling content and the persistent navigation. */
export function CadenceBackdrop() {
  const { material } = useCadenceTheme();
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, material.backdrop]} />;
}
