import type { IntelligenceApi } from '../session/intelligence';
import { RecordingComparison } from './CadenceIntelligence';
import React, { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import type { BookmarkContext, SavedPlacesContext, ListeningPresentation } from '../listening/use-spoken-progress';
import type { SpokenSelection } from '../session/spoken';
import { bookTimeline, type BookChapter } from '../listening/book-timeline';
import { SourceFacts, usePlayerSource } from './SourceFacts';
import { ArtworkAtmosphere, PlayerArtistCard } from './PlayerVisuals';
import { TransportGlyph } from './TransportGlyph';
import { RestingArtwork, useBeginPlayerMotion } from './LiquidDock';
import { musicArtSize } from './dock-morph';
import { localLightSource } from './vivid-light';
import { VividSleeve } from './VividSleeve';
import { AlbumGatefold } from './AlbumGatefold';
import type { GatefoldAdapter, OpenSleeve } from './gatefold-model';
import { SavedPlaces } from './SavedPlaces';
import { GlassSheet, SheetScrollView, SheetFlatList } from './GlassSheet';
import { usePlayback } from '../playback';
import { SongRail } from './SongRail';
import { CastOutputButton } from '../cast/CastOutputButton';

export type PlayerCommands = Pick<PlaybackController, 'play' | 'pause' | 'seek' | 'next' | 'previous'> & Partial<Pick<PlaybackController,
  'selectQueueItem' | 'setRate' | 'setSkipIntervals' | 'skipBackward' | 'skipForward' | 'setRepeat' | 'setShuffle' | 'setSleepTimer'>>;

type OpenCredit = (item: QueueItem, credit: 'album' | 'artist') => void;

function previewIndices(index: number, length: number, shuffle: boolean, repeat: 'off' | 'one' | 'all') {
  if (repeat === 'one') return [index];
  if (shuffle) return [0, 1, 2, 3].filter(i => i < length && i !== index).slice(0, 3);
  const remaining = repeat === 'all' ? length : length - index - 1;
  return Array.from({length: Math.min(3, remaining)}, (_, offset) => (index + offset + 1) % length);
}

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

function PlaybackSlider({ style, playing, identity, rate, straight, ...props }: React.ComponentProps<typeof Slider> & {
  identity: string; playing: boolean; rate?: number; straight?: boolean;
}) {
  const {colors}=useCadenceTheme();
  if (straight) {
    const min=props.minimumValue ?? 0, max=props.maximumValue ?? 1;
    const percent=Math.max(0,Math.min(100,100*((props.value ?? min)-min)/Math.max(1,max-min)));
    return <View style={style}>
      <View pointerEvents="none" style={[styles.linearRail,{backgroundColor:colors.secondary+'55'}]}>
        <View style={[styles.linearFill,{width:`${percent}%`,backgroundColor:colors.accent}]}><View style={[styles.linearThumb,{backgroundColor:colors.accent}]}/></View>
      </View>
      <Slider {...props} style={styles.nativeSeek} minimumTrackTintColor="transparent" thumbTintColor="transparent" maximumTrackTintColor="transparent"/>
    </View>;
  }
  const start = props.minimumValue ?? 0;
  return <View style={style}>
    <SongRail identity={identity} seconds={(props.value ?? start) - start} duration={props.disabled ? 0 : (props.maximumValue ?? start) - start}
      running={playing && !props.disabled} rate={rate} />
    <Slider {...props} style={styles.slider} minimumTrackTintColor="transparent" thumbTintColor="transparent" maximumTrackTintColor="transparent" />
  </View>;
}

function MiniTimeline({ snapshot, onSeek, visible }: { snapshot: PlaybackSnapshot; onSeek: PlayerCommands['seek']; visible: boolean }) {
  const [drag, setDrag] = useState<number>();
  const duration = Number.isFinite(snapshot.durationSeconds) ? Math.max(0, snapshot.durationSeconds) : 0;
  const position = Math.min(duration, Math.max(0, snapshot.positionSeconds || 0));
  return <View style={styles.wideTimeline}>
    <PlaybackSlider style={styles.miniSlider} minimumValue={0} maximumValue={duration || 1} value={drag ?? position}
      identity={snapshot.queue[snapshot.index]!.id} playing={visible && drag === undefined && snapshot.status === 'playing'} rate={snapshot.controls?.rate}
      accessibilityLabel="Playback position" disabled={!duration} step={1} onSlidingStart={setDrag} onValueChange={setDrag}
      onSlidingComplete={value => { void onSeek(value).finally(() => setDrag(undefined)); }} />
    <Label tone="secondary" numberOfLines={1} style={styles.time}>{durationLabel(drag ?? position)} / {durationLabel(duration)}</Label>
  </View>;
}

export function LiveMiniPlayer(props: Omit<React.ComponentProps<typeof MiniPlayer>, 'snapshot'>) {
  const begin=useBeginPlayerMotion();
  const open=useCallback(() => { begin?.(true); props.onExpand(); },[begin,props.onExpand]);
  return <MiniPlayer {...props} onExpand={open} snapshot={usePlayback(props.visible === false ? 'browse' : 'live')} />;
}

export const MiniPlayer = memo(function MiniPlayer({ snapshot, commands, onExpand, expanded = false, visible = true }: {
  snapshot: PlaybackSnapshot; commands: PlayerCommands; onExpand: () => void; expanded?: boolean; visible?: boolean;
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
    <View style={styles.compactSongRail}><SongRail identity={identity} compact seconds={snapshot.positionSeconds}
      duration={snapshot.durationSeconds} running={visible && playing} rate={controls.rate} /></View>;
  return <View style={[styles.mini,{backgroundColor:colors.text+'0E',borderTopColor:colors.text+'28'}]}>
    <View style={styles.miniBody}>
      <MotionPressable pressScale={.985} accessibilityRole="button" accessibilityLabel={`Open player. ${item.title}${item.artist ? `, ${item.artist}` : ''}`} onPress={onExpand} style={styles.miniOpen}>
        <MotionScene variant="artwork" destination={identity}><Artwork mediaKind={item.mediaKind} title={copy.title} uri={item.artworkUri} size={51} style={{borderRadius:16}} release={copy.release} kind={item.artworkRef?.kind} entityId={copy.coverId} albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId} /></MotionScene>
        <MotionScene destination={identity} style={styles.miniCopy}>
          <Label numberOfLines={1} style={styles.miniTitle}>{copy.title}</Label>
          {!expanded && !spoken && !busy ? progress : <Label numberOfLines={1} style={styles.miniSubtitle}>{busy ? 'Connecting to audio…' : copy.subtitle}</Label>}
        </MotionScene>
      </MotionPressable>
      {expanded && (spoken ? <MotionPressable accessibilityRole="button" accessibilityLabel={`Skip backward ${controls.skipBackwardSeconds} seconds`} onPress={skipBack} style={styles.miniTransport}><Label style={styles.skipLabel}>−{controls.skipBackwardSeconds}s</Label></MotionPressable>
        : <IconButton name="previous" label="Previous track" onPress={() => void commands.previous()} disabled={snapshot.index <= 0 && snapshot.positionSeconds < 3 && !controls.shuffle && controls.repeat !== 'all'} />)}
      {busy ? <View style={styles.busyControl}><ActivityIndicator color={colors.accent} accessibilityLabel="Loading audio" /></View>
        : <MotionPressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'} onPress={() => void (playing ? commands.pause() : commands.play())}
          style={styles.miniTransport}><View style={[styles.miniButton,{backgroundColor:colors.accent}]}><TransportGlyph name={playing ? 'pause' : 'play'} color={colors.onAccent} size={20} /></View></MotionPressable>}
      {expanded && spoken ? <MotionPressable accessibilityRole="button" accessibilityLabel={`Skip forward ${controls.skipForwardSeconds} seconds`} onPress={skipAhead} style={styles.miniTransport}><Label style={styles.skipLabel}>+{controls.skipForwardSeconds}s</Label></MotionPressable>
        : <NextTrack mini onPress={() => void commands.next()} disabled={snapshot.index+1 >= snapshot.queue.length && !controls.shuffle && controls.repeat !== 'all'}/>}
      {expanded && <MiniTimeline key={identity} snapshot={snapshot} visible={visible} onSeek={value => commands.seek(value)} />}
    </View>
  </View>;
});

export function PlayerPanel({ snapshot, commands, onCredit, onDownload, onSave, musicDeletion, bookDeletion, intelligence, onClose, onQueue, onSleeve, expanded = false, visible = true, chapter, book, onMarkComplete, bookmarks, savedPlaces }: {
  snapshot: PlaybackSnapshot; commands: PlayerCommands; onClose?: () => void; onQueue: () => void; expanded?: boolean; visible?: boolean;
  onSleeve?: (sleeve: OpenSleeve) => void;
  chapter?: { title: string; endSeconds: number }; book?: SpokenSelection; onMarkComplete?: () => Promise<void>;
  intelligence?: IntelligenceApi;
  musicDeletion?: MusicDeletion; bookDeletion?: MusicDeletion;
  bookmarks?: BookmarkContext; savedPlaces?: SavedPlacesContext; onCredit?: OpenCredit; onDownload?: (id: string) => void; onSave?: (id: string) => void;
}) {
  const { colors, material: glass, solidSurfaces } = useCadenceTheme();
  const { fontScale, height, width: windowWidth } = useWindowDimensions();
  const [size,setSize]=useState({width:Math.min(windowWidth-32,620),height:height-190});
  const width=size.width;
  const [seeking, setSeeking] = useState(false);
  const [seekValue, setSeekValue] = useState(0);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [chapterError, setChapterError] = useState(false);
  const [optionsSection, setOptionsSection] = useState<PlaybackSection>();
  const timeline = useMemo(() => bookTimeline(book), [book]);
  const item = snapshot.queue[snapshot.index];
  const source = usePlayerSource(item);
  const artKey = JSON.stringify([source.scope, item?.mediaKind, item?.id, item?.artworkUri, item?.artworkRef]);
  const suppliedCover = localLightSource(item?.artworkUri);
  const [backdrop, setBackdrop] = useState<{ key: string; uri?: string }>();
  const displayedCover = backdrop?.key === artKey ? backdrop.uri : suppliedCover;
  const onCover = useCallback((uri?: string) => {
    setBackdrop(previous => {
      const displayed = previous?.key === artKey ? previous.uri : suppliedCover;
      return displayed === uri ? previous : { key: artKey, uri };
    });
  }, [artKey, suppliedCover]);
  const controls = snapshot.controls ?? DEFAULT_CONTROLS;
  const busy = snapshot.status === 'loading' || snapshot.status === 'buffering';
  const duration = Number.isFinite(snapshot.durationSeconds) ? Math.max(0, snapshot.durationSeconds) : 0;
  const position = Number.isFinite(snapshot.positionSeconds) ? Math.max(0, Math.min(duration || snapshot.positionSeconds, snapshot.positionSeconds)) : 0;
  if (!item) return <View style={styles.player}>{onClose && <View style={styles.playerHeader}><IconButton name="down" label="Close player" onPress={onClose} /></View>}
    <View style={styles.noPlayer}><Icon name="music" size={40} color={colors.secondary} /><Title style={styles.noPlayerTitle}>Nothing playing</Title><Label tone="secondary" style={styles.centered}>Choose something from your library to start listening.</Label></View></View>;
  const isBook = item.mediaKind === 'audiobook', music = item.mediaKind === 'music';
  const shuffled = music && controls.shuffle;
  const repeatSong = music && controls.repeat === 'one';
  const repeatQueue = music && controls.repeat === 'all';
  const queuedPreview = previewIndices(snapshot.index, snapshot.queue.length, shuffled, music ? controls.repeat : 'off');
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
  const marks = isBook ? item.bookTiming?.starts : undefined;
  const markedBook = activeBook ? timeline.hasChapterMarks : !!marks?.length;
  const sectionName = markedBook ? 'Chapter' : 'Part';
  const chapterIndex = chapters.findLastIndex(c => c.partId === item.id && position >= c.start);
  const currentChapter = chapters[chapterIndex];
  // Restored native queues can have chapter offsets before book metadata arrives.
  const markIndex = marks?.findLastIndex(mark => mark <= position) ?? -1;
  const start = currentChapter?.start ?? marks?.[markIndex] ?? 0;
  const end = currentChapter?.end ?? marks?.[markIndex + 1] ?? duration;
  const displayPosition = seeking ? seekValue : position;
  const offset = timeline.offsets.get(item.id);
  const elapsedBook = offset === undefined ? undefined : offset + displayPosition;
  const openChapter = async (selected: Pick<BookChapter, 'partId' | 'start'>, play = true) => {
    setChapterError(false);
    try {
      if (selected.partId === item.id) {
        await commands.seek(selected.start);
        if (play) await commands.play();
      } else if (bookmarks) {
        await bookmarks.jump(selected.partId, selected.start * 1000, play);
      } else {
        const index = snapshot.queue.findIndex(entry => entry.id === selected.partId);
        if (index < 0 || !commands.selectQueueItem) throw Error();
        await commands.selectQueueItem(index, selected.partId, play, selected.start);
      }
      setChaptersOpen(false);
    } catch { setChapterError(true); }
  };
  const unit = isBook ? sectionName.toLowerCase() : music ? 'song' : 'episode';
  const adjacent = (direction: -1 | 1) => {
    if (currentChapter) {
      for (let i = chapterIndex + direction; i >= 0 && i < chapters.length; i += direction) {
        if (chapters[i]!.available) return chapters[i];
      }
      return;
    }
    const mark = marks?.[markIndex + direction];
    if (mark !== undefined) return { partId: item.id, start: mark };
    const other = snapshot.queue[snapshot.index + direction];
    if (isBook && other?.mediaKind === 'audiobook') return { partId: other.id, start: direction === -1 ? other.bookTiming?.starts.at(-1) ?? 0 : 0 };
  };
  const previousChapter = isBook ? adjacent(-1) : undefined;
  const nextChapter = isBook ? adjacent(1) : undefined;
  const hasPrevious = previousChapter || (!currentChapter && (snapshot.index > 0 || shuffled || repeatQueue));
  const move = (direction: -1 | 1) => {
    const target = direction === -1 ? previousChapter : nextChapter;
    if (target) return openChapter(target, snapshot.status === 'playing');
    return direction === -1 ? commands.previous() : commands.next();
  };
  const backButton = <RestartButton identity={JSON.stringify([item.mediaKind, item.id, snapshot.index, start])} unit={unit}
    onRestart={() => commands.seek(start)} onPrevious={hasPrevious ? () => move(-1) : undefined} />;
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
  const artWidth = music ? musicArtSize(width+2,size.height+2) : Math.max(80,Math.min(width*.75,height*(isBook ? .32:.37),expanded ? 310:360));
  const artHeight = isBook ? Math.round(artWidth * 1.18) : artWidth;
  const cover = <Artwork mediaKind={item.mediaKind} uri={item.artworkUri} release={copy.release}
    kind={activeBook?.entity?.kind === 'books' ? 'books' : item.artworkRef?.kind}
    entityId={activeBook?.entity?.kind === 'books' ? activeBook.entity.id : copy.coverId}
    albumId={item.artworkAlbumId} albumTrackId={item.catalogSource?.trackId} title={copy.title} size={artWidth}
    style={[styles.heroArt, {height:artHeight,borderRadius:music ? 20 : 14}]} fit={isBook ? 'contain' : 'cover'} onDisplay={isBook ? undefined : onCover} />;
  const chapterTitle = currentChapter?.title || chapter?.title;
  const ordinal = chapterIndex >= 0 ? chapterIndex + 1 : item.bookTiming && markIndex >= 0 ? item.bookTiming.firstChapter + markIndex : undefined;
  const chapterNumber = ordinal === undefined ? undefined : sectionName + ' ' + ordinal;
  const deckTitle = chapterNumber && chapterTitle && chapterTitle !== chapterNumber ? chapterNumber + ' · ' + chapterTitle : chapterTitle || chapterNumber;
  const timerChapter = markedBook && end > start && (chapterTitle || chapterNumber)
    ? { title: chapterTitle || chapterNumber!, endSeconds: end } : chapter;
  const sleepActive = controls.sleep?.mode && controls.sleep.mode !== 'off';
  const identity = <><Title style={music ? styles.musicTitle : styles.trackTitle}>{copy.title}</Title><Label tone="secondary" style={music ? styles.musicArtist : styles.artist}>{copy.subtitle}</Label></>;
  const moving = visible && !optionsSection && !chaptersOpen && snapshot.status === 'playing';

  return <View style={[styles.player,!music && {backgroundColor:colors.background}]} onLayout={event => {const {width,height}=event.nativeEvent.layout;setSize(old => old.width===width && old.height===height ? old : {width,height});}}>
    {!music && <MidnightBackdrop animate={visible}>
      {!music && !solidSurfaces && !isBook && displayedCover && <ArtworkAtmosphere uri={displayedCover} />}
    </MidnightBackdrop>}
    <View style={[styles.playerHeader, music && styles.musicHeader]}>
      {onClose ? <IconButton name="down" label="Close player" onPress={onClose} /> : null}
      {music ? <Label numberOfLines={1} style={styles.nowPlayingLabel}>NOW PLAYING</Label>
        : <><View style={styles.headerSpace}/><CastOutputButton/></>}
      {isBook && chapters.length > 0 && <IconButton name="queue" label={`Open ${sectionName.toLowerCase()} list`} onPress={() => setChaptersOpen(true)} />}
      {!music && bookmarks && <Bookmarks compact context={bookmarks} />}
      <IconButton name="more" label="Playback settings" onPress={() => setOptionsSection('all')} />
    </View>
    <SheetScrollView contentContainerStyle={[styles.playerScroll,music && styles.musicScroll]} showsVerticalScrollIndicator={false}>
      <View style={[styles.hero, music ? styles.musicHero : {paddingTop:Math.min(48,height*.043)}]}>{music
        ? <RestingArtwork><VividSleeve size={artWidth}>{cover}</VividSleeve></RestingArtwork>
        : <MotionScene variant="artwork" destination={item.mediaKind + ':' + item.id}>{cover}</MotionScene>}</View>
      <MotionScene destination={item.id} style={[styles.titleRow,music && styles.musicTitleRow]}>
        {music && item.artist && onCredit ? <MotionPressable accessibilityRole="button" accessibilityLabel={`View artist ${item.artist}`} accessibilityHint={copy.title}
          style={[styles.trackIdentity,music && styles.musicIdentity]} onPress={() => onCredit(item, 'artist')}>{identity}</MotionPressable> : <View style={[styles.trackIdentity,music && styles.musicIdentity]}>{identity}</View>}
        {onSave && music && <MotionPressable accessibilityRole="button" accessibilityLabel={`Save ${item.title}`} onPress={() => onSave(item.id)} style={styles.deskControl}><TransportGlyph name="heart" color={colors.accent} size={24}/></MotionPressable>}
      </MotionScene>
      <View style={music ? styles.musicDeck : [glass.panel,styles.deck]}>
        {isBook && deckTitle && <Label style={styles.chapterTitle}>{deckTitle}</Label>}
        <View style={styles.timeline}>
        <PlaybackSlider
          straight={music} identity={item.mediaKind + ':' + item.id} playing={!seeking && moving} rate={controls.rate}
          style={music ? styles.musicSlider : styles.slider} minimumValue={start} maximumValue={Math.max(start + 1, end)} step={1}
          value={Math.max(start, Math.min(end, displayPosition))} disabled={end <= start || snapshot.status === 'loading'}
          accessibilityLabel="Playback position" accessibilityValue={{ min: start, max: Math.max(start + 1, end), now: Math.max(start, Math.min(end, displayPosition)), text: `${durationLabel(Math.max(0, displayPosition - start))} of ${end > start ? durationLabel(end - start) : 'unknown duration'}` }}
          onSlidingStart={value => { setSeekValue(value); setSeeking(true); }} onValueChange={setSeekValue}
          onSlidingComplete={value => { void commands.seek(value).finally(() => setSeeking(false)); }}
        />
          <View style={styles.times}>
            <Label tone="secondary" style={styles.time}>{isBook ? (chapterNumber ? sectionName : 'Audio') + ' · ' : ''}{durationLabel(Math.max(0, displayPosition - start))}</Label>
            <Label tone="secondary" style={styles.time}>{end > start ? durationLabel(end - start) : '—'}</Label>
          </View>
          {isBook && timeline.duration && elapsedBook !== undefined ? <View accessibilityRole="progressbar" accessibilityLabel="Book progress"
            accessibilityValue={{ min: 0, max: 100, now: Math.min(100, Math.round(100 * elapsedBook / timeline.duration)) }}>
            <Label style={styles.bookTime}>Book · {durationLabel(elapsedBook)} / {durationLabel(timeline.duration)}</Label>
          </View> : null}
        </View>
        <View style={[styles.transport, music && styles.musicTransport]}>
          {music ? <ModeButton icon="shuffle" caption="Shuffle" label={`Shuffle ${shuffled ? 'on' : 'off'}`} active={shuffled}
            onPress={() => void commands.setShuffle?.(!shuffled)} /> : backButton}
          {music ? backButton :
            <SkipButton seconds={controls.skipBackwardSeconds} onPress={() => void (commands.skipBackward ? commands.skipBackward() : commands.seek(Math.max(0, position - controls.skipBackwardSeconds)))} />}
          <MotionPressable accessibilityRole="button" accessibilityLabel={busy ? 'Audio is loading' : snapshot.status === 'playing' ? 'Pause' : 'Play'} accessibilityState={{ disabled: busy, busy }} disabled={busy}
            onPress={() => void (snapshot.status === 'playing' ? commands.pause() : commands.play())}
            style={[styles.playButton, { backgroundColor: colors.accent }]}>
            {busy ? <ActivityIndicator color={colors.onAccent} /> : snapshot.status === 'playing'
              ? <View style={styles.pauseGlyph}><View style={[styles.pauseBar, {backgroundColor: colors.onAccent}]} /><View style={[styles.pauseBar, {backgroundColor: colors.onAccent}]} /></View>
              : <View style={[styles.playGlyph, {borderLeftColor: colors.onAccent}]} />}
          </MotionPressable>
          {music ? <NextTrack onPress={() => void commands.next()} disabled={snapshot.index+1 >= snapshot.queue.length && !controls.shuffle && controls.repeat !== 'all'}/> :
            <SkipButton forward seconds={controls.skipForwardSeconds} onPress={() => void (commands.skipForward ? commands.skipForward() : commands.seek(position + controls.skipForwardSeconds))} />}
          {music ? <ModeButton icon="repeat" caption={repeatSong ? 'One' : repeatQueue ? 'Queue' : 'Repeat'}
            label={repeatSong ? 'Repeat song' : repeatQueue ? 'Repeat queue' : 'Repeat off'} active={repeatSong || repeatQueue}
            hint={repeatSong ? 'Turns repeat off' : repeatQueue ? 'Repeats this song' : 'Repeats this queue'}
            onPress={() => void commands.setRepeat?.(repeatSong ? 'off' : repeatQueue ? 'one' : 'all')} /> :
            <IconButton name="next" label={`Next ${unit}`} size={24} onPress={() => void move(1)}
              disabled={!nextChapter && (!!currentChapter || snapshot.index + 1 >= snapshot.queue.length)} />}
        </View>
        {!music && <View style={[styles.spokenTools, {borderTopColor: colors.border}]}>
          <MotionPressable accessibilityRole="button" accessibilityLabel={`Speed: ${controls.rate} times`} onPress={() => setOptionsSection('speed')}
            style={styles.toolButton}><Label style={styles.speed}>{controls.rate}× speed</Label></MotionPressable>
          <MotionPressable accessibilityRole="button" accessibilityLabel={`Sleep timer: ${sleepActive ? 'on' : 'off'}`} onPress={() => setOptionsSection('sleep')}
            style={styles.toolButton}><Icon name="moon" size={17} color={sleepActive ? colors.accent : colors.secondary} /><Label tone={sleepActive ? 'accent' : 'secondary'} style={styles.speed}>Sleep timer</Label></MotionPressable>
        </View>}
      </View>
      {music && <View style={[styles.musicMeta,{marginBottom:Math.max(18,size.height-67-artWidth-266)}]}>
        <CastOutputButton showRoute/><View style={styles.headerSpace}/>
        {bookmarks && <Bookmarks compact context={bookmarks}/>}
        {onSleeve && <IconButton name="book" label="Open album sleeve" onPress={() => onSleeve({item,artwork:displayedCover})}/>}
        <IconButton name="queue" label={`View queue, ${snapshot.queue.length} items`} onPress={onQueue}/>
      </View>}
      {music && item.artist && <PlayerArtistCard artist={item.artist} artistId={source.record?.artist?.name === item.artist ? source.record.artist.id : undefined}
        onOpen={onCredit ? () => onCredit(item, 'artist') : undefined} />}
      <View style={[glass.panel, styles.deskSheet]}>
        <View style={styles.sheetHeading}>
          <MotionPressable accessibilityRole="button" accessibilityLabel={isBook && chapters.length ? `View all ${sectionName.toLowerCase()}s` : 'View queue'}
            onPress={isBook && chapters.length ? () => setChaptersOpen(true) : onQueue} style={styles.sheetAction}>
            <View style={[styles.sheetLabels, width / fontScale < 320 && styles.sheetLabelsStacked]}>
              <Label style={styles.sheetTitle}>{isBook && chapters.length ? `${sectionName}s (${chapters.length})` : shuffled && !repeatSong ? 'In this queue' : 'Up next'}</Label>
              {!isBook && <Label tone="secondary" style={styles.sheetMeta}>{repeatSong ? 'Repeating song' : shuffled ? `Shuffle on · ${snapshot.queue.length} tracks` : repeatQueue ? 'Repeating queue' : Math.max(0, snapshot.queue.length - snapshot.index - 1)}</Label>}
            </View>
            <Icon name="chevron" size={16} color={colors.secondary} /></MotionPressable>
          {isBook && chapters.length > 0 && <IconButton name="queue" label="View queue" onPress={onQueue} />}
        </View>
        {isBook && chapters.length ? chapters.slice(previewStart, previewStart + 4).map((c, index) => chapterRow(c, previewStart + index)) :
          queuedPreview.map(index =>
            <QueueRow key={snapshot.queue[index]!.id + ':' + index} compact item={snapshot.queue[index]!} playing={false} index={index} onSelect={commands.selectQueueItem} />)}
        {!(isBook && chapters.length) && !shuffled && !queuedPreview.length && <Label tone="secondary" style={styles.endOfQueue}>End of queue</Label>}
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
      {music && visible && mediaId && intelligence &&
        <RecordingComparison key={mediaId} api={intelligence} kind="track" id={mediaId} />}
      {music && (mediaId || item.artworkTrackId) ? <ListeningDetails kind="track" trackId={mediaId ?? item.artworkTrackId!}
        title={item.title} artist={item.artist ?? ''} album={item.albumTitle ?? ''} duration={item.durationSeconds} /> : null}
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

function NextTrack({onPress,disabled,mini=false}:{onPress:() => void;disabled:boolean;mini?:boolean}) {
  const {colors}=useCadenceTheme();
  return <MotionPressable accessibilityRole="button" accessibilityLabel="Next track" accessibilityState={{disabled}} disabled={disabled}
    hitSlop={mini ? 6 : 0} onPress={onPress} style={[mini ? styles.miniNext : styles.deskControl,{opacity:disabled ? .4 : 1}]}>
    <TransportGlyph name="next" color={colors.text} size={mini ? 21 : 28}/>
  </MotionPressable>;
}

function RestartButton({identity, unit, onRestart, onPrevious}: {
  identity: string; unit: string; onRestart: () => Promise<void>; onPrevious?: () => Promise<void>;
}) {
  const {colors} = useCadenceTheme();
  const firstPress = useRef<{time: number; previous: () => Promise<void>} | undefined>(undefined);
  useLayoutEffect(() => { firstPress.current = undefined; }, [identity]);
  const previous = () => {
    firstPress.current = undefined;
    void onPrevious?.();
  };
  const press = () => {
    const now = performance.now();
    const first = firstPress.current;
    if (onPrevious && first && now - first.time <= 600) {
      firstPress.current = undefined;
      // Seeking can briefly report buffering. Keep the play/pause intent from the first tap.
      void first.previous();
    } else {
      firstPress.current = onPrevious && {time: now, previous: onPrevious};
      void onRestart();
    }
  };
  return <MotionPressable accessibilityRole="button" accessibilityLabel={`Restart ${unit}`}
    accessibilityHint={onPrevious ? `Press twice quickly for the previous ${unit}` : undefined}
    accessibilityActions={onPrevious ? [{name: 'previous', label: `Previous ${unit}`}] : undefined}
    onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'previous') previous(); }}
    onPress={press} style={styles.deskControl}>
    <TransportGlyph name="previous" color={colors.text} size={28} />
  </MotionPressable>;
}

