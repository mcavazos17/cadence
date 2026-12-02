import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Slider from '@react-native-community/slider';
import type { PlaybackController, PlaybackSnapshot, QueueItem } from '../contracts/playback';
import { Artwork, durationLabel, IconButton, Label, Notice, Title, terminalFace } from './components';
import { Icon } from './Icons';
import { MotionPressable, MotionScene, MotionSelection } from './Motion';
import { useCadenceTheme } from './theme';
import { PlaybackOptions } from './PlaybackOptions';
import { DEFAULT_CONTROLS } from '../playback/controls';
import { Bookmarks } from './Bookmarks';
import { ListeningDetails } from './ListeningNotes';
import type { BookmarkContext, SavedPlacesContext } from '../listening/use-spoken-progress';
import type { SpokenSelection } from '../session/spoken';
import { bookTimeline, type BookChapter } from '../listening/book-timeline';
import { SourceFacts, usePlayerSource } from './SourceFacts';
import { ArtworkAtmosphere, PlayerArtistCard } from './PlayerVisuals';
import { SavedPlaces } from './SavedPlaces';
import { GlassSheet, SheetScrollView, SheetFlatList } from './GlassSheet';
import { glassMaterial } from './glass';
import { usePlayback } from '../playback';
import { SongRail } from './SongRail';
import { CastOutputButton } from '../cast/CastOutputButton';

export type PlayerCommands = Pick<PlaybackController, 'play' | 'pause' | 'seek' | 'next' | 'previous'> & Partial<Pick<PlaybackController,
  'selectQueueItem' | 'setRate' | 'setSkipIntervals' | 'skipBackward' | 'skipForward' | 'setRepeat' | 'setShuffle' | 'setSleepTimer'>>;

type OpenCredit = (item: QueueItem, credit: 'album' | 'artist') => void;

function playerCopy(item: QueueItem) {
  const kind = item.mediaKind === 'audiobook' ? 'Audiobook' : item.mediaKind === 'podcast' ? 'Podcast' : 'Music';
  return {
    kind,
    title: item.mediaKind === 'audiobook' ? item.albumTitle || item.title : item.title,
    subtitle: item.mediaKind === 'music' ? item.artist || 'Unknown artist'
      : item.mediaKind === 'podcast' ? item.albumTitle || item.artist || 'Podcast episode' : item.artist || 'Audiobook',
    release: item.mediaKind === 'music' && item.artist && item.albumTitle ? { artist: item.artist, title: item.albumTitle } : undefined,
    coverId: item.artworkRef?.id ?? item.artworkTrackId ?? (item.mediaKind === 'music' ? item.catalogSource?.trackId ?? item.id : undefined),
  };
}

function ProgressLine({ value, identity, playing }: { value: number; identity: string; playing: boolean }) {
  const { colors, reducedMotion } = useCadenceTheme();
  const [width, setWidth] = useState(0);
  const [progress] = useState(() => new Animated.Value(value));
  const previous = useRef({ identity, value });
  useEffect(() => {
    const last = previous.current;
    previous.current = { identity, value };
    if (reducedMotion || !playing || last.identity !== identity || value < last.value || value - last.value > .03) {
      progress.setValue(value);
      return;
    }
    const tween = Animated.timing(progress, { toValue: value, duration: 180, easing: Easing.linear, useNativeDriver: true, isInteraction: false });
    tween.start();
    return () => tween.stop();
  }, [identity, playing, progress, reducedMotion, value]);
  const offset = useMemo(() => progress.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }), [progress, width]);
  return <View accessible={false} importantForAccessibility="no-hide-descendants" onLayout={e => setWidth(e.nativeEvent.layout.width)}
    style={[styles.miniProgress, {backgroundColor: colors.border}]}>
    {width > 0 && <Animated.View style={[StyleSheet.absoluteFill, {backgroundColor: colors.accent, transform: [{translateX: offset}]}]} />}
  </View>;
}

function PlaybackSlider({ style, song, ...props }: React.ComponentProps<typeof Slider> & {
  song?: { id: string; playing: boolean; rate?: number; straight?: boolean };
}) {
  const { colors } = useCadenceTheme();
  const trackColor = props.disabled ? colors.border : colors.secondary;
  // Android's native inactive-track drawable applies opacity even to an opaque tint.
  // Draw its rail behind the native thumb, progress, touch and accessibility control.
  return <View style={style}>
    {song ? <SongRail key={song.id} seconds={props.value ?? 0} duration={props.disabled ? 0 : props.maximumValue ?? 0}
      running={song.playing} rate={song.rate} straight={song.straight} /> : Platform.OS === 'android' && <View pointerEvents="none" accessible={false} importantForAccessibility="no"
      style={[styles.androidSeekRail, { backgroundColor: trackColor }]} />}
    <Slider {...props} style={styles.slider} minimumTrackTintColor={song ? 'transparent' : props.minimumTrackTintColor}
      thumbTintColor={song ? 'transparent' : props.thumbTintColor}
      maximumTrackTintColor={song || Platform.OS === 'android' ? 'transparent' : trackColor} />
  </View>;
}

