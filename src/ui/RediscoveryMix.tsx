import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { FlatList } from './DockScroll';
import type {
  PlayableDiscoveryTrack,
  RediscoveryMix as Mix,
} from '../session/discovery-wire';
import {
  ActionButton,
  Artwork,
  CollectionLink,
  IconButton,
  Label,
  Notice,
  Title,
} from './components';
import { MotionPressable } from './Motion';
import { SkeletonBlock, SkeletonGroup } from './LoadingSkeleton';
import {
  historyDate,
  historyLabel,
  rediscoveryTitle,
} from './spotify-history-label';
import { useCadenceTheme } from './theme';
import type { MusicQueue } from '../playback/music-continuation';

export interface RediscoveryApi {
  discoveryRediscovery(): Promise<Mix>;
}
interface Props {
  api: RediscoveryApi;
  play: (
    queue: MusicQueue<PlayableDiscoveryTrack>,
    active: () => boolean,
    shuffle?: boolean,
  ) => Promise<void>;
  onBack(): void;
  onReview?: () => void;
}
export function RediscoveryMix({ api, play, onBack, onReview }: Props) {
  const { colors } = useCadenceTheme();
  const [mix, setMix] = useState<Mix>(),
    [generation, reload] = useState(0),
    [error, setError] = useState(false);
  const [starting, setStarting] = useState(false),
    [playError, setPlayError] = useState(false);
  const alive = useRef(false),
    preparing = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    setError(false);
    setMix(undefined);
    void api
      .discoveryRediscovery()
      .then((value) => {
        if (current) setMix(value);
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [api, generation]);
  async function start(index: number, shuffle: boolean) {
    if (!mix?.items.length || preparing.current) return;
    preparing.current = true;
    setStarting(true);
    setPlayError(false);
    try {
      await play({ items: mix.items, index }, () => alive.current, shuffle);
    } catch {
      if (alive.current) setPlayError(true);
    } finally {
      preparing.current = false;
      if (alive.current) setStarting(false);
    }
  }
  return (
    <FlatList
      data={mix?.items ?? []}
      keyExtractor={(item) => item.trackId}
      contentContainerStyle={styles.content}
      ListHeaderComponent={
        <View style={styles.header}>
          <View style={styles.heading}>
            <IconButton name="back" label="Go back" onPress={onBack} />
            <Title style={styles.title}>{rediscoveryTitle}</Title>
          </View>
          {mix?.cutoffDate && (
            <Label tone="secondary">
              From your Spotify history. Last played before{' '}
              {historyDate(mix.cutoffDate + 'T00:00:00Z')}.
            </Label>
          )}
          {!!mix?.items.length && (
            <View style={styles.actions}>
              <ActionButton
                icon="play"
                label="Play mix"
                busy={starting}
                onPress={() => void start(0, false)}
              />
              <ActionButton
                secondary
                icon="shuffle"
                label="Shuffle mix"
                disabled={starting}
                onPress={() => void start(0, true)}
              />
            </View>
          )}
          {onReview && (
            <CollectionLink
              icon="search"
              title="Review missing rediscoveries"
              detail="Find recordings to add to Cadence"
              onPress={onReview}
            />
          )}
          {playError && (
            <Notice message="The mix couldn’t start. Try playing it again." />
          )}
        </View>
      }
      ListEmptyComponent={
        error ? (
          <Notice
            message="Your rediscovery mix couldn’t load."
            actionLabel="Retry"
            action={() => reload((n) => n + 1)}
          />
        ) : mix ? (
          <Label tone="secondary">
            {mix.coverageEnd
              ? 'No songs from this listening period are playable in Cadence yet.'
              : 'Import your Spotify extended listening history to build this mix.'}
          </Label>
        ) : (
          <SkeletonGroup label="Loading your rediscovery mix">
            <SkeletonBlock style={styles.skeleton} />
            <SkeletonBlock style={styles.skeleton} />
          </SkeletonGroup>
        )
      }
      renderItem={({ item, index }) => (
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel={'Play ' + item.title + ', ' + item.artist}
          disabled={starting}
          onPress={() => void start(index, false)}
          style={[styles.track, { borderBottomColor: colors.border }]}
        >
          <Artwork
            entityId={item.trackId}
            title={item.title}
            size={54}
            release={
              item.album
                ? { artist: item.artist, title: item.album }
                : undefined
            }
          />
          <View style={styles.copy}>
            <Label numberOfLines={2} style={styles.trackTitle}>
              {item.title}
            </Label>
            <Label tone="secondary">{item.artist}</Label>
            <Label tone="secondary" style={styles.meta}>
              {historyLabel(item.historyPlays, item.historyMinutes)} · Last
              played {historyDate(item.lastPlayedAt)}
            </Label>
          </View>
        </MotionPressable>
      )}
    />
  );
}
const styles = StyleSheet.create({
  content: { padding: 16, width: '100%', maxWidth: 800, alignSelf: 'center' },
  header: { gap: 14, marginBottom: 12 },
  heading: { flexDirection: 'row', gap: 7, alignItems: 'center' },
  title: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, minWidth: 0 },
  trackTitle: { fontWeight: '700' },
  meta: { fontSize: 13 },
  skeleton: { height: 66, borderRadius: 8, marginBottom: 8 },
});
