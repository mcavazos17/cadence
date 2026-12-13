import React from 'react';
import Svg,{Path} from 'react-native-svg';
const shapes={
  play:'M6 4.6c0-1.3 1.4-2.1 2.5-1.4l12 7.4c1.1.6 1.1 2.2 0 2.9l-12 7.3c-1.1.7-2.5-.1-2.5-1.4Z',
  pause:'M5 4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1Zm9 0a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1Z',
  heart:'M12 21 3.4 12.6C-2.7 6.7 5.2-1.3 11 4.5l1 1 1-1c5.8-5.8 13.7 2.2 7.6 8.1Z',
  next:'M3 4.5c0-1.3 1.6-2 2.6-1.2l10.7 7.5c.9.6.9 1.9 0 2.5L5.6 20.8c-1 .8-2.6.1-2.6-1.2ZM19 4a1 1 0 0 1 2 0v16a1 1 0 0 1-2 0Z',
};
export function TransportGlyph({name,color,size}:{name:keyof typeof shapes|'previous';color:string;size:number}) {
  return <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24"><Path fill={color}
    transform={name==='previous' ? 'translate(24 0) scale(-1 1)' : undefined} d={shapes[name==='previous'?'next':name]}/></Svg>;
}
export function ShelfGlyph({size,color}:{size:number;color:string}) {
  return <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24"><Path d="M4 4v16m4-16v16m4-16v16m3-15 5 14" stroke={color} fill="none" strokeWidth={1.9} strokeLinecap="round"/></Svg>;
}
