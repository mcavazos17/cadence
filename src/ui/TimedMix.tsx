import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MediaRowsSkeleton } from './LoadingSkeleton';
import { BackHandler, Image, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { FlatList } from './DockScroll';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { Track } from '../session/client';
import { budgetError, buildTimedMix, MAX_MIX_MINUTES, MINUTE_MS, mixDuration, pinTimedCloser, timedLibrary, type TimedTrack } from '../listening/timed-mix';
import { ActionButton, Artwork, durationLabel, IconButton, Label, Notice, Title } from './components';
import { GlassSheet, SheetFlatList, SheetScrollView } from './GlassSheet';
import { Icon, type IconName } from './Icons';
import { MotionPressable } from './Motion';
import { SheetConfirmation } from './SheetConfirmation';
import { useCadenceTheme } from './theme';

export interface TimedMixActions {
  load(active: () => boolean): Promise<readonly Track[]>;
  play(tracks: readonly Track[], active: () => boolean): Promise<void>;
}

const initialMinutes = 23;
const presets = [10, 15, 23, 30, 45];
const stripes = ['#D7B3F0', '#FFC19F', '#A9CBB8', '#98B5D7', '#D993AA', '#B7A2C4'];
const clock = (ms: number) => durationLabel(ms / 1000);
const songCount = (n: number) => n + (n === 1 ? ' song' : ' songs');

function ToolButton({ label, icon, onPress, disabled = false }: { label: string; icon: IconName; onPress(): void; disabled?: boolean }) {
  const { colors } = useCadenceTheme();
  return <MotionPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[styles.tool, { opacity: disabled ? .45 : 1 }]}>
    <Icon name={icon} color={colors.accent} size={17} /><Label tone="accent" style={styles.toolText}>{label}</Label>
  </MotionPressable>;
}

function BudgetCard({ minutes, mix, wide, onEdit, locked }: { minutes: number; mix: readonly TimedTrack[]; wide: boolean; onEdit(): void; locked: boolean }) {
  const { colors } = useCadenceTheme();
  const total = mixDuration(mix);
  const remaining = minutes * MINUTE_MS - total;
  return <View style={styles.budgetSection}>
    <MotionPressable accessibilityRole="button" accessibilityLabel={'Edit listening time, ' + minutes + ' minutes'} accessibilityState={{disabled:locked}}
      disabled={locked} onPress={onEdit} style={[styles.hero, wide && styles.wideHero]}>
      <Image accessible={false} source={require('../../assets/weekly-session.jpg')} resizeMode="cover" style={styles.heroImage} />
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%" accessible={false}>
          <Defs><LinearGradient id="budgetShade" x1="0%" y1={wide ? '100%' : '0%'} x2={wide ? '0%' : '100%'} y2="0%">
            <Stop offset="0" stopColor="#271B2B" stopOpacity=".99" /><Stop offset=".45" stopColor="#271B2B" stopOpacity=".87" />
            <Stop offset="1" stopColor="#271B2B" stopOpacity=".16" />
          </LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#budgetShade)" />
        </Svg>
      </View>
      <Label style={styles.heroLead}>I have</Label>
      <View style={styles.amount}><Label style={styles.amountValue}>{minutes}</Label><Label style={styles.amountUnit}>{minutes === 1 ? 'minute.' : 'minutes.'}</Label></View>
      <View style={styles.editChip}><Label style={styles.editText}>Edit time</Label></View>
    </MotionPressable>
    <View accessible accessibilityLabel={clock(total) + ' of ' + clock(minutes * MINUTE_MS) + ', ' + (remaining ? clock(remaining) + ' remaining' : 'exact fit')}>
      <View style={[styles.meter, { backgroundColor: colors.raised }]}>
        {mix.map((track, index) => <View key={track.id} style={{ width: (track.durationMs / (minutes * MINUTE_MS) * 100 + '%') as `${number}%`, backgroundColor: stripes[index % stripes.length], borderRightWidth: 1, borderRightColor: colors.background }} />)}
      </View>
      <View style={styles.scale}><Label tone="secondary" style={styles.detail}><Label style={styles.detailStrong}>{clock(total)}</Label> of {clock(minutes * MINUTE_MS)}</Label>
        <Label tone="secondary" style={styles.detail}>{remaining ? (remaining < 1000 ? '<1s' : clock(remaining)) + ' left' : 'Exact fit'}</Label></View>
    </View>
  </View>;
}