function ModeButton({icon, caption, label, active, hint, onPress}: {
  icon: 'shuffle' | 'repeat'; caption: string; label: string; active: boolean; hint?: string; onPress: () => void;
}) {
  const {colors} = useCadenceTheme();
  return <MotionPressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
    accessibilityState={{selected: active}} style={styles.modeButton} onPress={onPress}>
    <Icon name={icon} size={20} color={active ? colors.accent : colors.text} />
    {icon === 'repeat' && caption === 'One' && <Label tone={active ? 'accent' : 'secondary'} style={styles.modeCaption}>1</Label>}
  </MotionPressable>;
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

function LivePlayerPanel({ atPosition, ...props }: Omit<React.ComponentProps<typeof PlayerPanel>, 'snapshot'> & { atPosition?: ListeningPresentation['atPosition'] }) {
  const snapshot = usePlayback(props.visible === false ? 'browse' : 'live');
  return <PlayerPanel {...props} {...atPosition?.(snapshot)} snapshot={snapshot} />;
}

export function PlayerModal({ visible, onClose, snapshot, commands, onCredit, onDownload, onSave, musicDeletion, bookDeletion, intelligence, atPosition, chapter, book, onMarkComplete, bookmarks, savedPlaces, gatefold }: {
  atPosition?: ListeningPresentation['atPosition'];
  gatefold?: GatefoldAdapter;
  visible: boolean; onClose: () => void; snapshot: PlaybackSnapshot; commands: PlayerCommands;
  chapter?: { title: string; endSeconds: number }; book?: SpokenSelection; onMarkComplete?: () => Promise<void>;
  intelligence?: IntelligenceApi;
  musicDeletion?: MusicDeletion; bookDeletion?: MusicDeletion;
  bookmarks?: BookmarkContext; savedPlaces?: SavedPlacesContext; onCredit?: OpenCredit; onDownload?: (id: string) => void; onSave?: (id: string) => void;
}) {
  const [showQueue, setShowQueue] = useState(false);
  const [opened, setOpened] = useState<{ sleeve: OpenSleeve; adapter: GatefoldAdapter }>();
  const sleeve = opened && opened.adapter === gatefold ? opened.sleeve : undefined;
  const openSleeve = useCallback((selected: OpenSleeve) => {
    if (gatefold) setOpened({ sleeve: selected, adapter: gatefold });
  }, [gatefold]);
  const closeSleeve = useCallback(() => setOpened(undefined), []);
  const resetSheets = useCallback(() => { setShowQueue(false); setOpened(undefined); }, []);
  const begin=useBeginPlayerMotion();
  const closePlayer = useCallback(() => { begin?.(false);resetSheets();onClose(); }, [begin,resetSheets,onClose]);
  useLayoutEffect(() => {
    if (!visible) resetSheets();
    else if (opened && opened.adapter !== gatefold) closeSleeve();
  }, [visible, resetSheets, opened, gatefold, closeSleeve]);
  return <>
      <LivePlayerPanel visible={visible && !showQueue && !sleeve} onSleeve={gatefold ? openSleeve : undefined} atPosition={atPosition}
        intelligence={intelligence} musicDeletion={musicDeletion} bookDeletion={bookDeletion} book={book} onSave={onSave} onDownload={onDownload} onCredit={onCredit}
        commands={commands} onClose={closePlayer} onQueue={() => setShowQueue(true)} chapter={chapter} onMarkComplete={onMarkComplete}
        bookmarks={bookmarks} savedPlaces={savedPlaces} />
      <QueueModal visible={showQueue && visible} snapshot={snapshot} onClose={() => setShowQueue(false)} onSelect={commands.selectQueueItem} />
      {visible && sleeve && gatefold && <GlassSheet fullScreen onRequestClose={closeSleeve} accessibilityLabel="Close album sleeve">
        <AlbumGatefold sleeve={sleeve} adapter={gatefold} snapshot={snapshot} onClose={closeSleeve}
          onPlayPause={() => void (snapshot.status === 'playing' ? commands.pause() : commands.play())} onNext={() => void commands.next()} />
      </GlassSheet>}
  </>;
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
  modeButton: { minWidth: 48, minHeight: 48, borderRadius: 14, paddingHorizontal: 3, paddingVertical: 3, gap: 2, alignItems: 'center', justifyContent: 'center' },
  modeCaption: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  spokenTools: { marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around' },
  toolButton: { minHeight: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  speed: { fontSize: 14, fontWeight: '600' },
  mini: { borderRadius:25, borderTopWidth:1, overflow:'hidden' },
  wideTimeline: { flex: .7, flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 12 },
  miniTransport: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }, miniSlider: { flex: 1, minWidth: 55, height: 48 },
  miniBody: {minHeight:68,flexDirection:'row',alignItems:'center',paddingLeft:9,paddingRight:2,gap:0},
  compactSongRail:{height:16,overflow:'hidden',marginTop:4},
  miniNext:{minHeight:48,width:35,alignItems:'center',justifyContent:'center'},
  miniButton:{height:42,width:42,borderRadius:21,alignItems:'center',justifyContent:'center'},
  miniOpen: { flex: 1, minHeight:48,flexDirection:'row',alignItems:'center',gap:12},
  miniCopy: { flex: 1, minWidth: 0 },
  miniTitle: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  miniSubtitle: { fontSize: 12, lineHeight: 18 },
  busyControl: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
  player: { flex: 1, minWidth: 0 },
  playerHeader: { minHeight: 50, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerSpace: { flex: 1 },
  nowPlayingLabel: {flex:1,textAlign:'center',fontSize:11,lineHeight:16,letterSpacing:1.8,fontWeight:'800'},
  musicHeader:{height:66,paddingHorizontal:12,justifyContent:'space-between'},
  musicScroll:{paddingHorizontal:23},musicHero:{paddingTop:0,marginBottom:26},
  musicTitleRow:{justifyContent:'space-between',marginBottom:6,marginRight:-13},
  musicIdentity:{flex:1,alignItems:'flex-start',minWidth:48,minHeight:48},
  musicTitle:{alignSelf:'stretch',fontSize:25,lineHeight:31,letterSpacing:-.7,fontWeight:'700',textAlign:'left'},
  musicArtist:{fontSize:16,lineHeight:22,textAlign:'left'},
  musicDeck:{paddingTop:2},musicSlider:{height:30,width:'100%'},
  linearRail:{position:'absolute',left:0,right:0,top:18,height:5,borderRadius:3},linearFill:{height:5,borderRadius:3},
  linearThumb:{position:'absolute',right:-6,top:-3.5,width:12,height:12,borderRadius:6},nativeSeek:{position:'absolute',left:-16,right:-16,top:-3,height:48},
  musicTransport:{marginTop:8,marginHorizontal:-16},musicMeta:{marginTop:12,marginLeft:-12,marginRight:-9,flexDirection:'row',alignItems:'center',minHeight:48},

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