function MiniTimeline({ snapshot, onSeek }: { snapshot: PlaybackSnapshot; onSeek: PlayerCommands['seek'] }) {
  const { colors } = useCadenceTheme();
  const [drag, setDrag] = useState<number>();
  const duration = Number.isFinite(snapshot.durationSeconds) ? Math.max(0, snapshot.durationSeconds) : 0;
  const position = Math.min(duration, Math.max(0, snapshot.positionSeconds || 0));
  return <View style={styles.wideTimeline}>
    <PlaybackSlider style={styles.miniSlider} minimumValue={0} maximumValue={duration || 1} value={drag ?? position}
      song={snapshot.queue[snapshot.index]?.mediaKind === 'music' ? { id: snapshot.queue[snapshot.index]!.id, playing: drag === undefined && snapshot.status === 'playing', rate: snapshot.controls?.rate } : undefined}
      accessibilityLabel="Playback position" disabled={!duration} step={1} minimumTrackTintColor={colors.accent}
      thumbTintColor={colors.text} onSlidingStart={setDrag} onValueChange={setDrag}
      onSlidingComplete={value => { void onSeek(value).finally(() => setDrag(undefined)); }} />
    <Label tone="secondary" numberOfLines={1} style={styles.time}>{durationLabel(drag ?? position)} / {durationLabel(duration)}</Label>
  </View>;
}

export function LiveMiniPlayer(props: Omit<React.ComponentProps<typeof MiniPlayer>, 'snapshot'>) {
  return <MiniPlayer {...props} snapshot={usePlayback()} />;
}

export const MiniPlayer = memo(function MiniPlayer({ snapshot, commands, onExpand, expanded = false }: {
  snapshot: PlaybackSnapshot; commands: PlayerCommands; onExpand: () => void; expanded?: boolean;
}) {
  const { colors, appearance } = useCadenceTheme();
  const glass = glassMaterial(colors, appearance);
  const item = snapshot.queue[snapshot.index];
  if (!item) return null;
  const copy = playerCopy(item);
  const busy = snapshot.status === 'loading' || snapshot.status === 'buffering';
  const playing = snapshot.status === 'playing';
  const ratio = snapshot.durationSeconds > 0 && Number.isFinite(snapshot.positionSeconds)
    ? Math.max(0, Math.min(1, snapshot.positionSeconds / snapshot.durationSeconds)) : 0;
  const identity = item.mediaKind + ':' + item.id;
  const spoken = item.mediaKind !== 'music';
  const controls = snapshot.controls ?? DEFAULT_CONTROLS;
  const skipBack = () => void (commands.skipBackward ? commands.skipBackward() : commands.seek(Math.max(0, snapshot.positionSeconds - controls.skipBackwardSeconds)));
  const skipAhead = () => void (commands.skipForward ? commands.skipForward() : commands.seek(snapshot.positionSeconds + controls.skipForwardSeconds));
  const miniTitle = item.mediaKind === 'audiobook' && item.albumTitle && item.title !== item.albumTitle ? item.title + ' · ' + item.albumTitle : copy.title;
  const progress = spoken ? <ProgressLine identity={identity} value={ratio} playing={playing} /> :
    <View style={styles.compactSongRail}><SongRail key={identity} compact seconds={snapshot.positionSeconds}
      duration={snapshot.durationSeconds} running={playing} rate={controls.rate} /></View>;
  return <View style={[styles.mini, expanded && styles.wideMini, { borderColor: glass.edge, borderTopColor: glass.highlight, backgroundColor: glass.surface }]}>
    <View style={styles.miniBody}>
      <MotionPressable pressScale={.985} accessibilityRole="button" accessibilityLabel={`Open player. ${item.title}${item.artist ? `, ${item.artist}` : ''}`} onPress={onExpand} style={styles.miniOpen}>
        <MotionScene variant="artwork" destination={identity}><Artwork mediaKind={item.mediaKind} title={copy.title} uri={item.artworkUri} size={44} release={copy.release} kind={item.artworkRef?.kind} entityId={copy.coverId} albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId} /></MotionScene>
        <MotionScene destination={identity} style={styles.miniCopy}>
          <Label numberOfLines={1} style={styles.miniTitle}>{miniTitle}</Label>
          <Label tone="secondary" numberOfLines={1} style={styles.miniSubtitle}>{busy ? 'Connecting to audio…' : copy.subtitle}</Label>
        </MotionScene>
      </MotionPressable>
      {expanded && (spoken ? <MotionPressable accessibilityRole="button" accessibilityLabel={`Skip backward ${controls.skipBackwardSeconds} seconds`} onPress={skipBack} style={styles.miniTransport}><Label style={styles.skipLabel}>−{controls.skipBackwardSeconds}s</Label></MotionPressable>
        : <IconButton name="previous" label="Previous track" onPress={() => void commands.previous()} disabled={snapshot.index <= 0 && snapshot.positionSeconds < 3 && !controls.shuffle && controls.repeat !== 'all'} />)}
      {busy ? <View style={styles.busyControl}><ActivityIndicator color={colors.accent} accessibilityLabel="Loading audio" /></View>
        : <MotionPressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'} onPress={() => void (playing ? commands.pause() : commands.play())}
          style={styles.miniTransport}><Icon name={playing ? 'pause' : 'play'} color={colors.text} size={24} /></MotionPressable>}
      {expanded && spoken ? <MotionPressable accessibilityRole="button" accessibilityLabel={`Skip forward ${controls.skipForwardSeconds} seconds`} onPress={skipAhead} style={styles.miniTransport}><Label style={styles.skipLabel}>+{controls.skipForwardSeconds}s</Label></MotionPressable>
        : <IconButton name="next" label="Next track" onPress={() => void commands.next()} disabled={snapshot.index + 1 >= snapshot.queue.length && !controls.shuffle && controls.repeat !== 'all'} />}
      {expanded && <MiniTimeline key={identity} snapshot={snapshot} onSeek={value => commands.seek(value)} />}
    </View>
    {!expanded && progress}
  </View>;
});

