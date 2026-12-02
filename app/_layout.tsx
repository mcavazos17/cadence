import { AppearancePreferences } from '../src/ui/AppearancePreferences';
import { PreviewHost } from '../src/ui/CandidatePreview';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useCadenceTheme } from '../src/ui/theme';
import * as SplashScreen from 'expo-splash-screen';
import { LaunchReveal } from '../src/ui/LaunchReveal';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  return <SafeAreaProvider><AppearancePreferences><PreviewHost><Routes /></PreviewHost></AppearancePreferences></SafeAreaProvider>;
}

function Routes() {
  const { reducedMotion } = useCadenceTheme();
  return <LaunchReveal onReady={SplashScreen.hide}><Stack screenOptions={{ headerShown: false, animation: reducedMotion ? 'none' : 'default' }} /></LaunchReveal>;
}
