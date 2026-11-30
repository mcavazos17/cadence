import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SheetConfirmation } from '../src/ui/SheetConfirmation';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { IconButton, Label, Title } from '../src/ui/components';
import { PodcastDirectory } from '../src/ui/PodcastDirectory';
import { useCadenceTheme } from '../src/ui/theme';

export default function DiscoveryRoute() {
  return <><DirectoryScreen /></>;
}

function DirectoryScreen() {
  const { colors } = useCadenceTheme();
  const back = () => router.canGoBack() ? router.back() : router.replace('/');
  const [connectMessage, setConnectMessage] = useState('');
  return <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
    <View style={styles.header}><IconButton name="back" label="Back to connection" onPress={back} /><Title>Podcasts</Title></View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <Label tone="secondary">Browse shows here. Connect your Cadence Server to follow a show and play its episodes.</Label>
      <PodcastDirectory onSelect={show => setConnectMessage(`Connect to follow ${show.title} in Cadence.`)}
        onCustomUrl={() => setConnectMessage('Connect to add your RSS feed to Cadence.')} />
    </ScrollView>
    <SheetConfirmation visible={!!connectMessage} title="Connect to your server" message={connectMessage}
      confirmLabel="Connect" cancelLabel="Keep browsing" onCancel={() => setConnectMessage('')} onConfirm={() => { setConnectMessage(''); back(); }} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  content: { gap: 18, padding: 20, paddingBottom: 48 },
});
