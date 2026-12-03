import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { CadenceThemeProvider } from './theme';
import { validTheme, type ThemePreference } from './palettes';

interface LauncherModule {
  getIcon(): Promise<string | null>;
  setIcon(id: string): Promise<string>;
}
export const launcherIconPreference = Platform.OS === 'android'
  ? requireOptionalNativeModule<LauncherModule>('CadenceLauncher') : null;

interface PreferenceState {
  theme: ThemePreference; setTheme: (value: ThemePreference) => Promise<void>;
  reduceMotion: boolean; setReduceMotion: (value: boolean) => Promise<void>;
}
const Context = createContext<PreferenceState | null>(null);

function useStoredPreference(key: string, fallback: string, validate: (value: string | null) => boolean) {
  const [value, apply] = useState(fallback);
  const [loaded, setLoaded] = useState(false);
  const changed = useRef(false);
  const pending = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(key).then(saved => {
      if (active && !changed.current && saved !== null && validate(saved)) apply(saved);
    }).catch(() => undefined).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [key, validate]);
  const update = useCallback((next: string) => {
    changed.current = true;
    apply(next);
    const write = pending.current.catch(() => undefined).then(() => SecureStore.setItemAsync(key, next));
    pending.current = write;
    return write;
  }, [key]);
  return [value, update, loaded] as const;
}
const validBoolean = (value: string | null) => value === 'true' || value === 'false';

export function AppearancePreferences({ children }: React.PropsWithChildren) {
  const [savedTheme, setTheme] = useStoredPreference('cadence.theme.v1', 'cyberpunk', validTheme);
  const [motion, setMotion, loaded] = useStoredPreference('cadence.reduce-motion.v1', 'false', validBoolean);
  const theme = validTheme(savedTheme) ? savedTheme : 'cyberpunk';
  const reduceMotion = motion === 'true';
  const setReduceMotion = useCallback((value: boolean) => setMotion(String(value)), [setMotion]);
  const store = useMemo(() => ({theme, setTheme, reduceMotion, setReduceMotion}), [theme, setTheme, reduceMotion, setReduceMotion]);
  return <Context.Provider value={store}><CadenceThemeProvider preference={theme} reduceMotion={!loaded || reduceMotion}>{children}</CadenceThemeProvider></Context.Provider>;
}

export function useAppearancePreference() {
  const store = useContext(Context);
  if (!store) throw new Error('Missing appearance provider.');
  return store;
}
