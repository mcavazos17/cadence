import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Clipboard,
  Keyboard,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { youtubeVideoId } from '../music-requests/youtube';
import type {
  RecordingReview,
  RecordingReviewApi,
  RecordingReviewCandidate,
} from '../session/liked-review';
import { ActionButton, durationLabel, IconButton, Label } from './components';
import { Icon } from './Icons';
import { CandidateImage } from './SpotifyReviewMedia';
import { useCadenceTheme } from './theme';

interface Props {
  row: RecordingReview;
  api: RecordingReviewApi;
  onBack(): void;
  onUse(id: string, candidate?: RecordingReviewCandidate): void;
  saving: boolean;
  canEdit: boolean;
  error?: string;
}
export function SpotifyReviewPicker({
  row,
  api,
  onBack,
  onUse,
  saving,
  canEdit,
  error,
}: Props) {
  const { colors } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const [query, setQuery] = useState(row.artist + ' ' + row.title);
  const [url, setUrl] = useState('');
  const [choice, setChoice] = useState<string>();
  const [results, setResults] = useState<RecordingReviewCandidate[]>([]);
  const [looking, setLooking] = useState(true),
    [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0),
    [message, setMessage] = useState('');
  const alive = useRef(false);
  const pasted = youtubeVideoId(url.trim());
  const chosen = url.trim() ? pasted : choice;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    let here = true;
    setLooking(!!query.trim());
    setFailed(false);
    setResults([]);
    if (!query.trim()) return;
    const timer = setTimeout(() => {
      void api
        .search(row.id, query.trim())
        .then((items) => {
          if (here) setResults(items);
        })
        .catch(() => {
          if (here) setFailed(true);
        })
        .finally(() => {
          if (here) setLooking(false);
        });
    }, 320);
    return () => {
      here = false;
      clearTimeout(timer);
    };
  }, [api, row.id, query, attempt]);
  function editQuery(text: string) {
    setQuery(text);
    setChoice(undefined);
    setMessage('');
  }
  async function paste() {
    try {
      const value = await Clipboard.getString();
      if (!alive.current) return;
      if (!value.trim()) {
        setMessage('Copy a YouTube video link first.');
        return;
      }
      setUrl(value);
      setMessage('');
      setChoice(undefined);
      Keyboard.dismiss();
    } catch {
      if (alive.current) setMessage('Touch and hold the link field to paste.');
    }
  }
  function externalSearch() {
    void Linking.openURL(
      'https://www.youtube.com/results?search_query=' +
        encodeURIComponent(query.trim() || row.artist + ' ' + row.title),
    ).catch(() => {
      if (alive.current)
        setMessage('YouTube could not open. Paste a video link above.');
    });
  }
  const thumbWidth =
    width >= 650
      ? 180
      : Math.max(85, Math.min(166, width * (fontScale >= 1.4 ? 0.29 : 0.4)));
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={styles.header}>
          <IconButton label="Back to review" name="back" onPress={onBack} />
          <View style={styles.copy}>
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: colors.text }]}
            >
              Choose another video
            </Text>
            <Label tone="secondary">
              {row.title} · {row.artist}
            </Label>
          </View>
        </View>
        <View style={styles.inputRow}>
          <TextInput
            accessibilityLabel="YouTube video link"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="done"
            placeholder="Paste a YouTube link"
            placeholderTextColor={colors.secondary}
            value={url}
            onChangeText={(text) => {
              setUrl(text);
              setChoice(undefined);
              setMessage('');
            }}
            style={[
              styles.input,
              styles.copy,
              {
                borderColor: colors.border,
                backgroundColor: colors.surface,
                color: colors.text,
              },
            ]}
          />
          <ActionButton label="Paste" onPress={() => void paste()} />
        </View>
        {!!url.trim() && !pasted && (
          <Label tone="error">Use a link to a single YouTube video.</Label>
        )}
        {!!pasted && (
          <Label tone="secondary">Video selected from your link.</Label>
        )}
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: colors.text }]}
        >
          Search results
        </Text>
        <View
          style={[
            styles.search,
            { borderColor: colors.border, backgroundColor: colors.surface },
          ]}
        >
          <Icon name="search" size={20} color={colors.secondary} />
          <TextInput
            accessibilityLabel="Search YouTube videos"
            value={query}
            onChangeText={editQuery}
            returnKeyType="search"
            onSubmitEditing={() => {
              Keyboard.dismiss();
              setAttempt((n) => n + 1);
            }}
            placeholder="Search YouTube"
            placeholderTextColor={colors.secondary}
            style={[styles.query, { color: colors.text }]}
          />
          {!!query && (
            <IconButton
              label="Clear search"
              name="close"
              size={19}
              onPress={() => editQuery('')}
            />
          )}
        </View>
        {looking && (
          <ActivityIndicator
            accessibilityLabel="Searching for videos"
            color={colors.accent}
          />
        )}
        {failed && (
          <>
            <Label tone="secondary">
              Video search is unavailable. Retry or search on YouTube and paste
              a link.
            </Label>
            <View style={styles.inputRow}>
              <ActionButton
                label="Retry search"
                secondary
                onPress={() => setAttempt((n) => n + 1)}
              />
              <ActionButton
                label="Open YouTube"
                secondary
                onPress={externalSearch}
              />
            </View>
          </>
        )}
        {!looking && !failed && !!query.trim() && !results.length && (
          <>
            <Label tone="secondary">No videos found.</Label>
            <ActionButton
              secondary
              label="Search on YouTube"
              onPress={externalSearch}
            />
          </>
        )}
        {results.map((item) => {
          const selected = chosen === item.videoId;
          return (
            <Pressable
              key={item.videoId}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={
                (item.title || 'YouTube video') +
                ', ' +
                (item.channel || 'YouTube')
              }
              onPress={() => {
                Keyboard.dismiss();
                setChoice(item.videoId);
                setUrl('');
                setMessage('');
              }}
              style={[styles.result, { borderBottomColor: colors.border }]}
            >
              <View style={{ width: thumbWidth }}>
                <CandidateImage candidate={item} />
              </View>
              <View style={styles.copy}>
                <Text
                  numberOfLines={3}
                  style={[styles.resultTitle, { color: colors.text }]}
                >
                  {item.title || 'YouTube video'}
                </Text>
                <Label tone="secondary" numberOfLines={2}>
                  {[
                    item.channel,
                    item.durationSeconds != null
                      ? durationLabel(item.durationSeconds)
                      : undefined,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Label>
              </View>
              <View
                style={[
                  styles.radio,
                  { borderColor: selected ? colors.accent : colors.secondary },
                ]}
              >
                {selected && (
                  <View
                    style={[styles.dot, { backgroundColor: colors.accent }]}
                  />
                )}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={[styles.footer, { borderColor: colors.border }]}>
        {!!(error || message) && (
          <Text
            accessibilityLiveRegion="polite"
            style={{ color: colors.error }}
          >
            {error || message}
          </Text>
        )}
        <ActionButton
          label="Use this video"
          disabled={!chosen || !canEdit}
          busy={saving}
          onPress={() => {
            if (chosen) {
              Keyboard.dismiss();
              onUse(
                chosen,
                results.find((r) => r.videoId === chosen),
              );
            }
          }}
        />
        <Label tone="secondary" style={styles.center}>
          {canEdit
            ? 'Preview it before approving the import.'
            : 'Music request permission is required to save a choice.'}
        </Label>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  content: {
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 13,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 23, fontWeight: '800' },
  heading: { fontSize: 22, fontWeight: '800', marginTop: 14 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  input: {
    minWidth: 130,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  search: {
    borderWidth: 1,
    borderRadius: 10,
    paddingLeft: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  query: { flex: 1, minHeight: 46, fontSize: 16 },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  resultTitle: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  radio: {
    height: 19,
    width: 19,
    borderWidth: 1.7,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 9, height: 9, borderRadius: 5 },
  footer: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 800,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  center: { textAlign: 'center' },
});
