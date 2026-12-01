import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type {
  RecordingReview,
  RecordingReviewCandidate,
} from '../session/liked-review';
import { Artwork, durationLabel } from './components';
import { Icon } from './Icons';
import { useCadenceTheme } from './theme';
import { originalReviewCover } from './spotify-review-artwork';
import { YouTubePreview } from './YouTubePreview';

export function SpotifyReviewCover({
  row,
  size,
}: {
  row: RecordingReview;
  size: number;
}) {
  const [cover, setCover] = useState<{ id: string; uri: string }>();
  useEffect(() => {
    let here = true;
    void originalReviewCover(row.id).then((uri) => {
      if (here && uri) setCover({ id: row.id, uri });
    });
    return () => {
      here = false;
    };
  }, [row.id]);
  return cover?.id === row.id ? (
    <Image
      accessible={false}
      source={{ uri: cover.uri }}
      onError={() => setCover(undefined)}
      style={{ width: size, height: size, borderRadius: 8 }}
    />
  ) : (
    <Artwork title={row.album || row.title} size={size} />
  );
}

export function CandidateImage({
  candidate,
}: {
  candidate: RecordingReviewCandidate;
}) {
  const { colors } = useCadenceTheme();
  return (
    <View style={[styles.image, { backgroundColor: colors.surface }]}>
      <Image
        accessible={false}
        resizeMode="cover"
        source={{
          uri: 'https://i.ytimg.com/vi/' + candidate.videoId + '/hqdefault.jpg',
        }}
        style={StyleSheet.absoluteFill}
      />
      {candidate.durationSeconds != null && (
        <View style={styles.duration}>
          <Text style={styles.durationText}>
            {durationLabel(candidate.durationSeconds)}
          </Text>
        </View>
      )}
    </View>
  );
}

export function ReviewVideo({
  candidate,
  onSource,
}: {
  candidate: RecordingReviewCandidate;
  onSource(title: string, author: string): void;
}) {
  const [playing, setPlaying] = useState(false);
  if (playing)
    return <YouTubePreview videoId={candidate.videoId} onSource={onSource} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={'Preview ' + (candidate.title || 'YouTube video')}
      onPress={() => setPlaying(true)}
    >
      <CandidateImage candidate={candidate} />
      <View pointerEvents="none" style={styles.playWrap}>
        <View style={styles.play}>
          <Icon name="play" color="#fff" size={27} />
        </View>
      </View>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  image: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 9,
    overflow: 'hidden',
  },
  duration: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: '#08080DDA',
  },
  durationText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  playWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  play: {
    height: 54,
    width: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#090910CB',
  },
});