export function PlayerPanel({ snapshot, commands, onCredit, onDownload, onSave, onClose, onQueue, expanded = false, chapter, book, onMarkComplete, bookmarks, savedPlaces }: {
  snapshot: PlaybackSnapshot; commands: PlayerCommands; onClose?: () => void; onQueue: () => void; expanded?: boolean;
  chapter?: { title: string; endSeconds: number }; book?: SpokenSelection; onMarkComplete?: () => Promise<void>;
  bookmarks?: BookmarkContext; savedPlaces?: SavedPlacesContext; onCredit?: OpenCredit; onDownload?: (id: string) => void; onSave?: (id: string) => void;
}) {
  const { colors, appearance } = useCadenceTheme();
  const glass = glassMaterial(colors, appearance);
  const [width, setWidth] = useState(320);
  const { fontScale, height } = useWindowDimensions();
  const [seeking, setSeeking] = useState(false);
  const [seekValue, setSeekValue] = useState(0);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [chapterError, setChapterError] = useState(false);
  const timeline = useMemo(() => bookTimeline(book), [book]);
  const item = snapshot.queue[snapshot.index];
  const source = usePlayerSource(item);
  const artKey = JSON.stringify([source.scope, item?.mediaKind, item?.id, item?.artworkUri, item?.artworkRef]);
  const [backdrop, setBackdrop] = useState<{ key: string; uri: string }>();
  const onCover = useCallback((uri?: string) => setBackdrop(uri ? { key: artKey, uri } : undefined), [artKey]);
  const controls = snapshot.controls ?? DEFAULT_CONTROLS;
  const busy = snapshot.status === 'loading' || snapshot.status === 'buffering';
  const duration = Number.isFinite(snapshot.durationSeconds) ? Math.max(0, snapshot.durationSeconds) : 0;
  const position = Number.isFinite(snapshot.positionSeconds) ? Math.max(0, Math.min(duration || snapshot.positionSeconds, snapshot.positionSeconds)) : 0;
  if (!item) return <View style={styles.player}>{onClose && <View style={styles.playerHeader}><IconButton name="down" label="Close player" onPress={onClose} /></View>}
    <View style={styles.noPlayer}><Icon name="music" size={40} color={colors.secondary} /><Title style={styles.noPlayerTitle}>Nothing playing</Title><Label tone="secondary" style={styles.centered}>Choose something from your library to start listening.</Label></View></View>;
  const isBook = item.mediaKind === 'audiobook', music = item.mediaKind === 'music';
  const shuffled = music && controls.shuffle;
  const queuedPreview = shuffled
    ? snapshot.queue.slice(0, 4).map((entry, index) => ({ entry, index })).filter(row => row.index !== snapshot.index).slice(0, 3)
    : snapshot.queue.slice(snapshot.index + 1, snapshot.index + 4).map((entry, offset) => ({ entry, index: snapshot.index + offset + 1 }));
  const copy = playerCopy(item), chapters = timeline.chapters;
  const sectionName = timeline.hasChapterMarks ? 'Chapter' : 'Part';
  const chapterIndex = chapters.findLastIndex(c => c.partId === item.id && position >= c.start);
  const currentChapter = chapters[chapterIndex];
  const start = currentChapter?.start ?? 0;
  const end = currentChapter?.end ?? duration;
  const displayPosition = seeking ? seekValue : position;
  const offset = timeline.offsets.get(item.id);
  const elapsedBook = offset === undefined ? undefined : offset + displayPosition;
  const openChapter = async (selected: BookChapter) => {
    setChapterError(false);
    try {
      if (selected.partId === item.id) { await commands.seek(selected.start); await commands.play(); }
      else if (bookmarks) await bookmarks.jump(selected.partId, selected.start * 1000);
      else {
        const index = snapshot.queue.findIndex(entry => entry.id === selected.partId);
        if (index < 0 || !commands.selectQueueItem) throw Error();
        await commands.selectQueueItem(index, selected.partId);
        if (selected.start) await commands.seek(selected.start);
      }
      setChaptersOpen(false);
    } catch { setChapterError(true); }
  };
  const chapterRow = (entry: BookChapter, index: number) => <MotionPressable key={entry.partId + ':' + entry.start}
    accessibilityRole="button" accessibilityLabel={`Play ${sectionName.toLowerCase()} ${index + 1}, ${entry.title}`}
    disabled={!entry.available} accessibilityState={{ selected: index === chapterIndex, disabled: !entry.available }}
    onPress={() => void openChapter(entry)} style={[styles.deskRow, { borderColor: colors.border, backgroundColor: index === chapterIndex ? colors.soft : 'transparent' }]}>
    <Label tone={index === chapterIndex ? 'accent' : 'secondary'} style={styles.ordinal}>{index + 1}</Label>
    <Label tone={index === chapterIndex ? 'accent' : 'primary'} style={styles.deskRowTitle}>{entry.title}</Label>
    <Label tone="secondary" style={styles.time}>{!entry.available ? 'Unavailable' : entry.end === undefined ? '' : durationLabel(entry.end - entry.start)}</Label>
  </MotionPressable>;
  const previewStart = Math.max(0, Math.min(chapterIndex - 1, chapters.length - 4));
  const artSize = Math.max(90, Math.min(isBook ? 175 : expanded ? 300 : 360, height * .35, width * (isBook ? .37 : .74)));
  const cover = <MotionScene variant="artwork" destination={item.mediaKind + ':' + item.id}><Artwork mediaKind={item.mediaKind} uri={item.artworkUri} release={copy.release}
    kind={isBook && book?.entity?.kind === 'books' ? 'books' : item.artworkRef?.kind}
    entityId={isBook && book?.entity?.kind === 'books' ? book.entity.id : copy.coverId}
    albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId} title={copy.title} size={artSize}
    style={isBook ? { height: artSize * 1.26 } : [styles.heroArt, music && { height: Math.round(artSize * .86) }]} onDisplay={onCover} /></MotionScene>;
  const identity = <><Title style={styles.trackTitle}>{copy.title}</Title><Label style={styles.artist}>{copy.subtitle}</Label></>;

  return <View style={[styles.player, { backgroundColor: colors.background }]} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {backdrop?.key === artKey && <ArtworkAtmosphere uri={backdrop.uri} />}
    <View style={styles.playerHeader}>
      {onClose ? <IconButton name="down" label="Close player" onPress={onClose} /> : null}
      <View style={styles.headerSpace} /><CastOutputButton />
      <PlaybackOptions snapshot={snapshot} commands={commands} chapter={chapter}
        trigger={open => <IconButton name="more" label="Playback settings" onPress={open} />} />
    </View>
    <SheetScrollView contentContainerStyle={styles.playerScroll} showsVerticalScrollIndicator={false}>
      <View style={[styles.hero, !isBook && styles.musicHero, fontScale >= 1.45 && styles.largeHero]}>{cover}
        {isBook && <View style={[styles.bookIdentity, fontScale >= 1.45 && styles.stackedBookIdentity]}><Title style={styles.bookTitle}>{copy.title}</Title>
          <Label>{copy.subtitle}</Label>{book?.collectionNarrator && <Label tone="secondary" style={styles.album}>Narrated by {book.collectionNarrator}</Label>}
          <View style={[styles.chapterHead, { borderColor: colors.border }]}>
            {chapterIndex >= 0 && <Label tone="secondary" style={styles.time}>{sectionName} {chapterIndex + 1} of {chapters.length}</Label>}
            <Label style={styles.chapterTitle}>{currentChapter?.title || chapter?.title || item.title}</Label>
          </View></View>}
      </View>
      {!isBook && (
      <MotionScene destination={item.id} style={styles.titleRow}>
        {music && item.artist && onCredit ? <MotionPressable accessibilityRole="button" accessibilityLabel={`View artist ${item.artist}`} accessibilityHint={copy.title}
          style={styles.trackIdentity} onPress={() => onCredit(item, 'artist')}>{identity}</MotionPressable> : <View style={styles.trackIdentity}>{identity}</View>}
        {onSave && music && <IconButton name="heart" label={`Save ${item.title}`} onPress={() => onSave(item.id)} />}
      </MotionScene>)}
      <View style={styles.timeline}>
        {isBook && <Label style={styles.time}>{sectionName} · {durationLabel(Math.max(0, displayPosition - start))} / {durationLabel(Math.max(0, end - start))}</Label>}
        <PlaybackSlider
          song={music ? { id: item.id, playing: !seeking && snapshot.status === 'playing', rate: controls.rate, straight: true } : undefined}
          style={styles.slider} minimumValue={start} maximumValue={Math.max(start + 1, end)} step={1}
          value={Math.max(start, Math.min(end, displayPosition))} disabled={end <= start || snapshot.status === 'loading'}
          minimumTrackTintColor={colors.accent} thumbTintColor={colors.accent}
          accessibilityLabel="Playback position" accessibilityValue={{ min: start, max: Math.max(start + 1, end), now: Math.max(start, Math.min(end, displayPosition)), text: `${durationLabel(Math.max(0, displayPosition - start))} of ${end > start ? durationLabel(end - start) : 'unknown duration'}` }}
          onSlidingStart={value => { setSeekValue(value); setSeeking(true); }} onValueChange={setSeekValue}
          onSlidingComplete={value => { void commands.seek(value).finally(() => setSeeking(false)); }}
        />
        {!isBook && <View style={styles.times} accessible={false}>
          <Label tone="secondary" style={styles.time}>{durationLabel(seeking ? seekValue : position)}</Label>
          <Label tone="secondary" style={styles.time}>{duration ? durationLabel(duration) : '—'}</Label>
        </View>}
        {isBook && timeline.duration && elapsedBook !== undefined ? <View accessibilityRole="progressbar" accessibilityLabel="Book progress"
          accessibilityValue={{ min: 0, max: 100, now: Math.min(100, Math.round(100 * elapsedBook / timeline.duration)) }}>
          <Label style={styles.time}>Book · {durationLabel(elapsedBook)} / {durationLabel(timeline.duration)}</Label>
          <View style={[styles.bookRail, { backgroundColor: colors.border }]}><View style={{ height: 4, width: `${Math.min(100, elapsedBook / timeline.duration * 100)}%`, backgroundColor: colors.secondary }} /></View>
        </View> : null}
      </View>
      <View style={styles.transport}>
        {music && <View style={styles.deskControl}><CastOutputButton /></View>}
        {item.mediaKind === 'music' ? <IconButton name="previous" label="Previous track" size={28} onPress={() => void commands.previous()} disabled={snapshot.index <= 0 && position < 3 && !controls.shuffle && controls.repeat !== 'all'} /> : <MotionPressable accessibilityRole="button" accessibilityLabel={`Skip backward ${controls.skipBackwardSeconds} seconds`} onPress={() => void (commands.skipBackward ? commands.skipBackward() : commands.seek(Math.max(0, position - controls.skipBackwardSeconds)))} style={[styles.skipButton, { backgroundColor: colors.raised }]}><Label style={styles.skipLabel}>{'−' + controls.skipBackwardSeconds + 's'}</Label></MotionPressable>}
        <MotionPressable accessibilityRole="button" accessibilityLabel={busy ? 'Audio is loading' : snapshot.status === 'playing' ? 'Pause' : 'Play'} accessibilityState={{ disabled: busy, busy }} disabled={busy}
          onPress={() => void (snapshot.status === 'playing' ? commands.pause() : commands.play())}
          style={[styles.playButton, { backgroundColor: colors.accent }]}>
          {busy ? <ActivityIndicator color={colors.onAccent} /> : <Icon name={snapshot.status === 'playing' ? 'pause' : 'play'} size={30} color={colors.onAccent} />}
        </MotionPressable>
        {item.mediaKind === 'music' ? <IconButton name="next" label="Next track" size={28} onPress={() => void commands.next()} disabled={snapshot.index + 1 >= snapshot.queue.length && !controls.shuffle && controls.repeat !== 'all'} /> : <MotionPressable accessibilityRole="button" accessibilityLabel={`Skip forward ${controls.skipForwardSeconds} seconds`} onPress={() => void (commands.skipForward ? commands.skipForward() : commands.seek(position + controls.skipForwardSeconds))} style={[styles.skipButton, { backgroundColor: colors.raised }]}><Label style={styles.skipLabel}>{'+' + controls.skipForwardSeconds + 's'}</Label></MotionPressable>}
        {music && <IconButton name="queue" label={`View queue, ${snapshot.queue.length} items`} onPress={onQueue} />}
      </View>
      {music && item.artist && <PlayerArtistCard artist={item.artist} artistId={source.record?.artist?.name === item.artist ? source.record.artist.id : undefined}
        onOpen={onCredit ? () => onCredit(item, 'artist') : undefined} />}
      {isBook && <PlaybackOptions snapshot={snapshot} commands={commands} chapter={chapter} onMarkComplete={onMarkComplete} />}
      {!music && savedPlaces && <SavedPlaces context={savedPlaces} />}
      <View style={[styles.deskSheet, isBook && { borderWidth: 1, paddingHorizontal: 14, backgroundColor: glass.surface, borderColor: glass.edge }]}>
        <View style={styles.sheetHeading}>
          <MotionPressable accessibilityRole="button" accessibilityLabel={isBook && chapters.length ? `View all ${sectionName.toLowerCase()}s` : 'View queue'}
            onPress={isBook && chapters.length ? () => setChaptersOpen(true) : onQueue} style={styles.sheetAction}>
            <View style={[styles.sheetLabels, width / fontScale < 320 && styles.sheetLabelsStacked]}>
              <Label style={styles.sheetTitle}>{isBook && chapters.length ? `${sectionName}s (${chapters.length})` : 'Up next'}</Label>
              {!isBook && <Label tone="secondary" style={styles.sheetMeta}>{shuffled ? `Shuffle on · ${snapshot.queue.length} tracks` : Math.max(0, snapshot.queue.length - snapshot.index - 1)}</Label>}
            </View>
            <Icon name="chevron" size={16} color={colors.secondary} /></MotionPressable>
          {isBook && bookmarks && <Bookmarks context={bookmarks} />}
        </View>
        {isBook && chapters.length ? chapters.slice(previewStart, previewStart + 4).map((c, index) => chapterRow(c, previewStart + index)) :
          queuedPreview.map(({ entry, index }) =>
            <QueueRow key={entry.id + ':' + index} compact item={entry} playing={false} index={index} onSelect={commands.selectQueueItem} />)}
        {!(isBook && chapters.length) && !shuffled && snapshot.index === snapshot.queue.length - 1 && <Label tone="secondary" style={styles.endOfQueue}>End of queue</Label>}
      </View>
      {chapterError && <Notice error message="That chapter could not be opened. Check that its audio is available." />}
      <View style={styles.playerFooter}>
        {isBook && chapters.length > 0 && <IconButton name="queue" label="View queue" onPress={onQueue} />}
        {onDownload && music && <MotionPressable accessibilityRole="button" accessibilityLabel={`Download ${item.title}`} onPress={() => onDownload(item.id)} style={[styles.queueButton, {borderColor:colors.border}]}><Icon name="download" color={colors.text} size={19} /><Label style={styles.queueLabel}>Download</Label></MotionPressable>}
      </View>
      {music && item.albumTitle && (onCredit ? <MotionPressable accessibilityRole="button" accessibilityLabel={`View album ${item.albumTitle}`} style={styles.credit} onPress={() => onCredit(item, 'album')}>
        <Label tone="secondary">{item.albumTitle}</Label><Icon name="chevron" color={colors.secondary} size={16} />
      </MotionPressable> : <Label tone="secondary">{item.albumTitle}</Label>)}
      {music && <SourceFacts facts={source.record?.facts} />}
      {item.mediaKind === 'podcast' && <PlaybackOptions snapshot={snapshot} commands={commands} chapter={chapter} onMarkComplete={onMarkComplete} />}
      {item.mediaKind === 'music' && item.artist && item.albumTitle ? <ListeningDetails kind="track" trackId={item.id} title={item.title} artist={item.artist} album={item.albumTitle} duration={item.durationSeconds} /> : null}
      {!isBook && bookmarks ? <Bookmarks context={bookmarks} /> : null}
      {snapshot.error ? <Notice error message={snapshot.error.message} /> : null}
    </SheetScrollView>
    {chaptersOpen && <GlassSheet onRequestClose={() => setChaptersOpen(false)} accessibilityLabel={`Dismiss ${sectionName.toLowerCase()}s`}>
      <View style={styles.queueHeader}><Title>{sectionName}s</Title><IconButton name="close" label={`Close ${sectionName.toLowerCase()}s`} onPress={() => setChaptersOpen(false)} /></View>
        {chapterError && <Notice error message="That chapter could not be opened. Check that its audio is available." />}
        <SheetFlatList data={chapters} keyExtractor={c => c.partId + ':' + c.start} renderItem={({item, index}) => chapterRow(item, index)} contentContainerStyle={styles.queueList} />
      </GlassSheet>}
  </View>;
}