function BudgetEditor({ minutes, closer, onClose, onSave }: { minutes: number; closer?: TimedTrack; onClose(): void; onSave(value: number): void }) {
  const { colors } = useCadenceTheme();
  const [input, setInput] = useState(String(minutes));
  const error = budgetError(input, closer);
  const adjust = (step: number) => setInput(String(Math.max(1, Math.min(MAX_MIX_MINUTES, (Number(input) || 0) + step))));
  return <GlassSheet onRequestClose={onClose} accessibilityLabel="Close listening time">
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheet}>
      <View style={styles.heading}><Title style={styles.sectionTitle}>Listening time</Title><IconButton name="close" label="Close listening time" onPress={onClose} /></View>
      <View style={styles.steppers}>
        <MotionPressable accessibilityRole="button" accessibilityLabel="Subtract one minute" onPress={() => adjust(-1)} style={[styles.step, { borderColor: colors.border }]}><Label style={styles.stepText}>−</Label></MotionPressable>
        <TextInput accessibilityLabel="Listening time in minutes" value={input} onChangeText={setInput} keyboardType="number-pad" maxLength={4}
          selectTextOnFocus style={[styles.minuteInput, { color: colors.text, backgroundColor: colors.background, borderColor: colors.border }]} />
        <MotionPressable accessibilityRole="button" accessibilityLabel="Add one minute" onPress={() => adjust(1)} style={[styles.step, { borderColor: colors.border }]}><Label style={styles.stepText}>+</Label></MotionPressable>
      </View>
      <View style={styles.presets}>{presets.map(value => <MotionPressable key={value} accessibilityRole="button" accessibilityLabel={value + ' minutes'}
        accessibilityState={{ selected: Number(input) === value }} onPress={() => setInput(String(value))}
        style={[styles.preset, { borderColor: Number(input) === value ? colors.accent : colors.border }]}>
        <Label tone={Number(input) === value ? 'accent' : 'secondary'}>{value}m</Label>
      </MotionPressable>)}</View>
      <Label accessibilityLiveRegion="polite" tone={error ? 'error' : 'secondary'}>{error ?? 'Whole songs only.'}</Label>
      <ActionButton label="Update preview" disabled={!!error} onPress={() => { if (!error) onSave(Number(input)); }} />
    </SheetScrollView>
  </GlassSheet>;
}

