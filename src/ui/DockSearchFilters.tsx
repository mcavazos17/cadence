import React, { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { MotionPressable } from './Motion';
import { Label } from './components';
import { useCadenceTheme } from './theme';

const options = [['all','All'],['artists','Artists'],['albums','Albums'],['songs','Songs']] as const;
export type DockSearchKind = typeof options[number][0];
type Filters = { value:DockSearchKind; onChange:(filter:DockSearchKind) => void };
export type DockFilterRegistration = Filters & { owner:object };
export const DockFilterHost = createContext<React.Dispatch<React.SetStateAction<DockFilterRegistration | null>> | undefined>(undefined);

export function SearchFilterRow({value, onChange}:Filters) {
  const {colors} = useCadenceTheme();
  return <View style={styles.row} accessibilityRole="tablist">{options.map(([kind,label]) => {
    const selected = kind === value;
    return <MotionPressable key={kind} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected}}
      onPress={() => onChange(kind)} style={[styles.hit, selected && {backgroundColor:colors.accent}]}>
      <Label numberOfLines={1} style={[styles.label,{color:selected ? colors.onAccent : colors.text}]}>{label}</Label>
    </MotionPressable>;
  })}</View>;
}

/** A warm or parked results screen cannot replace the visible screen's filters. */
export function DockSearchFilters({active, value, onChange}: Filters & {active:boolean}) {
  const host = useContext(DockFilterHost), owner = useRef({});
  const change = useRef(onChange);
  change.current = onChange;
  useLayoutEffect(() => {
    if (!host || !active) return;
    const identity = owner.current;
    host({owner:identity,value,onChange:kind => change.current(kind)});
    return () => host(current => current?.owner === identity ? null : current);
  }, [host, active, value]);
  return host ? null : <SearchFilterRow value={value} onChange={onChange}/>;
}
const styles=StyleSheet.create({
  row:{minHeight:57,flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingHorizontal:5,gap:2},
  hit:{minHeight:42,minWidth:42,paddingHorizontal:8,alignItems:'center',justifyContent:'center',borderRadius:24},
  label:{fontSize:14,lineHeight:19,fontWeight:'600'},
});
