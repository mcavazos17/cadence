import React,{useSyncExternalStore} from 'react';
import {requireNativeView} from 'expo';
import {View,type ViewProps} from 'react-native';
import {castModule} from './native';
import {useCadenceTheme} from '../ui/theme';
import {Label} from '../ui/components';

const Button=castModule ? requireNativeView<ViewProps & {iconColor:string}>('CadenceCast') : null;
const listeners=new Set<() => void>();
let route='This phone';
castModule?.addListener('route',event => {
  route=event.connected ? event.name || 'Connected speaker' : 'This phone';
  listeners.forEach(listener => listener());
});
const subscribe=(listener:() => void) => {
  listeners.add(listener);
  return () => {listeners.delete(listener);};
};
const read=() => route;
export function CastOutputButton({showRoute=false}:{showRoute?:boolean}) {
  const {colors}=useCadenceTheme(), name=useSyncExternalStore(subscribe,read,read);
  const button=Button ? <Button iconColor={colors.text} style={{width:48,height:48}}/> : null;
  if(!showRoute)return button;
  return <View style={{flexShrink:1,flexDirection:'row',alignItems:'center',minHeight:48}}>{button}
    <Label tone="secondary" numberOfLines={1} style={{fontSize:13,flexShrink:1,marginLeft:-7}}>{name}</Label>
  </View>;
}