function LivePlayerPanel(props: Omit<React.ComponentProps<typeof PlayerPanel>, 'snapshot'>) {
  return <PlayerPanel {...props} snapshot={usePlayback()} />;
}

export function PlayerModal({ visible, onClose, snapshot, commands, onCredit, onDownload, onSave, chapter, book, onMarkComplete, bookmarks, savedPlaces }: {
  visible: boolean; onClose: () => void; snapshot: PlaybackSnapshot; commands: PlayerCommands;
  chapter?: { title: string; endSeconds: number }; book?: SpokenSelection; onMarkComplete?: () => Promise<void>;
  bookmarks?: BookmarkContext; savedPlaces?: SavedPlacesContext; onCredit?: OpenCredit; onDownload?: (id: string) => void; onSave?: (id: string) => void;
}) {
  const [showQueue, setShowQueue] = useState(false);
  const closePlayer = () => { setShowQueue(false); onClose(); };
  return <GlassSheet fullScreen visible={visible} onRequestClose={closePlayer} onDismiss={() => setShowQueue(false)} accessibilityLabel="Dismiss player">
      {visible && <LivePlayerPanel book={book} onSave={onSave} onDownload={onDownload} onCredit={onCredit} commands={commands} onClose={closePlayer} onQueue={() => setShowQueue(true)} chapter={chapter} onMarkComplete={onMarkComplete} bookmarks={bookmarks} savedPlaces={savedPlaces} />}
      <QueueModal visible={showQueue && visible} snapshot={snapshot} onClose={() => setShowQueue(false)} onSelect={commands.selectQueueItem} />
  </GlassSheet>;
}

