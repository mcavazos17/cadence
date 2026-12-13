import React, { useState } from 'react';
import { Image, StyleSheet, Switch, View } from 'react-native';
import { useAppearancePreference } from './AppearancePreferences';
import { Label, Notice } from './components';
import { Icon } from './Icons';
import { LauncherIconPicker } from './LauncherIconPicker';
import { MotionPressable, MotionScene, MotionSelection } from './Motion';
import { palettes, themeChoices, type ThemePreference } from './palettes';
import { useCadenceTheme } from './theme';

export function ThemePicker({ preference, onChange }: { preference: ThemePreference; onChange: (value: ThemePreference) => void }) {
  const { colors, appearance, material, solidSurfaces } = useCadenceTheme();
  const { reduceMotion, setReduceMotion } = useAppearancePreference();
  const [writeError, setWriteError] = useState(false);
  const current = preference === 'system' ? palettes[appearance] : palettes[preference];
  return <View style={styles.panel}>
    <MotionScene destination={preference} variant="artwork" style={[styles.sample, material.panel]}>
      {preference==='cyberpunk' && !solidSurfaces ? <Image accessible={false} fadeDuration={0} source={require('../../assets/cyber-city.jpg')}
        style={styles.city} /> : <View style={styles.sampleArt} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.sleeve, styles.backSleeve, {backgroundColor:current.colors.soft, borderColor:current.colors.highlight}]} />
        <View style={[styles.sleeve, styles.frontSleeve, {backgroundColor:current.colors.raised, borderColor:current.colors.secondary}]}>
          <View style={styles.bars}>{[12,23,37,21,32,45,27,13,21].map((height,index) =>
            <View key={index} style={[styles.bar, { height, backgroundColor:index < 5 ? current.colors.accent : current.colors.highlight }]} />)}</View>
        </View>
      </View>}
      <View style={styles.sampleCopy}><Label tone="secondary" style={styles.detail}>Current theme</Label>
        <Label style={[styles.sampleTitle, {color:preference==='cyberpunk' ? colors.accent : current.colors.text}]}>{preference === 'system' ? 'Follow device' : current.name}</Label></View>
    </MotionScene>
    <View accessibilityRole="radiogroup" accessibilityLabel="Appearance" style={styles.grid}>
      {themeChoices.map(id => {
        const palette = id === 'system' ? palettes[appearance] : palettes[id];
        const name = id === 'system' ? 'Follow device' : palette.name;
        const selected = id === preference;
        return <MotionPressable key={id} accessibilityRole="radio" accessibilityState={{ checked: selected }}
          accessibilityLabel={name} onPress={() => onChange(id)} style={[styles.option, {backgroundColor: palette.colors.background, borderColor: colors.border}]}>
          <MotionSelection active={selected} style={[styles.selection, {borderColor: colors.highlight}]} />
          <View style={styles.row}><View style={[styles.stripe, {backgroundColor: palette.colors.accent}]} />
            <View style={[styles.dot, {backgroundColor: palette.colors.highlight}]} />
            {selected && <Icon name="check" color={palette.colors.accent} size={16} />}</View>
          <Label style={[styles.name, {color: palette.colors.text}]}>{name}</Label>
        </MotionPressable>;
      })}
    </View>
    <View style={[material.panel, styles.motion]}>
      <View style={styles.motionCopy}><Label style={styles.name}>Reduce motion</Label>
        <Label tone="secondary" style={styles.detail}>Your device’s reduced motion setting always takes priority.</Label></View>
      <Switch accessibilityLabel="Reduce motion in Cadence" value={reduceMotion} trackColor={{true:colors.accent,false:colors.border}}
        thumbColor={reduceMotion ? colors.onAccent : colors.secondary} onValueChange={value => {
          setWriteError(false);
          void setReduceMotion(value).catch(() => setWriteError(true));
        }} />
    </View>
    <LauncherIconPicker />
    {writeError && <Notice error message="This motion preference could not be saved for next time." />}
  </View>;
}
const styles = StyleSheet.create({
  sample:{minHeight:128,borderRadius:15,borderWidth:1,overflow:'hidden',padding:16,justifyContent:'flex-end'},
  sampleArt:{position:'absolute',right:0,top:0,bottom:0,width:130},
  city:{position:'absolute',right:0,top:0,width:172,height:129,opacity:.72},
  sleeve:{position:'absolute',width:106,height:106,borderWidth:1,borderRadius:12,alignItems:'center',justifyContent:'center'},
  backSleeve:{right:22,top:-20,transform:[{rotate:'-21deg'}]},frontSleeve:{right:-9,top:17,transform:[{rotate:'13deg'}]},
  bars:{flexDirection:'row',gap:3,alignItems:'center'},bar:{width:4,borderRadius:3},
  sampleCopy:{paddingRight:95},sampleTitle:{fontWeight:'800',fontSize:23,lineHeight:28,letterSpacing:-.6},
  panel:{gap:14}, grid:{ flexDirection:'row', flexWrap:'wrap', gap:8 },
  option:{flexBasis:'45%',flexGrow:1,minWidth:130,minHeight:68,padding:12,borderRadius:12,borderWidth:1,gap:5,overflow:'hidden'},
  selection:{backgroundColor:'transparent',borderWidth:2,borderRadius:11},
  name:{fontWeight:'700',fontSize:14}, row:{flexDirection:'row',gap:4,alignItems:'center',minHeight:18},
  stripe:{width:22,height:6,borderRadius:4}, dot:{width:6,height:6,borderRadius:3},
  motion:{minHeight:68,padding:14,flexDirection:'row',alignItems:'center',gap:16},
  motionCopy:{flex:1},detail:{fontSize:13,lineHeight:19},
});
