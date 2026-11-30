import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import type { PlaybackSnapshot, SleepTimerRequest } from '../contracts/playback';
import { DEFAULT_CONTROLS } from '../playback/controls';
import type { PlayerCommands } from './Player';
import { ActionButton, durationLabel, IconButton, Label, Title } from './components';
import { MotionPressable, MotionSelection } from './Motion';
import { useCadenceTheme } from './theme';

export function PlaybackOptions({ snapshot, commands, chapter, onMarkComplete, trigger }: { snapshot: PlaybackSnapshot; commands: PlayerCommands;
  trigger?: (open: () => void) => React.ReactNode;
  chapter?: { title: string; endSeconds: number }; onMarkComplete?: () => Promise<void> }) {
  const { colors } = useCadenceTheme();
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<'all' | 'sleep' | 'speed'>('all');
  const [sleepTitle, setSleepTitle] = useState<string>();
  const controls = snapshot.controls ?? DEFAULT_CONTROLS;
  const music = snapshot.queue[snapshot.index]?.mediaKind === 'music';
  const sleep = controls.sleep.mode === 'off' ? 'Off' : controls.sleep.mode === 'after' ? durationLabel(controls.sleep.remainingSeconds)
    : `${sleepTitle || 'End of current audio'}${controls.sleep.chapterEndSeconds ? ` at ${durationLabel(controls.sleep.chapterEndSeconds)}` : ''}`;
  async function timer(request: SleepTimerRequest, title?: string) { await commands.setSleepTimer?.(request); setSleepTitle(title); }
  const show = (target: typeof section) => { setSection(target); setOpen(true); };
  const book = snapshot.queue[snapshot.index]?.mediaKind === 'audiobook';
  return <>
    {trigger ? trigger(() => show('all')) : book ? <View style={[styles.deskOptions, { borderColor: colors.border }]}>
      <MotionPressable accessibilityRole="button" accessibilityLabel={`Sleep timer: ${sleep}`} onPress={() => show('sleep')} style={styles.deskOption}><Label tone="secondary">Sleep timer</Label><Label>{sleep}</Label></MotionPressable>
      <MotionPressable accessibilityRole="button" accessibilityLabel={`Speed: ${controls.rate} times`} onPress={() => show('speed')} style={styles.deskOption}><Label tone="secondary">Speed</Label><Label>{controls.rate}×</Label></MotionPressable>
      <IconButton name="settings" label="Playback settings" onPress={() => show('all')} /></View> :
      <ActionButton label={`Playback settings · ${controls.rate}×`} secondary onPress={() => show('all')} />}
    {!trigger && !book && controls.sleep.mode !== 'off' ? <Label tone="secondary" style={styles.timer}>Sleep timer: {sleep}</Label> : null}
    {onMarkComplete ? <ActionButton label="Mark finished" secondary onPress={() => void onMarkComplete()} style={styles.finished} /> : null}
    <GlassSheet visible={open} accessibilityLabel="Dismiss playback settings" onRequestClose={() => setOpen(false)}><View style={styles.root}>
      <View style={styles.heading}><Title style={styles.title}>{section === 'sleep' ? 'Sleep timer' : section === 'speed' ? 'Playback speed' : 'Playback settings'}</Title><IconButton name="close" label="Close playback settings" onPress={() => setOpen(false)} /></View>
      <SheetScrollView contentContainerStyle={styles.content}>
        {section !== 'sleep' && <><Label style={styles.label}>Speed</Label><View style={styles.options}>{[.5, .75, 1, 1.25, 1.5, 2].map(rate => <MotionPressable key={rate} accessibilityRole="radio" accessibilityLabel={`${rate} times playback speed`} accessibilityState={{ checked: controls.rate === rate }} onPress={() => void commands.setRate?.(rate)} style={[styles.option, { borderColor: controls.rate === rate ? colors.accent : colors.border }]}><MotionSelection active={controls.rate === rate} style={styles.plate} /><Label tone={controls.rate === rate ? 'accent' : 'primary'}>{rate}×</Label></MotionPressable>)}</View></>}
        {section === 'all' && <>
        {!music ? <><Label style={styles.label}>Skip backward</Label><View style={styles.options}>{[10, 15, 30, 60].map(seconds => <ActionButton key={seconds} label={`${seconds}s`} secondary onPress={() => void commands.setSkipIntervals?.(seconds, controls.skipForwardSeconds)} style={controls.skipBackwardSeconds === seconds ? { borderColor: colors.accent } : undefined} />)}</View>
          <Label style={styles.label}>Skip forward</Label><View style={styles.options}>{[15, 30, 60, 120].map(seconds => <ActionButton key={seconds} label={`${seconds}s`} secondary onPress={() => void commands.setSkipIntervals?.(controls.skipBackwardSeconds, seconds)} style={controls.skipForwardSeconds === seconds ? { borderColor: colors.accent } : undefined} />)}</View></> : <><Label style={styles.label}>Music queue</Label><ActionButton label={`Shuffle ${controls.shuffle ? 'on' : 'off'}`} secondary onPress={() => void commands.setShuffle?.(!controls.shuffle)} /><View style={styles.options}>{(['off', 'one', 'all'] as const).map(mode => <ActionButton key={mode} label={`Repeat ${mode}`} secondary onPress={() => void commands.setRepeat?.(mode)} style={controls.repeat === mode ? { borderColor: colors.accent } : undefined} />)}</View></>}
        </>}
        {section !== 'speed' && <><Label style={styles.label}>Sleep timer</Label><Label tone="secondary">{controls.sleep.mode === 'off' ? 'Choose when playback should stop.' : sleep}</Label>
        <View style={styles.options}>{[15, 30, 45, 60].map(minutes => <ActionButton key={minutes} label={`${minutes} min`} secondary onPress={() => void timer({ mode: 'after', seconds: minutes * 60 })} />)}</View>
        <ActionButton secondary label={chapter ? `End of chapter: ${chapter.title} (${durationLabel(chapter.endSeconds)})` : music ? 'End of this song' : 'End of this part'} onPress={() => void timer({ mode: 'chapter', endSeconds: chapter?.endSeconds }, chapter?.title)} />
        <ActionButton label="Turn sleep timer off" secondary disabled={controls.sleep.mode === 'off'} onPress={() => void timer({ mode: 'off' })} /></>}
      </SheetScrollView>
    </View></GlassSheet>
  </>;
}
const styles = StyleSheet.create({ deskOptions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', borderTopWidth: 1, borderBottomWidth: 1 }, deskOption: { flex: 1, minWidth: 84, minHeight: 52, alignItems: 'center', justifyContent: 'center', padding: 4 }, root: { flexShrink: 1 }, heading: { padding: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }, title: { flex: 1, fontSize: 26, lineHeight: 32 }, content: { paddingHorizontal: 24, paddingBottom: 32, gap: 16, maxWidth: 700, width: '100%', alignSelf: 'center' }, label: { fontWeight: '600', marginTop: 12 }, options: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, plate: { borderRadius: 11 }, option: { minWidth: 70, minHeight: 50, padding: 12, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }, timer: { marginTop: 12 }, finished: { marginTop: 16 } });
