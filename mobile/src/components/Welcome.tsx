// First-open welcome (Dec 27). Shown once, right after the safety notice, only to people who aren't signed in.
// Says what works with no account and what a free account adds, with "Create free account" / "Maybe later".
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goSignIn, isSignedIn } from '../signup';
import { track } from '../analytics';

export const WELCOME_KEY = 'cn.welcome.seen.v1';
const NAVY = '#0E2D52';
const CARD = '#12325C';

const ITEMS = [
  ['airplane', '#D02BC8', '10 days of spotter planes, free', 'See the planes circling over fish'],
  ['location', '#2DA36E', 'Your spots, backed up', 'A new phone gets them too'],
  ['notifications', '#1E6FD9', 'Bite and water-temp alerts', "Know when it's going off"],
] as const;

export function Welcome({ ready }: { ready: boolean }) {
  const insets = useSafeAreaInsets();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!ready) return;
    (async () => {
      if (await AsyncStorage.getItem(WELCOME_KEY)) return;
      if (await isSignedIn()) { await AsyncStorage.setItem(WELCOME_KEY, String(Date.now())); return; }
      setShow(true); track('welcome_view');   // marked seen when it's closed (so no sponsor intro jumps in first)
    })().catch(() => {});
  }, [ready]);
  if (!show) return null;
  const close = () => { setShow(false); AsyncStorage.setItem(WELCOME_KEY, String(Date.now())).catch(() => {}); };
  return (
    <Modal visible animationType="fade" onRequestClose={close}>
      <View style={[s.page, { paddingTop: insets.top + 28, paddingBottom: insets.bottom + 18 }]}>
        <ScrollView contentContainerStyle={{ gap: 16 }} showsVerticalScrollIndicator={false}>
          <Text style={s.kicker}>CHANNEL NAV</Text>
          <Text style={s.h1}>Welcome aboard</Text>
          <Text style={s.p}>The map, tides, weather and Bite News all work right now, no account needed. A free account adds the rest:</Text>
          {ITEMS.map(([icon, color, title, body]) => (
            <View key={title} style={s.item}>
              <View style={[s.dot, { backgroundColor: color }]}><Ionicons name={icon as any} size={18} color="#fff" /></View>
              <View style={{ flex: 1 }}><Text style={s.itemT}>{title}</Text><Text style={s.itemB}>{body}</Text></View>
            </View>
          ))}
        </ScrollView>
        <Pressable style={s.primary} accessibilityRole="button" onPress={() => { track('welcome_create'); close(); goSignIn(); }}>
          <Text style={s.primaryT}>Create free account</Text>
        </Pressable>
        <Pressable style={s.later} accessibilityRole="button" onPress={close}><Text style={s.laterT}>Maybe later, show me the map</Text></Pressable>
        <Text style={s.small}>Just your email. No password, no card.</Text>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: NAVY, paddingHorizontal: 24, gap: 10 },
  kicker: { color: '#8FB2DC', fontSize: 13, fontWeight: '700', letterSpacing: 2 },
  h1: { color: '#fff', fontSize: 32, fontWeight: '800' },
  p: { color: '#C9D7EA', fontSize: 16, lineHeight: 23 },
  item: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: CARD, borderRadius: 14, padding: 12 },
  dot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  itemT: { color: '#fff', fontSize: 15, fontWeight: '700' },
  itemB: { color: '#B9C9DE', fontSize: 14, marginTop: 1 },
  primary: { backgroundColor: '#fff', borderRadius: 14, height: 54, alignItems: 'center', justifyContent: 'center' },
  primaryT: { color: NAVY, fontSize: 17, fontWeight: '800' },
  later: { height: 44, alignItems: 'center', justifyContent: 'center' },
  laterT: { color: '#fff', fontSize: 15, fontWeight: '600' },
  small: { color: '#8FB2DC', fontSize: 12, textAlign: 'center' },
});