function CloserPicker({ tracks, minutes, onPick, onClose }: { tracks: readonly TimedTrack[]; minutes: number; onPick(song: TimedTrack): void; onClose(): void }) {
  const { colors } = useCadenceTheme();
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim().toLowerCase());
  const matches = useMemo(() => tracks.filter(song => song.durationMs <= minutes * MINUTE_MS && (!search ||
    song.title.toLowerCase().includes(search) || song.artist?.toLowerCase().includes(search))), [tracks, minutes, search]);
  return <GlassSheet onRequestClose={onClose} accessibilityLabel="Close closing song picker">
    <View style={styles.picker}>
      <View style={styles.heading}><Title style={styles.sectionTitle}>Choose a closing song</Title><IconButton name="close" label="Close closing song picker" onPress={onClose} /></View>
      <TextInput accessibilityLabel="Search closing songs" placeholder="Search songs or artists" placeholderTextColor={colors.secondary}
        value={query} onChangeText={setQuery} style={[styles.search, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />
      <Label tone="secondary" style={styles.detail}>Songs that fit within {minutes} {minutes === 1 ? 'minute' : 'minutes'}</Label>
      <SheetFlatList data={matches} keyExtractor={song => song.id} keyboardShouldPersistTaps="handled" initialNumToRender={8} windowSize={5}
        ListEmptyComponent={<Label tone="secondary" style={styles.empty}>No matching songs fit this time.</Label>}
        renderItem={({ item }) => <MotionPressable accessibilityRole="button" accessibilityLabel={'Choose ' + item.title + ' as closing song'} onPress={() => onPick(item)}
          style={[styles.songRow, { borderColor: colors.border }]}>
          <View style={styles.copy}><Label numberOfLines={2} style={styles.trackTitle}>{item.title}</Label>
            {item.artist && <Label tone="secondary" style={styles.detail}>{item.artist}</Label>}</View>
          <Label tone="secondary" style={styles.detail}>{clock(item.durationMs)}</Label>
        </MotionPressable>} />
    </View>
  </GlassSheet>;
}

interface Preview { minutes: number; seed: number; mix: TimedTrack[]; closer?: TimedTrack }

export function TimedMix({ actions, onBack, onOpenPlayer }: { actions: TimedMixActions; onBack(): void; onOpenPlayer?: () => void }) {
  const { colors } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const [paneWidth, setPaneWidth] = useState(width);
  const wide = paneWidth >= 590 && fontScale <= 1.35;
  const [library, setLibrary] = useState<TimedTrack[]>();
  const [error, setError] = useState<'load' | 'play'>();
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState<Preview>(() => ({ minutes: initialMinutes, seed: Date.now() >>> 0, mix: [] }));
  const [sheet, setSheet] = useState<'time' | 'closer' | 'confirm'>();
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const lifetime = useRef(0);
  const playLock = useRef(false);
  const { load, play } = actions;
  useLayoutEffect(() => {
    const generation = ++lifetime.current;
    const active = () => lifetime.current === generation;
    playLock.current = false;
    setStarted(false); setPlaying(false); setSheet(undefined); setError(undefined); setLibrary(undefined);
    void (async () => {
      try {
        const songs = await load(active);
        if (!active()) return;
        const eligible = timedLibrary(songs);
        setLibrary(eligible);
        setPreview(previous => ({ minutes: previous.minutes, seed: previous.seed, mix: buildTimedMix(eligible, previous.minutes, previous.seed) }));
      } catch {
        if (active()) setError('load');
      }
    })();
    return () => { lifetime.current++; };
  }, [load, retry]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => listener.remove();
  }, [onBack]);
  const rebuild = (minutes: number) => {
    if (!library || playLock.current) return;
    setPreview(previous => {
      const seed = previous.seed + 1;
      return { ...previous, minutes, seed, mix: buildTimedMix(library, minutes, seed, previous.closer) };
    });
    setStarted(false); setError(undefined); setSheet(undefined);
  };
  const pin = (song: TimedTrack, toggle: boolean) => {
    if (!library || playLock.current) return;
    setPreview(previous => {
      if (toggle && previous.closer?.id === song.id) return { ...previous, closer: undefined };
      return { ...previous, closer: song, mix: pinTimedCloser(library, previous.mix, song, previous.minutes, previous.seed) };
    });
    setStarted(false); setError(undefined); setSheet(undefined);
  };
  const start = async () => {
    if (playLock.current || !library || !preview.mix.length) return;
    playLock.current = true;
    const generation = lifetime.current;
    const active = () => lifetime.current === generation;
    setSheet(undefined); setPlaying(true); setError(undefined);
    try {
      await play(preview.mix, active);
      if (active()) setStarted(true);
    } catch {
      if (active()) setError('play');
    } finally {
      if (active()) { playLock.current = false; setPlaying(false); }
    }
  };
  const hero = <BudgetCard minutes={preview.minutes} mix={library ? preview.mix : []} wide={wide} onEdit={() => setSheet('time')} locked={playing || !library} />;
  const heading = <><View style={styles.heading}><Title style={styles.sectionTitle}>Queue preview</Title>
    <ToolButton label="Rebuild mix" icon="shuffle" onPress={() => rebuild(preview.minutes)} disabled={playing || !preview.mix.length || !library} /></View>
    {!!library && preview.mix.length > 0 && <View style={styles.closer}>
      <Label tone="secondary" accessibilityLiveRegion="polite" style={[styles.detail, styles.copy]}>{preview.closer ? 'Closing song · ' + preview.closer.title : 'Pin a song to play it last.'}</Label>
      <ToolButton label="Choose a closing song" icon="search" onPress={() => setSheet('closer')} disabled={playing} />
    </View>}</>;
  return <View style={styles.screen} onLayout={event => setPaneWidth(event.nativeEvent.layout.width)}>
    <View style={[styles.top, { borderColor: colors.border }]}>
      <IconButton name="back" label="Back from time mix" onPress={onBack} /><Title style={styles.pageTitle}>Time mix</Title>
      {onOpenPlayer && <ToolButton label="Now playing" icon="queue" onPress={onOpenPlayer} />}
    </View>
    <View style={[styles.layout, wide && styles.columns]}>
      {wide && <View style={styles.aside}>{hero}</View>}
      <View style={styles.preview}>
        <FlatList data={library ? preview.mix : []} keyExtractor={song => song.id} style={styles.list} initialNumToRender={8} windowSize={5}
          ListHeaderComponent={<>{!wide && hero}{heading}</>}
          renderItem={({ item }) => {
            const pinned = item.id === preview.closer?.id;
            return <View style={[styles.songRow, { borderColor: colors.border }]}>
              <Artwork entityId={item.id} albumTrackId={item.id} albumId={item.albumId} size={42} title={item.title} />
              <View style={styles.copy}><Label numberOfLines={2} style={styles.trackTitle}>{item.title}</Label>
                {(item.artist || pinned) && <Label tone={pinned ? 'accent' : 'secondary'} numberOfLines={2} style={styles.detail}>
                  {[item.artist, pinned && 'Pinned closer'].filter(Boolean).join(' · ')}</Label>}</View>
              <Label tone="secondary" style={styles.detail}>{clock(item.durationMs)}</Label>
              <MotionPressable accessibilityRole="button" accessibilityLabel={pinned ? 'Unpin ' + item.title : 'Pin ' + item.title + ' as closing song'}
                accessibilityState={{selected:pinned, disabled:playing}} disabled={playing} onPress={() => pin(item, true)}
                style={[styles.pin, pinned && { backgroundColor: colors.soft }]}><Icon name="bookmark" size={18} color={pinned ? colors.accent : colors.secondary} /></MotionPressable>
            </View>;
          }}
          ListEmptyComponent={error === 'load' ? <Notice error message="Your songs could not be loaded." actionLabel="Try again" action={() => setRetry(value => value + 1)} />
            : !library ? <MediaRowsSkeleton label="Loading songs for your mix" />
            : <Label style={styles.empty} tone="secondary">{library.length ? 'No whole song fits this time. Add a few minutes to build a mix.' : 'A time mix needs available songs with known lengths of up to two hours.'}</Label>}
          ListFooterComponent={<>
        {error === 'play' && <Notice error message="The mix could not start. Check playback and try again." />}
        <View style={styles.footer}>{started && <Label tone="secondary" accessibilityLiveRegion="polite" style={styles.detail}>Mix started with {preview.mix[0]?.title}.</Label>}
          <ActionButton icon={started && onOpenPlayer ? 'queue' : 'play'} label={started && onOpenPlayer ? 'Open now playing' : 'Play mix' + (library && preview.mix.length ? ' · ' + songCount(preview.mix.length) : '')}
            disabled={!library || !preview.mix.length} busy={playing} onPress={() => { if (started && onOpenPlayer) onOpenPlayer(); else setSheet('confirm'); }} /></View></>} />
      </View>
    </View>
    {sheet === 'time' && <BudgetEditor minutes={preview.minutes} closer={preview.closer} onClose={() => setSheet(undefined)} onSave={rebuild} />}
    {sheet === 'closer' && library && <CloserPicker tracks={library} minutes={preview.minutes} onPick={song => pin(song, false)} onClose={() => setSheet(undefined)} />}
    <SheetConfirmation visible={sheet === 'confirm'} title="Play this mix?" message={'Replace your current queue with ' + songCount(preview.mix.length) + ' (' + clock(mixDuration(preview.mix)) + '), starting with “' + (preview.mix[0]?.title ?? '') + '”?'}
      confirmLabel="Play this mix" cancelLabel="Keep current queue" onConfirm={() => void start()} onCancel={() => setSheet(undefined)} />
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 16, width: '100%', maxWidth: 1000, alignSelf: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 12 },
  pageTitle: { flex: 1, fontSize: 20, lineHeight: 27 }, layout: { flex: 1, minHeight: 0 }, columns: { flexDirection: 'row', gap: 22 },
  aside: { flex: .84, minWidth: 0 }, preview: { flex: 1.25, minWidth: 0 }, list: { flex: 1 },
  budgetSection: { gap: 12, paddingBottom: 14 }, hero: { minHeight: 177, borderRadius: 16, overflow: 'hidden', backgroundColor: '#372735', padding: 18, justifyContent: 'center', alignItems: 'flex-start' },
  wideHero: { minHeight: 263, justifyContent: 'flex-end' }, heroImage: { position: 'absolute', width: '115%', height: '110%', right: 0, top: 0 },
  heroLead: { fontSize: 16, fontWeight: '600', color: '#F3DFF2' }, amount: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 6 },
  amountValue: { fontSize: 72, lineHeight: 83, fontWeight: '700', letterSpacing: -4, color: '#FAEFF7', fontVariant: ['tabular-nums'] },
  amountUnit: { fontSize: 21, lineHeight: 26, fontWeight: '500', color: '#FAEFF7' },
  editChip: { borderColor: '#A794A1', borderWidth: 1, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 2, marginTop: 3 },
  editText: { color: '#FFF0E9', fontSize: 12, lineHeight: 18, fontWeight: '600' }, meter: { height: 8, borderRadius: 3, flexDirection: 'row', overflow: 'hidden' },
  scale: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  detail: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] }, detailStrong: { fontSize: 13, fontWeight: '700' },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 6 },
  sectionTitle: { fontSize: 23, lineHeight: 29, letterSpacing: -.7 }, tool: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 4 },
  toolText: { fontSize: 13, lineHeight: 19, fontWeight: '600' }, songRow: { minHeight: 57, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth },
  copy: { flex: 1, gap: 1 }, trackTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600' }, pin: { width: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  closer: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }, footer: { paddingTop: 7, paddingBottom: 8, gap: 4 }, empty: { paddingVertical: 18 },
  sheet: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 22, gap: 15 },
  picker: { flexShrink: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 18, gap: 8, paddingBottom: 16 },
  search: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16 },
  steppers: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  minuteInput: { borderWidth: 1, borderRadius: 12, minWidth: 96, fontSize: 40, textAlign: 'center', fontWeight: '600', paddingHorizontal: 8, paddingVertical: 3 },
  step: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1 }, stepText: { fontSize: 22 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }, preset: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9, borderWidth: 1, borderRadius: 10 },
});