export function QueueModal({ visible, snapshot, onClose, onSelect }: { visible: boolean; snapshot: PlaybackSnapshot; onClose: () => void; onSelect?: PlayerCommands['selectQueueItem'] }) {
  return <GlassSheet visible={visible} onRequestClose={onClose} accessibilityLabel="Dismiss queue">
      <View style={styles.queueHeader}><Title style={styles.queueTitle}>Queue</Title><IconButton name="close" label="Close queue" onPress={onClose} /></View>
      <SheetFlatList data={snapshot.queue} keyExtractor={(item, index) => `${item.id}:${index}`} extraData={snapshot.index}
        contentContainerStyle={styles.queueList}
        ListEmptyComponent={<Label tone="secondary">Your next listen starts in the library.</Label>}
        renderItem={({ item, index }) => <QueueRow item={item} playing={index === snapshot.index} index={index} onSelect={onSelect} />}
      />
  </GlassSheet>;
}

const QueueRow = memo(function QueueRow({ item, playing, index, onSelect, compact = false }: { item: QueueItem; playing: boolean; index: number; onSelect?: PlayerCommands['selectQueueItem']; compact?: boolean }) {
  const { colors } = useCadenceTheme();
  return <MotionPressable pressScale={.985} style={[styles.queueRow, compact && styles.previewRow, { borderColor: colors.border }]} disabled={!onSelect}
    accessibilityRole={onSelect ? 'button' : undefined} accessibilityState={{ selected: playing }}
    accessibilityLabel={`Play ${item.title}, item ${index + 1} in queue`} onPress={() => { void onSelect?.(index, item.id); }}>
    <MotionSelection active={playing} style={styles.queueSelected} /><Artwork mediaKind={item.mediaKind} title={playerCopy(item).title} uri={item.artworkUri} size={48} release={playerCopy(item).release} kind={item.artworkRef?.kind} entityId={playerCopy(item).coverId} albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId} />
    <View style={styles.queueRowCopy}><Label style={styles.rowTitle} tone={playing ? 'accent' : 'primary'}>{item.title}</Label><Label tone="secondary" style={styles.rowSubtitle}>{playerCopy(item).subtitle}</Label></View>
    {playing ? <Icon name="music" color={colors.accent} size={20} /> : <Label tone="secondary" style={styles.rowDuration}>{durationLabel(item.durationSeconds)}</Label>}
  </MotionPressable>;
});

