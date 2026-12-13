import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { uuid } from 'expo';
import { session } from '../session/native';
import { libraryImportCompleted } from '../library/native';
import type { MusicCandidate } from '../music-requests/types';
import { recordingChoiceLabel } from '../music-requests/catalog-review';
import { splitYouTubeTitle, youtubeTitleTag, youtubeWatchUrl } from '../music-requests/youtube';
import { Icon, type IconName } from './Icons';
import { YouTubePreview } from './YouTubePreview';

export interface ImportedActions {
  onPlayImported?(trackId: string, assetId: string): Promise<void>;
  onViewImported?(trackId: string): Promise<void>;
}
type Props = ImportedActions & { videoId: string; dismiss(): void; refresh(): void };
type Tags = { title: string; artist: string; version: string; album: string };
type Stage = 'preview' | 'details' | 'receipt';
type Receipt = { trackId: string; assetId: string };
const colors = {
  background: '#0c0c13',
  text: '#faf6eb',
  muted: '#b6b0b1',
  rule: '#48434a',
  accent: '#ffe500',
  onAccent: '#131109',
  success: '#18d2bb',
  error: '#ff9b97',
};
const fieldNames = {
  title: 'Title',
  artist: 'Artist',
  version: 'Version',
  album: 'Album (optional)',
} as const;
const fieldHints = {
  title: 'Add title',
  artist: 'Add artist',
  version: 'Add version',
  album: 'Add album',
};
const empty = { title: '', artist: '', version: '', album: '' };

function Button({
  label,
  onPress,
  primary,
  icon,
  disabled,
  busy,
}: {
  label: string;
  onPress(): void;
  primary?: boolean;
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
}) {
  const tone = primary ? colors.onAccent : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled || !!busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && styles.primary,
        (pressed || disabled) && { opacity: 0.65 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={tone} />
      ) : icon ? (
        <Icon name={icon} color={tone} size={22} />
      ) : null}
      <Text style={[styles.buttonText, { color: tone }]}>{label}</Text>
    </Pressable>
  );
}

