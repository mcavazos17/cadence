import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, TextInput, View } from 'react-native';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { requireOptionalNativeModule, uuid } from 'expo';
import { session } from '../session/native';
import { libraryImportCompleted } from '../library/native';
import { youtubeVideoId } from '../music-requests/youtube';
import { YouTubeImport, type ImportedActions } from './YouTubeImport';
import { ActionButton, Label, Notice, Title } from './components';
import { useCadenceTheme } from './theme';

type SharedItem = { id: string; text?: string | null; mime: string; name?: string | null };
type NativeShare = {
  peek(): Promise<SharedItem | null>;
  dismiss(id: string): Promise<void>;
  upload(id: string, url: string, token: string): Promise<{ status: number; body: string }>;
  addListener(event: 'onShareChanged', callback: () => void): { remove(): void };
};
const receiver = requireOptionalNativeModule<NativeShare>('CadenceShare');
const firstLink = (text?: string | null) => text?.match(/https:\/\/[^\s<>"\]]+/i)?.[0] ?? '';

interface Props extends ImportedActions {
  scope: string;
  refresh(): void;
  manualVideoUrl?: string;
  onCloseManual?(): void;
}

export function SharedMusic({ scope, refresh, manualVideoUrl, onCloseManual, ...actions }: Props) {
  const [share, setShare] = useState<SharedItem | null>(null);
  useEffect(() => {
    if (!receiver || !scope) return;
    let alive = true,
      revision = 0;
    const read = async () => {
      const latest = ++revision;
      const next = await receiver.peek().catch(() => null);
      if (alive && latest === revision) setShare(next);
    };
    const listener = receiver.addListener('onShareChanged', read);
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    void read();
    return () => {
      alive = false;
      listener.remove();
      foreground.remove();
    };
  }, [scope]);
  if (!scope) return null;
  if (share && receiver) {
    const dismiss = () => {
      void receiver.dismiss(share.id);
    };
    const id = youtubeVideoId(firstLink(share.text));
    if (id)
      return (
        <YouTubeImport
          key={scope + share.id}
          videoId={id}
          dismiss={dismiss}
          refresh={refresh}
          {...actions}
        />
      );
    return (
      <ReviewOriginal
        key={scope + share.id}
        item={share}
        dismiss={dismiss}
        refresh={refresh}
        {...actions}
      />
    );
  }
  const id = manualVideoUrl && youtubeVideoId(manualVideoUrl);
  return id && onCloseManual ? (
    <YouTubeImport
      key={scope + id}
      videoId={id}
      dismiss={onCloseManual}
      refresh={refresh}
      {...actions}
    />
  ) : null;
}

function ReviewOriginal({
  item,
  dismiss,
  refresh,
  ...actions
}: ImportedActions & { item: SharedItem; dismiss(): void; refresh(): void }) {
  const { colors } = useCadenceTheme();
  const [url, setUrl] = useState(firstLink(item.text)),
    [video, setVideo] = useState('');
  const [kind, setKind] = useState<'link' | 'file' | 'download'>(item.text == null ? 'file' : 'link');
  const [title, setTitle] = useState(''),
    [artist, setArtist] = useState(''),
    [album, setAlbum] = useState('');
  const [pending, setPending] = useState(false),
    [done, setDone] = useState(false),
    [error, setError] = useState('');
  const busy = useRef(false),
    operations = useRef(new Map<string, string>());
  async function submit() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      if (kind === 'link') {
        const id = youtubeVideoId(url.trim());
        if (id) {
          setVideo(id);
          return;
        }
        const result = await session.resolveSharedMusic(url.trim());
        setTitle(result.title);
        setArtist(result.artist);
        setKind('download');
        return;
      }
      const key = JSON.stringify([url, title, artist, album]);
      const operationId = operations.current.get(key) ?? uuid.v4();
      operations.current.set(key, operationId);
      const input = { operationId, title: title.trim(), artist: artist.trim(), album: album.trim() };
      if (kind === 'file')
        await session.importSharedFile(input, (dest, token) => receiver!.upload(item.id, dest, token));
      else await session.importSharedDownload({ ...input, url: url.trim() });
      libraryImportCompleted();
      setDone(true);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The import could not be completed.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const field = (label: string, value: string, change: (v: string) => void, max = 200) => (
    <View style={styles.field}>
      <Label>{label}</Label>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={change}
        editable={!pending}
        maxLength={max}
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.input, { color: colors.text, borderColor: colors.border }]}
      />
    </View>
  );
  if (video) return <YouTubeImport videoId={video} dismiss={dismiss} refresh={refresh} {...actions} />;
  return (
    <GlassSheet accessibilityLabel="Dismiss music import" onRequestClose={dismiss} dismissDisabled={pending}>
        <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
          <Title>Add to Cadence</Title>
          {done ? (
            <>
              <Notice message="Added to your music library." />
              <ActionButton label="Done" onPress={dismiss} />
            </>
          ) : (
            <>
              {kind === 'link' ? (
                field('Music link', url, setUrl, 2048)
              ) : (
                <>
                  <Label tone="secondary">
                    {kind === 'file'
                      ? (item.name ?? 'Shared media file') +
                        (item.mime.startsWith('video/')
                          ? ' · Import original audio from video'
                          : ' · Import original audio')
                      : 'Original download from ' + new URL(url).hostname}
                  </Label>
                  {field('Song title', title, setTitle)}
                  {field('Artist', artist, setArtist)}
                  {field('Album (optional)', album, setAlbum)}
                </>
              )}
              <ActionButton
                label={kind === 'link' ? 'Review link' : 'Import original audio'}
                busy={pending}
                disabled={kind === 'link' && !url.trim()}
                onPress={() => void submit()}
              />
              {error ? <Notice error message={error} /> : null}
              <ActionButton secondary label="Cancel" disabled={pending} onPress={dismiss} />
            </>
          )}
        </SheetScrollView>
    </GlassSheet>
  );
}
const styles = StyleSheet.create({
  body: { width: '100%', maxWidth: 620, alignSelf: 'center', padding: 22, gap: 16 },
  field: { gap: 5 },
  input: { minHeight: 48, fontSize: 16, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12 },
});
