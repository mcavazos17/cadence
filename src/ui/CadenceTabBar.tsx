import React, { useLayoutEffect, useState } from 'react';
import { I18nManager, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Label } from './components';
import { ShelfGlyph } from './TransportGlyph';
import { Icon, type IconName } from './Icons';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';

export type Destination = 'home' | 'search' | 'library' | 'more';
const tabs: readonly { kind: Destination; label: string; icon: IconName }[] = [
  { kind: 'home', label: 'Home', icon: 'home' }, { kind: 'search', label: 'Search', icon: 'search' },
  { kind: 'library', label: 'Library', icon: 'library' }, { kind: 'more', label: 'More', icon: 'grid' },
];

export function CadenceTabBar({ value, onChange }: { value: Destination; onChange: (value: Destination) => void }) {
  const { colors, cyberpunk, reducedMotion } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 360;
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const innerWidth = measuredWidth || Math.min(width * .96, 540) - 10;
  const cellWidth = Math.max(44, innerWidth * .175);
  const selectedWidth = Math.max(68,innerWidth*.34);
  const gap = Math.max(0,(innerWidth - selectedWidth - 3*cellWidth)/3);
  const selected = tabs.findIndex(tab => tab.kind === value);
  const position = useSharedValue(selected);
  useLayoutEffect(() => {
    position.set(reducedMotion ? selected : withTiming(selected, {duration:cyberpunk ? 155 : 190, easing:slideEase}));
    return () => cancelAnimation(position);
  }, [position, reducedMotion, selected, cyberpunk]);
  const direction = I18nManager.isRTL ? -1 : 1;
  const selection = useAnimatedStyle(() => ({transform:[{translateX:direction * (cellWidth + gap) * position.get()}]}));
  return <View accessibilityRole="tablist" style={styles.dock}>
    <View style={styles.track} onLayout={event => setMeasuredWidth(event.nativeEvent.layout.width)}>
    <Animated.View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none"
      style={[styles.selection, {backgroundColor:colors.accent,borderRadius:28,width:selectedWidth}, cyberpunk && styles.signal, selection]}>
      {cyberpunk && <View style={styles.marks}><View style={styles.stripe}/><View style={styles.stripe}/></View>}
    </Animated.View>
    {tabs.map(tab => {
      const active = tab.kind === value;
      return <View key={tab.kind} style={{width:active ? selectedWidth : cellWidth}}>
        <MotionPressable accessibilityRole="tab" accessibilityLabel={tab.label} accessibilityState={{ selected: active }}
          onPress={() => onChange(tab.kind)} style={[styles.tab, active && !compact && styles.horizontal]}>
          {tab.icon === 'library' ? <ShelfGlyph size={21} color={active ? colors.onAccent : colors.text}/> : <Icon name={tab.icon} size={22} color={active ? colors.onAccent : colors.text}/>}
          {active && <Label style={[styles.label, { color: colors.onAccent, fontWeight: '700' },cyberpunk && styles.signalText]}>{tab.label}</Label>}
        </MotionPressable>
      </View>;
    })}
    </View>
  </View>;
}
const slideEase = Easing.out(Easing.cubic);
const styles = StyleSheet.create({
  signal:{borderRadius:20,borderTopRightRadius:5,borderBottomLeftRadius:5},
  signalText:{textTransform:'uppercase',fontSize:12,letterSpacing:.35},
  marks:{position:'absolute',right:6,top:3,flexDirection:'row',gap:2,transform:[{skewX:'-28deg'}]},
  stripe:{backgroundColor:'#090F15',height:5,width:2},
  dock: { flexDirection: 'row', paddingHorizontal: 2 },
  track: {flex:1, flexDirection:'row',justifyContent:'space-between'},
  selection: {position:'absolute',start:0,top:0,bottom:0},
  tab: { minHeight: 48, paddingHorizontal: 3, paddingVertical: 3, alignItems: 'center', justifyContent: 'center', gap: 2 },
  horizontal: { flexDirection: 'row', gap: 6 },
  label: { flexShrink: 1, fontSize: 14, lineHeight: 18, textAlign: 'center' },
});
