import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import icons from '../../assets/launcher-icons.json';
import pulse from '../../assets/pulse.json';
import { launcherIconPreference as launcher } from './AppearancePreferences';
import { Label, Notice, SectionHeading } from './components';
import { MotionPressable } from './Motion';
import { Icon } from './Icons';
import { useCadenceTheme } from './theme';

function IconPreview({ option }: { option: typeof icons[number] }) {
  return <View style={styles.preview} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Svg width={52} height={52} viewBox="18 18 72 72" accessible={false}>
      <Defs><LinearGradient id="background" x1="16" y1="14" x2="88" y2="94" gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor={option.start} /><Stop offset="1" stopColor={option.end} />
      </LinearGradient></Defs>
      <Rect width={108} height={108} fill="url(#background)" />
      {option.grooves && [28,32,36].map(r => <Circle key={r} cx={54} cy={54} r={r} stroke={option.grooves} strokeWidth={.8} fill="none" />)}
      {option.layers ? option.layers.map((layer,i) => <Path key={i} d={layer.path} fill={layer.fill ?? option.ink} fillRule="evenodd" />)
        : <G transform="translate(30.5 32.6) scale(0.092)"><Path fill={option.ink} d={pulse.path} /></G>}
    </Svg>
  </View>;
}

export function LauncherIconPicker() {
  const { colors } = useCadenceTheme();
  const [current, setCurrent] = useState<string | null>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const revision = useRef(0);
  const writing = useRef(false);
  const read = useCallback(async () => {
    if (!launcher || writing.current) return;
    const ticket = ++revision.current;
    try {
      const id = await launcher.getIcon();
      if (ticket !== revision.current) return;
      setCurrent(id); setError(undefined);
    } catch {
      if (ticket === revision.current) setError('Cadence couldn’t read your current launcher icon.');
    }
  }, []);
  useEffect(() => {
    if (!launcher) return;
    void read();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void read(); });
    return () => { ++revision.current; sub.remove(); };
  }, [read]);
  async function choose(id: string) {
    if (!launcher || current === id || writing.current) return;
    const ticket = ++revision.current;
    writing.current = true; setSaving(true); setError(undefined);
    try {
      const selected = await launcher.setIcon(id);
      if (ticket === revision.current) setCurrent(selected);
    } catch {
      if (ticket === revision.current) {
        setCurrent(undefined);
        setError('Cadence couldn’t change the launcher icon. Check the current icon and try again.');
      }
    } finally {
      writing.current = false;
      if (ticket === revision.current) setSaving(false);
    }
  }
  if (!launcher || current === null) return null;
  return <View style={styles.section}>
    <SectionHeading title="App icon" />
    <Label tone="secondary" style={styles.detail}>Choose the icon on your Android home screen. Themed icons follow your device colors.</Label>
    {current === undefined && !error && <Label tone="secondary" accessibilityLiveRegion="polite">Reading current icon…</Label>}
    {current !== undefined && <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="App icon">
      {icons.map(option => {
        const checked = current === option.id;
        return <MotionPressable key={option.id} accessibilityRole="radio" accessibilityLabel={option.name + ' app icon'}
          accessibilityState={{ checked, disabled:saving }} disabled={saving} onPress={() => void choose(option.id)}
          style={[styles.option,{ backgroundColor:colors.surface, borderColor:checked ? colors.accent : colors.border }]}>
          <IconPreview option={option} /><View style={styles.caption}><Label style={styles.name}>{option.name}</Label>
            {checked && <Icon name="check" size={16} color={colors.accent} />}</View>
        </MotionPressable>;
      })}
    </View>}
    {error && <Notice error message={error} actionLabel="Check current icon" action={() => void read()} />}
  </View>;
}
const styles = StyleSheet.create({
  section:{gap:10}, detail:{fontSize:13,lineHeight:19}, grid:{flexDirection:'row',flexWrap:'wrap',gap:8},
  option:{flexBasis:'45%',flexGrow:1,minHeight:94,borderRadius:14,borderWidth:1,padding:12,alignItems:'center',gap:6},
  preview:{width:52,height:52,borderRadius:13,overflow:'hidden'}, caption:{flexDirection:'row',alignItems:'center',gap:4},
  name:{fontSize:14,fontWeight:'600'},
});