export function YouTubeImport({ videoId, dismiss, refresh, onPlayImported, onViewImported }: Props) {
  const [stage, setStage] = useState<Stage>('preview'),
    [tags, setTags] = useState<Tags>(empty);
  const [receipt, setReceipt] = useState<Receipt>(),
    [error, setError] = useState('');
  const [action, setAction] = useState(''),
    [catalog, setCatalog] = useState(false);
  const [note, setNote] = useState(''),
    [choices, setChoices] = useState<MusicCandidate[]>([]),
    [chosen, setChosen] = useState<MusicCandidate>();
  const [requested, setRequested] = useState(''),
    [loading, setLoading] = useState(true);
  const [thumbnail, setThumbnail] = useState<'maxresdefault' | 'hqdefault' | null>('maxresdefault');
  const dirty = useRef(new Set<keyof Tags>()),
    nativeSource = useRef(false),
    source = useRef(splitYouTubeTitle(''));
  const revision = useRef(0),
    busy = useRef(false),
    operations = useRef(new Map<string, string>());
  const fields = useRef<Partial<Record<keyof Tags, ComponentRef<typeof TextInput> | null>>>({});
  const { width, height } = useWindowDimensions();
  const original = youtubeWatchUrl(videoId);
  const isBusy = !!action;
  const title = tags.title || (loading ? 'Looking up video…' : 'Shared YouTube video');

  function receiveSource(rawTitle: string, artist: string, hint: string) {
    const parsed = splitYouTubeTitle(rawTitle, hint);
    source.current = parsed;
    setTags((previous) => ({
      ...previous,
      title: dirty.current.has('title') ? previous.title : parsed.title || previous.title,
      artist: dirty.current.has('artist') ? previous.artist : artist || previous.artist,
      version: dirty.current.has('version') ? previous.version : parsed.version || previous.version,
    }));
  }
  function embedInfo(raw: string, author: string) {
    if (nativeSource.current || busy.current || receipt) return;
    const match = /^(.+?)\s+[-–—]\s+(.+)$/.exec(raw);
    receiveSource(
      match?.[2] ?? raw,
      match?.[1] ?? (author.endsWith(' - Topic') ? author.slice(0, -8) : ''),
      '',
    );
  }
  useEffect(() => {
    const current = ++revision.current;
    void session
      .resolveSharedMusic(original)
      .then((result) => {
        if (revision.current !== current) return;
        nativeSource.current = true;
        receiveSource(result.title, result.artist, result.version);
        if (dirty.current.has('title') || dirty.current.has('artist') || dirty.current.has('version'))
          return;
        setChoices(result.items.filter((c) => c.kind === 'track'));
        setNote(
          result.status === 'catalog_unavailable'
            ? 'The recording catalog is temporarily unavailable.'
            : result.status === 'ambiguous'
              ? 'Choose the artist and version you heard.'
              : result.status === 'identified'
                ? 'Confirm the artist and version to request this recording.'
                : result.items.length
                  ? ''
                  : 'No matching catalog recording.',
        );
      })
      .catch(() => {
        if (revision.current === current) setNote('The recording catalog is temporarily unavailable.');
      })
      .finally(() => {
        if (revision.current === current) setLoading(false);
      });
    return () => {
      ++revision.current;
    };
  }, [original]);

  function change(key: keyof Tags, value: string) {
    dirty.current.add(key);
    setTags((previous) => ({ ...previous, [key]: value }));
    if (key === 'title' || key === 'artist' || key === 'version') {
      setChoices([]);
      setChosen(undefined);
      setNote('Search the catalog for your edited recording.');
    }
  }
  async function run(label: string, work: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setAction(label);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The action could not be completed.');
    } finally {
      busy.current = false;
      setAction('');
    }
  }
  const save = () =>
    run('import', async () => {
      Keyboard.dismiss();
      ++revision.current;
      setLoading(false);
      const titleTag = youtubeTitleTag(tags.title, tags.version, source.current),
        artist = tags.artist.trim(),
        album = tags.album.trim();
      const operationId = uuid.v5(
        JSON.stringify([videoId, titleTag, artist, album]),
        '1167e5d6-9fd8-4720-8a45-81bf99527c25',
      );
      const result = await session.importYouTubeAudio({
        operationId,
        url: original,
        title: titleTag,
        artist,
        album,
      });
      libraryImportCompleted();
      setReceipt(result);
      setStage('receipt');
      refresh();
      if (!titleTag || !artist) {
        void session
          .requestCatalog('/tracks/' + result.trackId)
          .then((raw) => {
            const track = raw as { id?: string; title?: string; artist?: string; album?: string };
            if (track?.id !== result.trackId) return;
            const label = splitYouTubeTitle(track.title ?? '');
            setTags((previous) => ({
              ...previous,
              title: previous.title || label.title,
              version: previous.version || label.version,
              artist: previous.artist || track.artist || '',
              album: previous.album || track.album || '',
            }));
          })
          .catch(() => {
            /* The import receipt remains usable when catalog enrichment is unavailable. */
          });
      }
    });
  function review() {
    setError('');
    setStage('details');
  }
  function back() {
    if (isBusy) return;
    Keyboard.dismiss();
    setError('');
    if (stage === 'details') setStage('preview');
    else dismiss();
  }
  const search = () =>
    run('search', async () => {
      ++revision.current;
      setLoading(false);
      setChosen(undefined);
      setChoices([]);
      const result = await session.searchMusicRequests(
        'quarry',
        'track',
        [tags.artist, tags.title, tags.version].filter(Boolean).join(' ').slice(0, 160),
      );
      const tracks = result.items.filter((c) => c.kind === 'track');
      setChoices(tracks);
      setChosen(undefined);
      setNote(tracks.length ? 'Choose a recording.' : 'No matching catalog recording.');
    });
  const request = () =>
    run('request', async () => {
      if (!chosen) return;
      let id = operations.current.get(chosen.candidateId);
      if (!id) {
        id = uuid.v4();
        operations.current.set(chosen.candidateId, id);
      }
      const item = await session.createMusicRequest(id, chosen.candidateId);
      setRequested(item.title + ' was added to Requests.');
    });
  const openSource = () => {
    void Linking.openURL(original).catch(() =>
      setError('The YouTube link could not open on this device.'),
    );
  };
  const artwork = () =>
    !thumbnail ? (
      <View style={[styles.art, styles.fallback]}>
        <Icon name="music" color={colors.muted} size={44} />
      </View>
    ) : (
      <Image
        accessibilityLabel={'YouTube thumbnail for ' + title}
        source={{ uri: 'https://i.ytimg.com/vi/' + videoId + '/' + thumbnail + '.jpg' }}
        resizeMode="cover"
        onError={() => setThumbnail(thumbnail === 'maxresdefault' ? 'hqdefault' : null)}
        onLoad={({ nativeEvent }) => {
          // Some uploads return YouTube's small placeholder instead of a high-resolution thumbnail.
          if (nativeEvent.source.width > 0 && nativeEvent.source.width <= 120)
            setThumbnail(thumbnail === 'maxresdefault' ? 'hqdefault' : null);
        }}
        style={styles.art}
      />
    );
  const nav = (icon: IconName, label: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isBusy}
      hitSlop={6}
      onPress={back}
      style={styles.nav}
    >
      <Icon name={icon} color={colors.text} size={24} />
    </Pressable>
  );
  const reviewKey = (key: keyof Tags) => (
    <Pressable
      key={key}
      accessible={false}
      disabled={isBusy}
      onPress={() => fields.current[key]?.focus()}
      style={styles.editRow}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.editLabel}>{fieldNames[key]}</Text>
        <TextInput
          ref={(node) => {
            fields.current[key] = node;
          }}
          accessibilityLabel={fieldNames[key]}
          editable={!isBusy}
          value={tags[key]}
          onChangeText={(value) => change(key, value.replace(/[\r\n]+/g, ' '))}
          placeholder={fieldHints[key]}
          maxLength={200}
          returnKeyType="done"
          multiline={key === 'title'}
          scrollEnabled={key !== 'title'}
          submitBehavior="blurAndSubmit"
          autoCorrect={false}
          selectTextOnFocus
          underlineColorAndroid="transparent"
          placeholderTextColor="#918b90"
          selectionColor={colors.accent}
          style={styles.editInput}
        />
      </View>
      <Icon name="chevron" color={colors.text} size={18} />
    </Pressable>
  );
  return (
    <GlassSheet dark accessibilityLabel="Dismiss YouTube import" dismissDisabled={isBusy} onRequestClose={dismiss} onBack={back}>
          <View style={styles.frame}>
            <View style={styles.header}>
              {nav(
                stage === 'details' ? 'close' : 'back',
                stage === 'details' ? 'Back to preview' : 'Close import',
              )}
              {stage !== 'receipt' && (
                <Text accessibilityRole="header" style={styles.headerText}>
                  {stage === 'preview' ? 'Import from YouTube' : 'Review song details'}
                </Text>
              )}
            </View>
            <SheetScrollView
              key={stage}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.content, stage === 'receipt' && styles.receiptContent]}
            >
              {stage === 'preview' ? (
                <>
                  <View style={styles.preview}>
                    <YouTubePreview videoId={videoId} onSource={embedInfo} />
                  </View>
                  <View style={styles.identity}>
                    <Text style={styles.song}>{title}</Text>
                    {!!tags.artist && <Text style={styles.artist}>{tags.artist}</Text>}
                    {!!tags.version && <Text style={styles.version}>{tags.version}</Text>}
                  </View>
                  <View style={styles.metaHeader}>
                    <Text style={styles.metaHeading}>Song details</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Edit details"
                      onPress={review}
                      style={styles.editAction}
                    >
                      <Text style={styles.editLink}>Edit details</Text>
                    </Pressable>
                  </View>
                  {(['title', 'artist', 'album'] as const).map((key) => (
                    <View key={key} style={styles.metaRow}>
                      <Text style={styles.metaKey}>{key === 'album' ? 'Album' : fieldNames[key]}</Text>
                      <Text style={[styles.metaValue, !tags[key] && { fontStyle: 'italic' }]}>
                        {tags[key] || 'Unspecified'}
                      </Text>
                    </View>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Catalog request options"
                    accessibilityState={{ expanded: catalog }}
                    onPress={() => setCatalog(!catalog)}
                    style={styles.aux}
                  >
                    <Text style={styles.auxText}>Catalog request options</Text>
                    <Icon name={catalog ? 'down' : 'chevron'} size={15} color={colors.muted} />
                  </Pressable>
                  {catalog && (
                    <View style={styles.catalog}>
                      <Text style={styles.help}>
                        {requested ||
                          note ||
                          (loading ? 'Looking up recordings…' : 'Choose a recording.')}
                      </Text>
                      {!requested && (
                        <>
                          <Button
                            label="Search recordings"
                            disabled={isBusy || !tags.title}
                            onPress={() => void search()}
                          />
                          {choices.map((c) => (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ selected: chosen?.candidateId === c.candidateId }}
                              key={c.candidateId}
                              onPress={() => setChosen(c)}
                              style={styles.candidate}
                            >
                              <Text style={styles.metaValue}>{recordingChoiceLabel(c)}</Text>
                            </Pressable>
                          ))}
                          {chosen && (
                            <Text style={styles.help}>
                              Selected recording · {recordingChoiceLabel(chosen)}
                            </Text>
                          )}
                          <Button
                            label="Request catalog recording"
                            disabled={isBusy || !chosen}
                            onPress={() => void request()}
                          />
                        </>
                      )}
                      <Button label="Open on YouTube" onPress={openSource} />
                    </View>
                  )}
                </>
              ) : stage === 'details' ? (
                <>
                  <View style={styles.source}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Preview shared video"
                      onPress={back}
                      style={styles.smallArtwork}
                    >
                      {artwork()}
                      <View style={styles.playDisc}>
                        <Icon name="play" size={20} color={colors.text} />
                      </View>
                    </Pressable>
                    <View style={styles.sourceLabel}>
                      <View style={styles.youtubeMark}>
                        <Icon name="play" size={13} color={colors.background} />
                      </View>
                      <Text style={styles.sourceText}>Shared from YouTube</Text>
                    </View>
                  </View>
                  {(['title', 'artist', 'version', 'album'] as const).map(reviewKey)}
                  <Text style={styles.help}>These details will appear in your library.</Text>
                </>
              ) : (
                <>
                  <View style={styles.tick}>
                    <Icon name="check" color={colors.background} size={26} />
                  </View>
                  <Text accessibilityRole="header" style={styles.successTitle}>
                    Added to your library
                  </Text>
                  <View
                    style={[
                      styles.receiptArt,
                      {
                        width: Math.max(120, Math.min(360, width * 0.74, height * 0.37)),
                        aspectRatio: 1,
                      },
                    ]}
                  >
                    {artwork()}
                  </View>
                  <Text style={[styles.song, styles.center]}>{title}</Text>
                  {!!tags.artist && <Text style={[styles.artist, styles.center]}>{tags.artist}</Text>}
                  {!!tags.version && <Text style={[styles.version, styles.center]}>{tags.version}</Text>}
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel="Open source on YouTube"
                    onPress={openSource}
                    style={styles.credit}
                  >
                    <Text style={styles.help}>
                      From <Text style={styles.underlined}>YouTube</Text>
                    </Text>
                  </Pressable>
                </>
              )}
            </SheetScrollView>
            <View style={styles.footer}>
              {!!error && (
                <Text accessibilityLiveRegion="polite" style={styles.error}>
                  {error}
                </Text>
              )}
              {stage === 'preview' ? (
                <>
                  <Button label="Import audio" primary onPress={review} />
                  <Text style={styles.footnote}>Keep the original audio quality.</Text>
                </>
              ) : stage === 'details' ? (
                <Button
                  label={action === 'import' ? 'Importing audio…' : 'Import this YouTube audio'}
                  primary
                  busy={isBusy}
                  onPress={() => void save()}
                />
              ) : (
                receipt && (
                  <>
                    <Button
                      label="Play song"
                      primary
                      icon="play"
                      busy={action === 'play'}
                      disabled={isBusy || !onPlayImported}
                      onPress={() =>
                        void run('play', async () => {
                          await onPlayImported!(receipt.trackId, receipt.assetId);
                          dismiss();
                        })
                      }
                    />
                    <Button
                      label="View in library"
                      busy={action === 'view'}
                      disabled={isBusy || !onViewImported}
                      onPress={() =>
                        void run('view', async () => {
                          await onViewImported!(receipt.trackId);
                          dismiss();
                        })
                      }
                    />
                  </>
                )
              )}
            </View>
          </View>
    </GlassSheet>
  );
}
const styles = StyleSheet.create({
  frame: { width: '100%', maxWidth: 630, alignSelf: 'center', flexShrink: 1 },
  header: { paddingHorizontal: 12, minHeight: 65, gap: 13, alignItems: 'center', flexDirection: 'row' },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerText: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
    flexShrink: 1,
    letterSpacing: -0.55,
  },
  content: { paddingHorizontal: 18, paddingBottom: 12 },
  preview: {
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.rule,
    overflow: 'hidden',
  },
  identity: { paddingTop: 20, paddingBottom: 21, gap: 5 },
  song: { fontSize: 29, fontWeight: '800', letterSpacing: -1, color: colors.text },
  artist: { fontSize: 21, fontWeight: '500', color: colors.text },
  version: { fontSize: 16, color: colors.muted },
  metaHeader: {
    minHeight: 47,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.rule,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metaHeading: { fontSize: 18, color: colors.text, fontWeight: '700' },
  editAction: { paddingVertical: 12, paddingLeft: 10 },
  editLink: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  metaRow: {
    minHeight: 41,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.rule,
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaKey: { width: '30%', fontSize: 16, color: colors.muted },
  metaValue: { flex: 1, fontSize: 16, color: colors.text },
  aux: { alignSelf: 'flex-start', minHeight: 40, alignItems: 'center', flexDirection: 'row', gap: 5 },
  auxText: { fontSize: 13, color: colors.muted },
  catalog: { gap: 6, paddingBottom: 6 },
  candidate: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.rule,
  },
  footer: { paddingHorizontal: 18, paddingTop: 7, paddingBottom: 12, gap: 4 },
  button: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  primary: { minHeight: 54, borderRadius: 16, backgroundColor: colors.accent },
  buttonText: { fontSize: 20, fontWeight: '700' },
  footnote: { textAlign: 'center', fontSize: 14, color: colors.muted, paddingTop: 5 },
  source: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    paddingBottom: 23,
    marginBottom: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.rule,
  },
  smallArtwork: {
    width: '57%',
    aspectRatio: 1.55,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#221f24',
  },
  art: { width: '100%', height: '100%' },
  fallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#221f24' },
  playDisc: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#101015bc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceLabel: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  youtubeMark: {
    width: 25,
    height: 17,
    borderRadius: 5,
    backgroundColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceText: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  editRow: {
    minHeight: 75,
    paddingVertical: 9,
    paddingHorizontal: 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.rule,
  },
  editLabel: { fontSize: 15, color: colors.muted },
  editInput: {
    fontSize: 21,
    fontWeight: '600',
    color: colors.text,
    paddingVertical: 3,
    paddingHorizontal: 0,
    minHeight: 36,
  },
  help: { fontSize: 15, color: colors.muted, marginTop: 12 },
  receiptContent: { alignItems: 'center', gap: 5 },
  tick: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    fontSize: 31,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'center',
    letterSpacing: -0.8,
    marginTop: 7,
  },
  receiptArt: { backgroundColor: '#221f24', marginTop: 19, marginBottom: 14, overflow: 'hidden' },
  center: { textAlign: 'center' },
  credit: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  underlined: { color: colors.text, textDecorationLine: 'underline' },
  error: { color: colors.error, fontSize: 15, paddingVertical: 4 },
});
