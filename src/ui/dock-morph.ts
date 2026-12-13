// Reference geometry uses dp. The top and bottom safe areas, measured dock and
// available room set the resting endpoints on each window.
export const dockLip = 7;
export const playerEnterMs = 480;
export const playerExitMs = 300;
export function smooth(value:number) {
  'worklet';
  const t=Math.max(0,Math.min(1,value));
  return t*t*(3-2*t);
}

export function dockMorph(t:number, upperHeight:number, fullHeight:number, fullWidth:number, dockWidth:number, finalGap:number) {
  'worklet';
  const split=smooth(t*2.5);
  const reveal=smooth((t-.16)/.84);
  const spring=1+.016*Math.sin(reveal*Math.PI*2.25)*Math.sin(reveal*Math.PI);
  const upper=upperHeight*(1-split);
  const lift=8+(finalGap-8)*(23*split+12*t)/35;
  const width=dockWidth-20+(fullWidth-dockWidth+20)*reveal;
  const height=(69+(fullHeight-69)*reveal)*spring;
  const gap=lift-upper;
  const neckWidth=298*(1-smooth((t-.25)/.4));
  return {upper, lift, width, height, reveal, gap, neckWidth:gap>0 ? neckWidth : 0};
}

export function musicArtSize(panelWidth:number, panelHeight:number) {
  return Math.max(80,Math.min(panelWidth-48,panelHeight-345,430));
}
