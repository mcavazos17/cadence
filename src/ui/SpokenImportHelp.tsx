import React, { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { ScrollView } from './DockScroll';
import { ActionButton, IconButton, Label, Notice, Title } from './components';
import { SpokenArtwork } from './SpokenArtwork';

export const importInstructions = (kind: 'books' | 'podcasts') => {
  const book = kind === 'books';
  return `Add ${book ? 'an audiobook' : 'podcast files'} to Cadence\n\n` +
    `1. Copy your audio files into a folder already approved for your Cadence library. Keep ${book ? 'one book' : 'one show'} in its own folder.\n` +
    '2. In the Cadence Server checkout on your computer, use PowerShell 7 and tools/library/import-spoken.ps1 with your existing private owner connection settings.\n' +
    `   Scan: -Action Scan -Folder <server-folder>\n   Plan: -Action Plan -Kind ${book ? 'books' : 'shows'} -Folder <server-folder> -Title <title> -PlanPath <private-plan.json>\n   Review the ordered files, title and metadata, then Apply: -Action Apply -PlanPath <private-plan.json>\n` +
    `3. Refresh ${book ? 'Audiobooks' : 'Podcasts → Imported files'} in the app. Download individual parts or episodes when you want to listen offline.\n\n` +
    'Folder and PlanPath refer to the server, not Windows. See docs/mobile-audit/spoken-import.md in Cadence Server for the private connection settings and Linux commands. The server must be upgraded to support spoken collections first. The helper does not copy files or add a library folder. Embedded M4B chapters are preserved when the plan does not replace them.';
};
export function SpokenImportHelp({ kind, onBack, onRefresh, serverReady = true }: { kind: 'books' | 'podcasts'; onBack: () => void; onRefresh: () => void; serverReady?: boolean }) {
  const [error, setError] = useState(false), book = kind === 'books';
  return <ScrollView contentContainerStyle={styles.page}>
    <View style={styles.header}><IconButton name="back" label="Back to your library" onPress={onBack} /><Title style={styles.title}>Add {book ? 'audiobooks' : 'podcast files'}</Title></View>
    <View style={styles.intro}><SpokenArtwork title={book ? 'Your next book' : 'Your podcast files'} book={book} size={80} /><View style={styles.copy}><Label style={styles.lead}>Your files, in your library.</Label><Label tone="secondary">Import audio on your server. It will appear here, ready to play and save for offline listening.</Label></View></View>
    {!serverReady ? <Notice message="Update Cadence Server to support imported books and podcasts before using the import helper." /> : null}
    <View style={styles.step}><Title style={styles.stepTitle}>Put the audio in your library</Title><Label tone="secondary">Copy your files into an approved Cadence library folder. Keep each {book ? 'book' : 'show'} together in its own folder.</Label></View>
    <View style={styles.step}><Title style={styles.stepTitle}>Review and import on your server</Title><Label tone="secondary">Use the private spoken-media import helper to scan the folder, review the title and file order, then apply the plan. {book ? 'Embedded M4B chapters can be kept with the book.' : 'Your own episode files stay separate from RSS subscriptions.'}</Label></View>
    <View style={styles.step}><Title style={styles.stepTitle}>Come back and refresh</Title><Label tone="secondary">After the import finishes, refresh this library. Open a {book ? 'book' : 'show'} to start listening or download its audio.</Label></View>
    <Notice message="File uploads are not available in the mobile app. The import helper runs privately on your media server." />
    {error ? <Notice error message="Instructions could not be shared. You can still follow the steps above." /> : null}
    <ActionButton secondary label="Share server instructions" onPress={() => { void Share.share({ message: importInstructions(kind) }).catch(() => setError(true)); }} />
    <ActionButton label="Refresh my library" icon="refresh" onPress={onRefresh} />
  </ScrollView>;
}
const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 24 }, header: { flexDirection: 'row', alignItems: 'center', gap: 8 }, title: { fontSize: 25, lineHeight: 32, flex: 1 },
  intro: { flexDirection: 'row', alignItems: 'center', gap: 16 }, copy: { flex: 1, minWidth: 0, gap: 8 }, lead: { fontSize: 20, lineHeight: 27, fontWeight: '600' },
  step: { gap: 8 }, stepTitle: { fontSize: 20, lineHeight: 27 },
});
