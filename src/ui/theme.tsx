import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';

import { palettes, selectedTheme, type ThemePreference, type CadenceColors } from './palettes';
export type { ThemePreference, CadenceColors } from './palettes';
export { validTheme } from './palettes';
export const midnightSignal = {light: palettes.light.colors, dark: palettes.dark.colors};

interface ThemeValue {
  colors: CadenceColors;
  cyberpunk: boolean;
  appearance: 'light' | 'dark';
  reducedMotion: boolean;
}

const MotionPreference = createContext(false);
const ThemeContext = createContext<ThemeValue>({
  colors: midnightSignal.dark, cyberpunk: false, appearance: 'dark', reducedMotion: true,
});

export function CadenceThemeProvider({ preference, reduceMotion, children }: React.PropsWithChildren<{ preference: ThemePreference; reduceMotion?: boolean }>) {
  const system = useColorScheme();
  const { appearance, colors } = selectedTheme(preference, system);
  const inherited = useContext(MotionPreference);
  const preferenceReduced = reduceMotion ?? inherited;
  const systemReduced = useSystemReducedMotion();
  const reducedMotion = preferenceReduced || systemReduced;
  const value = useMemo(() => ({ colors, appearance, reducedMotion, cyberpunk: preference === 'cyberpunk' }), [colors, appearance, preference, reducedMotion]);
  return <MotionPreference.Provider value={preferenceReduced}><ThemeContext.Provider value={value}>{children}</ThemeContext.Provider></MotionPreference.Provider>;
}

export function useSystemReducedMotion() {
  // Start conservatively until the OS preference arrives. Accessibility changes
  // must take effect without recreating the player or remounting the app shell.
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    let current = true;
    let notified = false;
    AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (current && !notified) setReducedMotion(value);
    }).catch(() => { /* Conservative default remains enabled. */ });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { notified = true; setReducedMotion(value); });
    return () => { current = false; subscription.remove(); };
  }, []);
  return reducedMotion;
}

export const useCadenceTheme = () => useContext(ThemeContext);

export function ListeningDeskTheme({ children }: React.PropsWithChildren) {
  const parent = useCadenceTheme();
  const value = useMemo(() => {
    const dark = parent.appearance === 'dark';
    const accent = dark ? '#21E7D4' : '#006E65';
    return { ...parent, colors: { ...parent.colors, accent, highlight: accent, onAccent: dark ? '#062622' : '#FFFFFF' } };
  }, [parent]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, gutter: 20, xl: 24, xxl: 32 } as const;
export const corners = { artwork: 10, control: 12, surface: 13, sheet: 24 } as const;
