// My planes (Nov 23): manage your personal plane watch list and block list, and add planes by tail number.
// Watching → a push when that plane is airborne over the water. Blocked → hidden on your map, no alerts.
import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, makeStyles } from '../theme';
import { usePlaneLists, cleanTail } from '../planes';
import { AIR_COLORS } from './AirTraffic';

export function MyPlanes({ visible, onClose, locked, onUpsell }: { visible: boolean; onClose: () => void; locked?: boolean; onUpsell?: () => void }) {
  const st = useSt();
  const planes = usePlaneLists();
  const [watchTail, setWatchTail] = useState('');
  const [blockTail, setBlockTail] = useState('');
  const [busy, setBusy] = useState(false);

  const addTo = async (kind: 'watch' | 'block', tail: string, clear: () => void) => {
    const t = cleanTail(tail);
    if (t.length < 2) { Alert.alert('Enter a tail number', 'For example N123SP.'); return; }
    setBusy(true);
    const err = kind === 'watch' ? await planes.addWatch({ tail: t, label: t }) : await planes.addBlock({ tail: t, label: t });
    setBusy(false);
    if (err) Alert.alert('Not added', err); else clear();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={st.dim} onPress={onClose} />
      <View style={st.sheet}>
        <View style={st.head}>
          <MaterialCommunityIcons name="airplane" size={20} color={AIR_COLORS.watched} />
          <Text style={st.title}>My planes</Text>
          <Pressable onPress={onClose} hitSlop={10} style={st.x} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={20} color={colors.text} /></Pressable>
        </View>

        {locked ? (
          <View style={{ gap: 12, paddingVertical: 10 }}>
            <Text style={st.sub}>Saving and blocking planes, and getting a push when a plane you follow is airborne off the coast, are part of Channel Nav Pro.</Text>
            <Pressable onPress={onUpsell} style={({ pressed }) => [st.primary, pressed && { opacity: 0.85 }]} accessibilityRole="button">
              <Ionicons name="star" size={18} color="#FFFFFF" /><Text style={st.primaryT}>See Channel Nav Pro</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ paddingBottom: 12 }} keyboardShouldPersistTaps="handled">
            <Text style={st.sub}>Tap any plane on the map to save or block it, or add one by tail number here. You get a push when a saved plane is airborne over the water off the coast.</Text>

            <Text style={st.h}>Watching · {planes.watch.length}</Text>
            {planes.watch.length ? planes.watch.map((w) => (
              <View key={w.id} style={st.row}>
                <View style={[st.dot, { backgroundColor: AIR_COLORS.watched }]}><Ionicons name="notifications" size={14} color="#FFFFFF" /></View>
                <Text style={st.rowT} numberOfLines={1}>{w.params.label || w.params.tail || w.params.hex}</Text>
                <Pressable onPress={() => planes.remove(w.id)} hitSlop={8} style={st.trash} accessibilityRole="button" accessibilityLabel="Stop watching"><Ionicons name="trash-outline" size={18} color={colors.alert} /></Pressable>
              </View>
            )) : <Text style={st.empty}>No saved planes yet.</Text>}
            <View style={st.addRow}>
              <TextInput value={watchTail} onChangeText={setWatchTail} placeholder="Add by tail number (N123SP)" placeholderTextColor={colors.faint} autoCapitalize="characters" autoCorrect={false} style={st.input} />
              <Pressable disabled={busy} onPress={() => addTo('watch', watchTail, () => setWatchTail(''))} style={({ pressed }) => [st.add, pressed && { opacity: 0.8 }]} accessibilityRole="button"><Text style={st.addT}>Add</Text></Pressable>
            </View>

            <Text style={[st.h, { marginTop: 14 }]}>Blocked · {planes.block.length}</Text>
            {planes.block.length ? planes.block.map((b) => (
              <View key={b.id} style={st.row}>
                <View style={[st.dot, { backgroundColor: colors.muted }]}><Ionicons name="eye-off" size={14} color="#FFFFFF" /></View>
                <Text style={st.rowT} numberOfLines={1}>{b.params.label || b.params.tail || b.params.hex}</Text>
                <Pressable onPress={() => planes.remove(b.id)} hitSlop={8} style={st.trash} accessibilityRole="button" accessibilityLabel="Unblock"><Ionicons name="trash-outline" size={18} color={colors.alert} /></Pressable>
              </View>
            )) : <Text style={st.empty}>Nothing blocked. Block a plane to hide it and silence its alerts — handy for flight-training planes.</Text>}
            <View style={st.addRow}>
              <TextInput value={blockTail} onChangeText={setBlockTail} placeholder="Block by tail number" placeholderTextColor={colors.faint} autoCapitalize="characters" autoCorrect={false} style={st.input} />
              <Pressable disabled={busy} onPress={() => addTo('block', blockTail, () => setBlockTail(''))} style={({ pressed }) => [st.add, { backgroundColor: colors.inset, borderColor: colors.border, borderWidth: 1.5 }, pressed && { opacity: 0.8 }]} accessibilityRole="button"><Text style={[st.addT, { color: colors.text }]}>Block</Text></Pressable>
            </View>
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const useSt = makeStyles((colors) => ({
  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: colors.panelSolid, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 14, paddingBottom: 28, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '900' },
  x: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.inset, alignItems: 'center', justifyContent: 'center' },
  sub: { color: colors.muted, fontSize: 13, lineHeight: 18, marginBottom: 6 },
  h: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 8, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.line },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  rowT: { flex: 1, color: colors.text, fontSize: 15.5, fontWeight: '700' },
  trash: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  empty: { color: colors.muted, fontSize: 13, paddingVertical: 6 },
  addRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' },
  input: { flex: 1, height: 46, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.inset, color: colors.text, paddingHorizontal: 12, fontSize: 16 },
  add: { height: 46, paddingHorizontal: 18, borderRadius: 12, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  addT: { color: colors.accentInk, fontSize: 15.5, fontWeight: '800' },
  primary: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', height: 50, borderRadius: 14, backgroundColor: AIR_COLORS.watched },
  primaryT: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
}));
