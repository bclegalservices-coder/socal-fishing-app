// Dec 24: the yellow target that marks exactly where you pressed on the map. While the spot's numbers load it
// pulses (a ring grows and fades out of the center); once the card opens it settles with a small "pop" and stays
// until the card closes. Dark outlines keep it visible on every map layer, day or night. It never blocks taps.
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { Marker } from '@maplibre/maplibre-react-native';

const YELLOW = '#FFD400';
const INK = '#1A1A1A';
const SIZE = 64;      // the box the target is drawn in (the pulse reaches its edge)

export function TapTarget({ lon, lat, loading }: { lon: number; lat: number; loading: boolean }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0.6)).current;
  useEffect(() => {
    pop.setValue(0.6);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  }, [lon, lat, loading]);
  useEffect(() => {
    if (!loading) { pulse.stopAnimation(); pulse.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 850, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    pulse.setValue(0); loop.start();
    return () => loop.stop();
  }, [loading, lon, lat]);
  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.95, 0.35, 0] });
  return (
    <Marker lngLat={[lon, lat]} anchor="center">
      <View pointerEvents="none" style={st.box} accessibilityLabel={loading ? 'Loading this spot' : 'Selected spot'}>
        {loading ? <Animated.View style={[st.pulse, { opacity: ringOpacity, transform: [{ scale: ringScale }] }]} /> : null}
        <Animated.View style={[st.target, { transform: [{ scale: pop }] }]}>
          <View style={[st.tick, st.tickV, { top: 0 }]} />
          <View style={[st.tick, st.tickV, { bottom: 0 }]} />
          <View style={[st.tick, st.tickH, { left: 0 }]} />
          <View style={[st.tick, st.tickH, { right: 0 }]} />
          <View style={st.ringOut}><View style={st.ring}><View style={st.ringIn} /></View></View>
          <View style={st.dot} />
        </Animated.View>
      </View>
    </Marker>
  );
}

const T = 40;   // the target itself (ring + ticks)
const st = StyleSheet.create({
  box: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  pulse: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 3, borderColor: YELLOW, backgroundColor: 'rgba(255,212,0,0.18)' },
  target: { width: T, height: T, alignItems: 'center', justifyContent: 'center' },
  // Yellow ring with a thin dark edge inside and out, so it reads on light water, dark layers and satellite alike.
  ringOut: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: INK, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 25, height: 25, borderRadius: 12.5, borderWidth: 3.5, borderColor: YELLOW, backgroundColor: 'rgba(255,212,0,0.15)', alignItems: 'center', justifyContent: 'center' },
  ringIn: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: INK },
  dot: { position: 'absolute', width: 5, height: 5, borderRadius: 2.5, backgroundColor: INK },
  tick: { position: 'absolute', backgroundColor: YELLOW, borderColor: INK, borderWidth: 1, borderRadius: 2 },
  tickV: { width: 5, height: 9, left: T / 2 - 2.5 },
  tickH: { width: 9, height: 5, top: T / 2 - 2.5 },
});
