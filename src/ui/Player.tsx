import React, { memo, useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View, useWindowDimensions } from 'react-native';
import Slider from '@react-native-community/slider';
import type { PlaybackController, PlaybackSnapshot, QueueItem } from '../contracts/playback';
import { ActionButton, Artwork, durationLabel, IconButton, Label, Notice, Title, terminalFace } from './components';
import { Icon } from './Icons';
import { MotionPressable, MotionScene, MotionSelection } from './Motion';
import { useCadenceTheme } from './theme';
import { DeleteTrackAction, type MusicDeletion } from './DeleteTrackAction';
import { PlaybackOptionsSheet, type PlaybackSection } from './PlaybackOptions';
import { MidnightBackdrop } from './MidnightBackdrop';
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

function PlaybackSlider({ style, playing, identity, rate, ...props }: React.ComponentProps<typeof Slider> & {
  identity: string; playing: boolean; rate?: number;
}) {
  const start = props.minimumValue ?? 0;
  return <View style={style}>
    <SongRail key={identity} seconds={(props.value ?? start) - start} duration={props.disabled ? 0 : (props.maximumValue ?? start) - start}
      running={playing && !props.disabled} rate={rate} />
    <Slider {...props} style={styles.slider} minimumTrackTintColor="transparent" thumbTintColor="transparent" maximumTrackTintColor="transparent" />
  </View>;
}

function MiniTimeline({ snapshot, onSeek }: { snapshot: PlaybackSnapshot; onSeek: PlayerCommands['seek'] }) {
  const [drag, setDrag] = useState<number>();
  const duration = Number.isFinite(snapshot.durationSeconds) ? Math.max(0, snapshot.durationSeconds) : 0;
  const position = Math.min(duration, Math.max(0, snapshot.positionSeconds || 0));
  return <View style={styles.wideTimeline}>
    <PlaybackSlider style={styles.miniSlider} minimumValue={0} maximumValue={duration || 1} value={drag ?? position}
      identity={snapshot.queue[snapshot.index]!.id} playing={drag === undefined && snapshot.status === 'playing'} rate={snapshot.controls?.rate}
      accessibilityLabel="Playback position" disabled={!duration} step={1} onSlidingStart={setDrag} onValueChange={setDrag}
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
  const { colors, material: glass } = useCadenceTheme();
  const item = snapshot.queue[snapshot.index];
  if (!item) return null;
  const copy = playerCopy(item);
  const busy = snapshot.status === 'loading' || snapshot.status === 'buffering';
  const playing = snapshot.status === 'playing';
  const identity = item.mediaKind + ':' + item.id;
  const spoken = item.mediaKind !== 'music';
  const controls = snapshot.controls ?? DEFAULT_CONTROLS;
  const skipBack = () => void (commands.skipBackward ? commands.skipBackward() : commands.seek(Math.max(0, snapshot.positionSeconds - controls.skipBackwardSeconds)));
  const skipAhead = () => void (commands.skipForward ? commands.skipForward() : commands.seek(snapshot.positionSeconds + controls.skipForwardSeconds));
  const progress =
    <View style={styles.compactSongRail}><SongRail key={identity} compact seconds={snapshot.positionSeconds}
      duration={snapshot.durationSeconds} running={playing} rate={controls.rate} /></View>;
  return <View style={[glass.panel, styles.mini, expanded && styles.wideMini]}>
    <View style={styles.miniBody}>
      <MotionPressable pressScale={.985} accessibilityRole="button" accessibilityLabel={`Open player. ${item.title}${item.artist ? `, ${item.artist}` : ''}`} onPress={onExpand} style={styles.miniOpen}>
        <MotionScene variant="artwork" destination={identity}><Artwork mediaKind={item.mediaKind} title={copy.title} uri={item.artworkUri} size={44} release={copy.release} kind={item.artworkRef?.kind} entityId={copy.coverId} albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId} /></MotionScene>
        <MotionScene destination={identity} style={styles.miniCopy}>
          <Label numberOfLines={1} style={styles.miniTitle}>{copy.title}</Label>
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

