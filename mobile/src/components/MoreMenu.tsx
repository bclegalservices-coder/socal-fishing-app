// The "More" tab opens this: spotter planes + hoop netting (buddies kept missing them), plus Community and Me.
// Me and Community moved in here so the bar stays at six — Bite News took a top-level tab (Dec 10).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, makeStyles } from '../theme';
import { Sheet } from './ui';

export function MoreMenu({ onCrew, onSpotter, onHoop, onCommunity, onMe, onClose, communityBadge }:
  { onCrew: () => void; onSpotter: () => void; onHoop: () => void; onCommunity: () => void; onMe: () => void; onClose: () => void; communityBadge?: boolean }) {
  const st = useSt();
  const insets = useSafeAreaInsets();
  const rows = [
    { key: 'crew', icon: 'boat', tint: '#2B8CE0', title: 'Crew', sub: 'Groups, buddies and float plans', onPress: onCrew, badge: false },
    { key: 'spotter', icon: 'airplane', tint: '#E0792B', title: 'Spotter planes', sub: "Planes circling now + where they've been today", onPress: onSpotter, badge: false },
    { key: 'hoop', icon: 'ellipse-outline', tint: '#FF2BD6', title: 'Hoop netting', sub: 'Number your nets, pull them in soak order', onPress: onHoop, badge: false },
    { key: 'community', icon: 'chatbubbles-outline', tint: '#1FD15A', title: 'Community', sub: 'Catch reports and the forum', onPress: onCommunity, badge: !!communityBadge },
    { key: 'me', icon: 'person-circle-outline', tint: colors.accent, title: 'Me', sub: 'Profile, settings and account', onPress: onMe, badge: false },
  ] as const;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable style={st.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close menu" />
      <View style={[st.dock, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <Sheet maxHeight={520} onClose={onClose}>
          <Text style={st.title}>More</Text>
          {rows.map((r) => (
            <Pressable key={r.key} onPress={r.onPress} style={({ pressed }) => [st.row, pressed && { opacity: 0.7 }]}
              accessibilityRole="button" accessibilityLabel={r.title}>
              <View style={[st.sq, { backgroundColor: r.tint + '1F' }]}><Ionicons name={r.icon as any} size={22} color={r.tint} /></View>
              <View style={{ flex: 1 }}>
                <Text style={st.rt}>{r.title}</Text>
                <Text style={st.rs} numberOfLines={2}>{r.sub}</Text>
              </View>
              {r.badge ? <View style={st.dot} /> : null}
              <Ionicons name="chevron-forward" size={20} color={colors.faint} />
            </Pressable>
          ))}
        </Sheet>
      </View>
    </View>
  );
}

const useSt = makeStyles((colors) => ({
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.32)' },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  title: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 4, paddingHorizontal: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.panelSolid, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12 },
  sq: { width: 42, height: 42, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  rt: { color: colors.text, fontSize: 16, fontWeight: '800' },
  rs: { color: colors.muted, fontSize: 12.5, lineHeight: 16, marginTop: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#1FD15A' },
}));
