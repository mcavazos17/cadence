import React, { memo, useEffect, useMemo, useState } from 'react';
import { Animated, AppState, Easing, Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useCadenceTheme } from './theme';
import { AmbientLight } from './AmbientLight';

const skyline = require('../../assets/cyber-city.jpg');

/** One small aircraft following a shallow bank. The city stays on a static
 * bitmap. No JS animation ticks or full-window moving textures. */
const CityTraffic = memo(function CityTraffic() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [phase] = useState(() => new Animated.Value(0));
  const {width} = useWindowDimensions();
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!active) return;
    phase.setValue(0);
    const flight = Animated.loop(Animated.timing(phase, {toValue:1, duration:18000,
      easing:Easing.linear, useNativeDriver:true, isInteraction:false}));
    flight.start();
    return () => flight.stop();
  }, [active,phase]);
  const flightStyle = useMemo(() => ({
    opacity:phase.interpolate({inputRange:[0,.08,.49,.63,1],outputRange:[0,1,1,0,0]}),
    transform:[
      {translateX:phase.interpolate({inputRange:[0,.63,1],outputRange:[-54,width+30,width+30]})},
      {translateY:phase.interpolate({inputRange:[0,.3,.63,1],outputRange:[25,6,-12,-12]})},
    ],
  }),[phase,width]);
  const beacon = useMemo(() => ({opacity:phase.interpolate({
    inputRange:[0,.16,.22,.36,.52,.61,.71,.83,1],outputRange:[.24,.8,.55,.86,.25,.44,.88,.67,.24],
  })}),[phase]);
  if (!active) return null;
  return <>
    <Animated.View style={[styles.flight,flightStyle]}>
      <View style={styles.trail}/><View style={styles.hull}/><View style={styles.lamp}/>
    </Animated.View>
    <Animated.View style={[styles.sign,beacon]}/>
  </>;
});

export const MidnightBackdrop = memo(function MidnightBackdrop({ animate = true, library = false, children }: React.PropsWithChildren<{ animate?: boolean; library?: boolean }>) {
  const { colors, cyberpunk, solidSurfaces, reducedMotion } = useCadenceTheme();
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, overflow: 'hidden' }]}>
    {cyberpunk && !solidSurfaces && <>
      <View style={[StyleSheet.absoluteFill,styles.night]}/>
      <View style={styles.city}>
        <Image accessible={false} source={skyline} fadeDuration={0}
          style={[StyleSheet.absoluteFill, {width:'100%',height:'100%',opacity:library ? .53 : .42}]} />
        {animate && !reducedMotion && <CityTraffic/>}
      </View>
      <View style={styles.rail}>
        <View style={styles.cyan}/><View style={styles.short}/><View style={styles.short}/>
      </View>
    </>}
    {children}
    {animate && !cyberpunk && <AmbientLight />}
  </View>;
});

const styles=StyleSheet.create({
  night:{backgroundImage:'radial-gradient(ellipse 78% 49% at 0% 68%, #0629379C, transparent 95%), radial-gradient(ellipse 74% 44% at 99% 83%, #3D102964, transparent 98%)'},
  city:{width:'100%',aspectRatio:4/3,overflow:'hidden'},
  flight:{position:'absolute',top:'20%',flexDirection:'row',alignItems:'center',transformOrigin:'right center'},
  trail:{width:31,height:1,backgroundImage:'linear-gradient(90deg,transparent,#FF43698C)'},
  hull:{width:7,height:3,backgroundColor:'#07101D',borderTopWidth:1,borderColor:'#FF5268'},
  lamp:{width:3,height:1.5,backgroundColor:'#61F6FF',boxShadow:'0 0 5px #43E5FF'},
  sign:{position:'absolute',left:'44%',top:'23.2%',width:'2.2%',height:'12%',borderWidth:.65,borderColor:'#FF4369BA',boxShadow:'0 0 8px #FF0B5360'},
  rail:{position:'absolute',left:0,top:'41%',width:3,gap:4,transform:[{skewY:'-30deg'}]},
  cyan:{height:32,backgroundColor:'#4FEAFF9C'},short:{height:5,backgroundColor:'#4FEAFF7A'},
});