export function PlayerPanel({ snapshot, commands, onCredit, onDownload, onSave, musicDeletion, bookDeletion, onClose, onQueue, expanded = false, chapter, book, onMarkComplete, bookmarks, savedPlaces }: {
  snapshot: PlaybackSnapshot; commands: PlayerCommands; onClose?: () => void; onQueue: () => void; expanded?: boolean;
  chapter?: { title: string; endSeconds: number }; book?: SpokenSelection; onMarkComplete?: () => Promise<void>;
  musicDeletion?: MusicDeletion; bookDeletion?: MusicDeletion;
  bookmarks?: BookmarkContext; savedPlaces?: SavedPlacesContext; onCredit?: OpenCredit; onDownload?: (id: string) => void; onSave?: (id: string) => void;
}) {
  const { colors, material: glass, solidSurfaces } = useCadenceTheme();
  const [width, setWidth] = useState(320);
  const { fontScale, height } = useWindowDimensions();
  const [seeking, setSeeking] = useState(false);
  const [seekValue, setSeekValue] = useState(0);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [chapterError, setChapterError] = useState(false);
  const [optionsSection, setOptionsSection] = useState<PlaybackSection>();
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
  const activeBook = isBook && timeline.chapters.some(row => row.partId === item.id) ? book : undefined;
  const bookId = activeBook?.entity?.kind === 'books' ? activeBook.entity.id : item.artworkRef?.kind === 'books' ? item.artworkRef.id : undefined;
  const deletion = music ? musicDeletion : isBook && bookId ? bookDeletion : undefined;
  const mediaId = music ? item.catalogSource?.trackId ?? (!item.downloadId ? item.id : undefined) : bookId;
  const copy = playerCopy(item);
  if (activeBook) {
    copy.title = activeBook.collectionTitle || copy.title;
    copy.subtitle = activeBook.collectionAuthor || copy.subtitle;
  }
  const chapters = activeBook && (activeBook.completeBook || timeline.hasChapterMarks || timeline.chapters.length > 1) ? timeline.chapters : [];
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
  // Reserve the artwork frame before its file resolves; it stays centered at either Fold width.
  const artWidth = Math.max(80, Math.min(width * .75, height * (isBook ? .32 : .37), expanded ? 310 : 360));
  const artHeight = isBook ? Math.round(artWidth * 1.18) : artWidth;
  const cover = <MotionScene variant="artwork" destination={item.mediaKind + ':' + item.id}><Artwork mediaKind={item.mediaKind} uri={item.artworkUri} release={copy.release}
    kind={activeBook?.entity?.kind === 'books' ? 'books' : item.artworkRef?.kind}
    entityId={activeBook?.entity?.kind === 'books' ? activeBook.entity.id : copy.coverId}
    albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId} title={copy.title} size={artWidth}
    style={[styles.heroArt, {height: artHeight}]} fit={isBook ? 'contain' : 'cover'} onDisplay={isBook ? undefined : onCover} /></MotionScene>;
  const chapterTitle = currentChapter?.title || chapter?.title;
  const chapterNumber = chapterIndex >= 0 ? sectionName + ' ' + (chapterIndex + 1) : undefined;
  const deckTitle = chapterNumber && chapterTitle && chapterTitle !== chapterNumber ? chapterNumber + ' · ' + chapterTitle : chapterTitle || chapterNumber;
  const timerChapter = timeline.hasChapterMarks && currentChapter?.end !== undefined
    ? { title: currentChapter.title, endSeconds: currentChapter.end } : chapter;
  const sleepActive = controls.sleep?.mode && controls.sleep.mode !== 'off';
  const identity = <><Title style={styles.trackTitle}>{copy.title}</Title><Label tone="secondary" style={styles.artist}>{copy.subtitle}</Label></>;

  return <View style={[styles.player, { backgroundColor: colors.background }]} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <MidnightBackdrop>
      {!solidSurfaces && !isBook && backdrop?.key === artKey && <ArtworkAtmosphere uri={backdrop.uri} />}
    </MidnightBackdrop>
    <View style={styles.playerHeader}>
      {onClose ? <IconButton name="down" label="Close player" onPress={onClose} /> : null}
      <View style={styles.headerSpace} /><CastOutputButton />
      {isBook && chapters.length > 0 && <IconButton name="queue" label={`Open ${sectionName.toLowerCase()} list`} onPress={() => setChaptersOpen(true)} />}
      {bookmarks && <Bookmarks compact context={bookmarks} />}
      <IconButton name="more" label="Playback settings" onPress={() => setOptionsSection('all')} />
    </View>
    <SheetScrollView contentContainerStyle={styles.playerScroll} showsVerticalScrollIndicator={false}>
      <View style={[styles.hero, {paddingTop: Math.min(48, height * .043)}]}>{cover}</View>
      <MotionScene destination={item.id} style={styles.titleRow}>
        {music && item.artist && onCredit ? <MotionPressable accessibilityRole="button" accessibilityLabel={`View artist ${item.artist}`} accessibilityHint={copy.title}
          style={styles.trackIdentity} onPress={() => onCredit(item, 'artist')}>{identity}</MotionPressable> : <View style={styles.trackIdentity}>{identity}</View>}
        {onSave && music && <IconButton name="heart" label={`Save ${item.title}`} onPress={() => onSave(item.id)} />}
      </MotionScene>
      <View style={[glass.panel, styles.deck]}>
        {isBook && deckTitle && <Label style={styles.chapterTitle}>{deckTitle}</Label>}
        <View style={styles.timeline}>
        <PlaybackSlider
          identity={item.mediaKind + ':' + item.id} playing={!seeking && snapshot.status === 'playing'} rate={controls.rate}
          style={styles.slider} minimumValue={start} maximumValue={Math.max(start + 1, end)} step={1}
          value={Math.max(start, Math.min(end, displayPosition))} disabled={end <= start || snapshot.status === 'loading'}
          accessibilityLabel="Playback position" accessibilityValue={{ min: start, max: Math.max(start + 1, end), now: Math.max(start, Math.min(end, displayPosition)), text: `${durationLabel(Math.max(0, displayPosition - start))} of ${end > start ? durationLabel(end - start) : 'unknown duration'}` }}
          onSlidingStart={value => { setSeekValue(value); setSeeking(true); }} onValueChange={setSeekValue}
          onSlidingComplete={value => { void commands.seek(value).finally(() => setSeeking(false)); }}
        />
          <View style={styles.times}>
            <Label tone="secondary" style={styles.time}>{isBook ? (chapters.length ? sectionName : 'Audio') + ' · ' : ''}{durationLabel(Math.max(0, displayPosition - start))}</Label>
            <Label tone="secondary" style={styles.time}>{end > start ? durationLabel(end - start) : '—'}</Label>
          </View>
          {isBook && timeline.duration && elapsedBook !== undefined ? <View accessibilityRole="progressbar" accessibilityLabel="Book progress"
            accessibilityValue={{ min: 0, max: 100, now: Math.min(100, Math.round(100 * elapsedBook / timeline.duration)) }}>
            <Label style={styles.bookTime}>Book · {durationLabel(elapsedBook)} / {durationLabel(timeline.duration)}</Label>
          </View> : null}
        </View>
        <View style={styles.transport}>
          {music ? <View style={styles.deskControl}><CastOutputButton /></View> :
            <MotionPressable accessibilityRole="button" accessibilityLabel={`Speed: ${controls.rate} times`} onPress={() => setOptionsSection('speed')}
              style={[glass.pill, styles.smallControl]}><Label style={styles.speed}>{controls.rate}×</Label></MotionPressable>}
          {music ? <IconButton name="previous" label="Previous track" size={28} onPress={() => void commands.previous()} disabled={snapshot.index <= 0 && position < 3 && !controls.shuffle && controls.repeat !== 'all'} /> :
            <SkipButton seconds={controls.skipBackwardSeconds} onPress={() => void (commands.skipBackward ? commands.skipBackward() : commands.seek(Math.max(0, position - controls.skipBackwardSeconds)))} />}
          <MotionPressable accessibilityRole="button" accessibilityLabel={busy ? 'Audio is loading' : snapshot.status === 'playing' ? 'Pause' : 'Play'} accessibilityState={{ disabled: busy, busy }} disabled={busy}
            onPress={() => void (snapshot.status === 'playing' ? commands.pause() : commands.play())}
            style={[styles.playButton, { backgroundColor: colors.accent }]}>
            {busy ? <ActivityIndicator color={colors.onAccent} /> : snapshot.status === 'playing'
              ? <View style={styles.pauseGlyph}><View style={[styles.pauseBar, {backgroundColor: colors.onAccent}]} /><View style={[styles.pauseBar, {backgroundColor: colors.onAccent}]} /></View>
              : <View style={[styles.playGlyph, {borderLeftColor: colors.onAccent}]} />}
          </MotionPressable>
          {music ? <IconButton name="next" label="Next track" size={28} onPress={() => void commands.next()} disabled={snapshot.index + 1 >= snapshot.queue.length && !controls.shuffle && controls.repeat !== 'all'} /> :
            <SkipButton forward seconds={controls.skipForwardSeconds} onPress={() => void (commands.skipForward ? commands.skipForward() : commands.seek(position + controls.skipForwardSeconds))} />}
          {music ? <IconButton name="queue" label={`View queue, ${snapshot.queue.length} items`} onPress={onQueue} /> :
            <MotionPressable accessibilityRole="button" accessibilityLabel={`Sleep timer: ${sleepActive ? 'on' : 'off'}`} onPress={() => setOptionsSection('sleep')}
              style={[glass.pill, styles.smallControl]}><Icon name="moon" size={20} color={sleepActive ? colors.accent : colors.text} /></MotionPressable>}
        </View>
      </View>
      {music && item.artist && <PlayerArtistCard artist={item.artist} artistId={source.record?.artist?.name === item.artist ? source.record.artist.id : undefined}
        onOpen={onCredit ? () => onCredit(item, 'artist') : undefined} />}
      <View style={[glass.panel, styles.deskSheet]}>
        <View style={styles.sheetHeading}>
          <MotionPressable accessibilityRole="button" accessibilityLabel={isBook && chapters.length ? `View all ${sectionName.toLowerCase()}s` : 'View queue'}
            onPress={isBook && chapters.length ? () => setChaptersOpen(true) : onQueue} style={styles.sheetAction}>
            <View style={[styles.sheetLabels, width / fontScale < 320 && styles.sheetLabelsStacked]}>
              <Label style={styles.sheetTitle}>{isBook && chapters.length ? `${sectionName}s (${chapters.length})` : 'Up next'}</Label>
              {!isBook && <Label tone="secondary" style={styles.sheetMeta}>{shuffled ? `Shuffle on · ${snapshot.queue.length} tracks` : Math.max(0, snapshot.queue.length - snapshot.index - 1)}</Label>}
            </View>
            <Icon name="chevron" size={16} color={colors.secondary} /></MotionPressable>
          {isBook && chapters.length > 0 && <IconButton name="queue" label="View queue" onPress={onQueue} />}
        </View>
        {isBook && chapters.length ? chapters.slice(previewStart, previewStart + 4).map((c, index) => chapterRow(c, previewStart + index)) :
          queuedPreview.map(({ entry, index }) =>
            <QueueRow key={entry.id + ':' + index} compact item={entry} playing={false} index={index} onSelect={commands.selectQueueItem} />)}
        {!(isBook && chapters.length) && !shuffled && snapshot.index === snapshot.queue.length - 1 && <Label tone="secondary" style={styles.endOfQueue}>End of queue</Label>}
      </View>
      {chapterError && <Notice error message="That chapter could not be opened. Check that its audio is available." />}
      {onDownload && music && <View style={styles.playerFooter}>
        <MotionPressable accessibilityRole="button" accessibilityLabel={`Download ${item.title}`} onPress={() => onDownload(item.id)} style={[styles.queueButton, {borderColor:colors.border}]}><Icon name="download" color={colors.text} size={19} /><Label style={styles.queueLabel}>Download</Label></MotionPressable>
      </View>}
      {music && item.albumTitle && (onCredit ? <MotionPressable accessibilityRole="button" accessibilityLabel={`View album ${item.albumTitle}`} style={styles.credit} onPress={() => onCredit(item, 'album')}>
        <Label tone="secondary">{item.albumTitle}</Label><Icon name="chevron" color={colors.secondary} size={16} />
      </MotionPressable> : <Label tone="secondary">{item.albumTitle}</Label>)}
      {music && <SourceFacts facts={source.record?.facts} />}
      {!music && <View style={styles.spokenActions}>
        {activeBook?.collectionNarrator && <Label tone="secondary">Narrated by {activeBook.collectionNarrator}</Label>}
        {savedPlaces && <SavedPlaces context={savedPlaces} />}
        {onMarkComplete && <ActionButton secondary label="Mark finished" onPress={() => void onMarkComplete()} />}
      </View>}
      {item.mediaKind === 'music' && item.artist && item.albumTitle ? <ListeningDetails kind="track" trackId={item.id} title={item.title} artist={item.artist} album={item.albumTitle} duration={item.durationSeconds} /> : null}
      {snapshot.error ? <Notice error message={snapshot.error.message} /> : null}
    </SheetScrollView>
    <PlaybackOptionsSheet mediaActions={optionsSection === 'all' && deletion && mediaId ? <DeleteTrackAction key={item.mediaKind + mediaId}
      book={isBook} track={{id:mediaId, title:isBook ? copy.title : item.title, artist:isBook ? copy.subtitle : item.artist}} deletion={deletion}
      onDone={() => { setOptionsSection(undefined); onClose?.(); }} /> : undefined} section={optionsSection} onClose={() => setOptionsSection(undefined)} snapshot={snapshot} commands={commands} chapter={timerChapter} />
    {chaptersOpen && <GlassSheet onRequestClose={() => setChaptersOpen(false)} accessibilityLabel={`Dismiss ${sectionName.toLowerCase()}s`}>
      <View style={styles.queueHeader}><Title>{sectionName}s</Title><IconButton name="close" label={`Close ${sectionName.toLowerCase()}s`} onPress={() => setChaptersOpen(false)} /></View>
        {chapterError && <Notice error message="That chapter could not be opened. Check that its audio is available." />}
        <SheetFlatList data={chapters} keyExtractor={c => c.partId + ':' + c.start} renderItem={({item, index}) => chapterRow(item, index)} contentContainerStyle={styles.queueList} />
      </GlassSheet>}
  </View>;
}