const styles = StyleSheet.create({
  credit: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, minWidth: 48 },
  chapter: { marginTop: 16, borderLeftWidth: 3, paddingLeft: 12, gap: 3 }, chapterTitle: { fontWeight: '600' }, skipLabel: { fontSize: 16, fontWeight: '700' },
  skipButton: { borderRadius: 24, minWidth: 62, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  mini: { marginHorizontal: 8, marginVertical: 3, borderRadius: 18, overflow: 'hidden', borderWidth: 1 },
  wideMini: { marginHorizontal: 14, marginBottom: 8 }, wideTimeline: { flex: .7, flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 12 },
  miniTransport: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }, miniSlider: { flex: 1, minWidth: 55, height: 48 },
  miniBody: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 2 },
  compactSongRail: { height: 10, overflow: 'hidden', marginBottom: 3 },
  miniOpen: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  miniCopy: { flex: 1, minWidth: 0 },
  miniTitle: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  miniSubtitle: { fontSize: 12, lineHeight: 18 },
  miniProgress: { height: 2, overflow: 'hidden' },
  busyControl: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
  player: { flex: 1, minWidth: 0 },
  playerHeader: { minHeight: 50, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerSpace: { flex: 1 },
  hero: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, marginBottom: 12 },
  musicHero: { flexDirection: 'column', alignItems: 'center', marginBottom: 12 },
  heroArt: { borderRadius: 16 },
  largeHero: { flexDirection: 'column', alignItems: 'stretch' },
  bookIdentity: { flex: 1, minWidth: 0, gap: 6 },
  stackedBookIdentity: { flex: 0 },
  bookTitle: { fontSize: 24, lineHeight: 29 },
  chapterHead: { borderTopWidth: 1, marginTop: 7, paddingTop: 10, gap: 4 },
  bookRail: { height: 4, borderRadius: 2, marginVertical: 10, overflow: 'hidden' },
  deskControl: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  deskSheet: { borderRadius: 16, marginBottom: 12, paddingTop: 5, paddingBottom: 4 },
  sheetHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sheetAction: { flex: 1, minWidth: 0, minHeight: 48, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
  sheetLabels: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 2 },
  sheetLabelsStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  sheetTitle: { fontWeight: '700', fontSize: 18, lineHeight: 24, flexShrink: 1 },
  sheetMeta: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  deskRow: { flexDirection: 'row', minHeight: 50, alignItems: 'center', gap: 10, paddingHorizontal: 5, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth },
  ordinal: { minWidth: 22, fontFamily: terminalFace, fontSize: 13 },
  deskRowTitle: { flex: 1, minWidth: 0, fontWeight: '600' },
  endOfQueue: { paddingBottom: 12 },
  playerScroll: { paddingHorizontal: 18, paddingTop: 6, paddingBottom: 24, maxWidth: 620, width: '100%', alignSelf: 'center' },
  trackIdentity: { flex: 1, minHeight: 48, minWidth: 48, gap: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 }, trackTitle: { fontSize: 30, lineHeight: 35, letterSpacing: -1 },
  artist: { fontSize: 17, lineHeight: 24 },
  album: { fontSize: 13, lineHeight: 20 },
  timeline: { marginTop: 0 },
  slider: { height: 48, width: '100%' },
  androidSeekRail: { position: 'absolute', left: 16, right: 16, top: 23, height: 2, borderRadius: 1 },
  times: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  time: { fontSize: 13, lineHeight: 18, fontFamily: terminalFace, fontVariant: ['tabular-nums'] },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', flexWrap: 'wrap', paddingVertical: 4, marginTop: 3, marginBottom: 14 },
  playButton: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  playerFooter: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 8 },
  queueButton: { flex: 1, minHeight: 48, minWidth: 90, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  queueLabel: { fontSize: 14 },
  noPlayer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  noPlayerTitle: { fontSize: 25, lineHeight: 32, textAlign: 'center' },
  centered: { textAlign: 'center' },
  queueHeader: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  queueTitle: { fontSize: 28, lineHeight: 34 },
  queueList: { paddingHorizontal: 20, paddingBottom: 24, flexGrow: 1 },
  queueSelected: { borderRadius: 12 }, queueRow: { paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', paddingVertical: 14, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  previewRow: { paddingHorizontal: 0, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: 0 },
  queueRowCopy: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  rowSubtitle: { fontSize: 13, lineHeight: 20 },
  rowDuration: { fontSize: 12, lineHeight: 18 },
});
