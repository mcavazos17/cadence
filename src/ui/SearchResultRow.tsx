import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from './Icons';
import { Label } from './components';
import { useCadenceTheme } from './theme';

interface Props {
  title: string;
  subtitle: string;
  artwork: React.ReactNode;
  onOpen():void;
  onMore():void;
  label:string;
  selected?:boolean;
}
export function SearchResultRow({title,subtitle,artwork,onOpen,onMore,label,selected}:Props) {
  const {colors,cyberpunk}=useCadenceTheme();
  const text=cyberpunk?'#f7fbff':colors.text, secondary=cyberpunk?'#c1cfdb':colors.secondary;
  return <View style={styles.row}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={subtitle} onPress={onOpen} style={styles.main}>
      {artwork}
      <View style={styles.copy}>
        <Label numberOfLines={2} style={[styles.name, {color:selected?colors.accent:text}]}>{title}</Label>
        <Label numberOfLines={1} tone="secondary" style={[styles.meta,{color:secondary}]}>{subtitle}</Label>
      </View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={'Actions for '+title} onPress={onMore} style={styles.more}>
      <Icon name="more" size={20} color={text}/>
    </Pressable>
  </View>;
}
const styles=StyleSheet.create({
  row:{minHeight:75,flexDirection:'row',alignItems:'center'},
  main:{flex:1,minWidth:0,minHeight:75,paddingVertical:8,flexDirection:'row',alignItems:'center',gap:14},
  copy:{flex:1,minWidth:0,gap:3},
  name:{fontSize:16,lineHeight:21,fontWeight:'600',letterSpacing:-.2,includeFontPadding:false},
  meta:{fontSize:13.5,lineHeight:18,includeFontPadding:false},
  more:{minWidth:40,minHeight:48,alignItems:'flex-end',justifyContent:'center'},
});