function SkipButton({ seconds, forward = false, onPress }: { seconds: number; forward?: boolean; onPress: () => void }) {
  const { colors } = useCadenceTheme();
  return <MotionPressable accessibilityRole="button" accessibilityLabel={`Skip ${forward ? 'forward' : 'backward'} ${seconds} seconds`} style={styles.skipButton} onPress={onPress}>
    <View accessible={false} style={[styles.skipRing, {borderColor: colors.secondary, borderTopColor: 'transparent'}]}>
      <View style={[styles.skipArrow, {borderColor: colors.secondary, transform: [{rotate: forward ? '45deg' : '-135deg'}]}]} />
      <Label style={styles.skipNumber}>{forward ? '+' : '−'}{seconds}</Label>
    </View>
  </MotionPressable>;
}

function LivePlayerPanel(props: Omit<React.ComponentProps<typeof PlayerPanel>, 'snapshot'>) {
  return <PlayerPanel {...props} snapshot={usePlayback()} />;
}

export function PlayerModal({ visible, onClose, snapshot, commands, onCredit, onDownload, onSave, musicDeletion, bookDeletion, chapter, book, onMarkComplete, bookmarks, savedPlaces }: {
  visible: boolean; onClose: () => void; snapshot: PlaybackSnapshot; commands: PlayerCommands;
  chapter?: { title: string; endSeconds: number }; book?: SpokenSelection; onMarkComplete?: () => Promise<void>;
  musicDeletion?: MusicDeletion; bookDeletion?: MusicDeletion;
  bookmarks?: BookmarkContext; savedPlaces?: SavedPlacesContext; onCredit?: OpenCredit; onDownload?: (id: string) => void; onSave?: (id: string) => void;
}) {
  const [showQueue, setShowQueue] = useState(false);
  const closePlayer = () => { setShowQueue(false); onClose(); };
  return <GlassSheet fullScreen visible={visible} onRequestClose={closePlayer} onDismiss={() => setShowQueue(false)} accessibilityLabel="Dismiss player">
      <LivePlayerPanel musicDeletion={musicDeletion} bookDeletion={bookDeletion} book={book} onSave={onSave} onDownload={onDownload} onCredit={onCredit} commands={commands} onClose={closePlayer} onQueue={() => setShowQueue(true)} chapter={chapter} onMarkComplete={onMarkComplete} bookmarks={bookmarks} savedPlaces={savedPlaces} />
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
  chapterTitle: { fontSize: 18, lineHeight: 25, fontWeight: '700', marginBottom: 4 }, skipLabel: { fontSize: 16, fontWeight: '700' },
  skipButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  skipRing: { minWidth: 30, minHeight: 30, padding: 2, borderWidth: 1.7, borderRadius: 24, justifyContent: 'center', alignItems: 'center' },
  skipArrow: { position: 'absolute', top: -2, width: 7, height: 7, borderTopWidth: 1.7, borderRightWidth: 1.7 },
  skipNumber: { fontSize: 11, lineHeight: 16, fontWeight: '700' },
  smallControl: { minWidth: 48, minHeight: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 5 },
  speed: { fontSize: 14, fontWeight: '600' },
  mini: { marginHorizontal: 8, marginVertical: 3, borderRadius: 18, overflow: 'hidden', borderWidth: 1 },
  wideMini: { marginHorizontal: 14, marginBottom: 8 }, wideTimeline: { flex: .7, flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 12 },
  miniTransport: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }, miniSlider: { flex: 1, minWidth: 55, height: 48 },
  miniBody: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 2 },
  compactSongRail: { height: 10, overflow: 'hidden', marginBottom: 3 },
  miniOpen: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  miniCopy: { flex: 1, minWidth: 0 },
  miniTitle: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  miniSubtitle: { fontSize: 12, lineHeight: 18 },
  busyControl: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
  player: { flex: 1, minWidth: 0 },
  playerHeader: { minHeight: 50, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerSpace: { flex: 1 },
  hero: { alignItems: 'center', marginBottom: 20 },
  heroArt: { overflow: 'hidden', borderRadius: 14 },
  deck: { borderRadius: 26, marginHorizontal: -8, paddingHorizontal: 18, paddingTop: 22, paddingBottom: 20, marginBottom: 22 },
  bookTime: { fontSize: 13, lineHeight: 19, fontVariant: ['tabular-nums'], textAlign: 'center', marginTop: 5 },
  deskControl: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  spokenActions: { gap: 12, marginBottom: 18 },
  deskSheet: { borderRadius: 20, marginBottom: 12, paddingHorizontal: 14, paddingTop: 5, paddingBottom: 4 },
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
  playerScroll: { paddingHorizontal: 18, paddingTop: 0, paddingBottom: 24, maxWidth: 620, width: '100%', alignSelf: 'center' },
  trackIdentity: { minHeight: 48, minWidth: 48, gap: 4, flexShrink: 1, alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 24 },
  trackTitle: { fontSize: 32, lineHeight: 38, letterSpacing: -.8, textAlign: 'center' },
  artist: { fontSize: 17, lineHeight: 24, textAlign: 'center' },
  timeline: { marginTop: 0 },
  slider: { height: 48, width: '100%' },
  times: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  time: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 8, paddingVertical: 4, marginTop: 14 },
  playButton: { width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center' },
  pauseGlyph: { flexDirection: 'row', gap: 5 },
  pauseBar: { width: 6, height: 24, borderRadius: 2 },
  playGlyph: { marginLeft: 4, borderTopWidth: 12, borderBottomWidth: 12, borderLeftWidth: 20, borderTopColor: 'transparent', borderBottomColor: 'transparent' },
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
