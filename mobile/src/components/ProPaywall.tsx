// Channel Nav Pro paywall (Nov 22). Shown when someone taps a locked spotter feature, or from the Me tab.
// Explains the feature, the 10-day free trial and the $4.99/month price, with the legal auto-renew disclosure and
// one-tap links to subscribe / manage (Stripe) and to the Terms & Privacy.
import { useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, makeStyles } from '../theme';
import { PRIVACY_URL, TERMS_URL } from '../config';
import { openManage, startSubscribe, usePro } from '../pro';

const PERKS = [
  ['airplane', 'Spotter planes', 'See which planes are circling low over the water — usually a boat already on fish.'],
  ['git-network', 'Their flight loops', 'The actual path each plane is flying, so you can read where the school is.'],
  ['notifications', 'Circling alerts', 'A heads-up when a plane starts circling near you.'],
  ['time', 'Spotter history', "Where spotters worked earlier today, even after they've flown off."],
] as const;

export function ProPaywall({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const st = useSt();
  const insets = useSafeAreaInsets();
  const pro = usePro();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const subscribed = pro.status === 'active' || pro.status === 'past_due';
  const comp = pro.status === 'comp';
  const renew = pro.renewsAt ? new Date(pro.renewsAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : null;

  const headline = comp ? "You've got Pro, on the house"
    : subscribed ? (pro.cancelAtPeriodEnd ? 'Your Pro ends soon' : "You're a Pro member")
    : pro.status === 'trialing' ? `Pro free trial — ${pro.trialDaysLeft ?? 0} day${pro.trialDaysLeft === 1 ? '' : 's'} left`
    : 'Unlock spotter planes';

  const sub = comp ? 'Enjoy — a friend of the app.'
    : subscribed ? (pro.cancelAtPeriodEnd ? `Access runs until ${renew}. You can turn it back on anytime.` : renew ? `$4.99/month · renews ${renew}` : '$4.99/month')
    : pro.status === 'trialing' ? 'After your trial, keep it for $4.99/month. Cancel anytime.'
    : 'Your free trial has ended. Keep spotter planes for $4.99/month.';

  const doSubscribe = async () => { setBusy(true); setErr(null); const e = await startSubscribe(); setBusy(false); if (e) setErr(e); };
  const doManage = async () => { setBusy(true); setErr(null); const e = await openManage(); setBusy(false); if (e) setErr(e); };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={st.backdrop}>
        <View style={[st.card, { paddingBottom: insets.bottom + 16 }]}>
          <Pressable style={st.x} onPress={onClose} hitSlop={10} accessibilityLabel="Close"><Ionicons name="close" size={22} color={colors.muted} /></Pressable>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
            <View style={st.badge}><Ionicons name="airplane" size={26} color="#fff" /></View>
            <Text style={st.h1}>{headline}</Text>
            <Text style={st.sub}>{sub}</Text>

            <View style={st.perks}>
              {PERKS.map(([icon, title, body]) => (
                <View key={title} style={st.perk}>
                  <Ionicons name={`${icon}-outline` as any} size={20} color={colors.accent} style={{ marginTop: 1 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={st.perkT}>{title}</Text>
                    <Text style={st.perkB}>{body}</Text>
                  </View>
                </View>
              ))}
            </View>

            {err ? <Text style={st.err}>{err}</Text> : null}

            {comp ? null : subscribed ? (
              <Pressable style={st.primary} onPress={doManage} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={st.primaryT}>Manage or cancel</Text>}
              </Pressable>
            ) : pro.stripe ? (
              <Pressable style={st.primary} onPress={doSubscribe} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={st.primaryT}>{pro.status === 'trialing' ? 'Subscribe — $4.99/month' : 'Subscribe — $4.99/month'}</Text>}
              </Pressable>
            ) : (
              <View style={[st.primary, { opacity: 0.6 }]}><Text style={st.primaryT}>Subscriptions open soon</Text></View>
            )}

            <Pressable onPress={onClose} style={st.later}><Text style={st.laterT}>{subscribed || comp ? 'Done' : 'Not now'}</Text></Pressable>

            {/* Legal auto-renew disclosure (required) */}
            {!comp ? (
              <Text style={st.legal}>
                Your 10-day trial is free. After it ends, Channel Nav Pro is $4.99/month and renews automatically each
                month until you cancel. Cancel anytime in one tap — your access continues until the end of the paid
                month. Payments are handled securely by Stripe; we never see your card. By subscribing you agree to the{' '}
                {TERMS_URL ? <Text style={st.link} onPress={() => Linking.openURL(TERMS_URL)}>Terms</Text> : 'Terms'} and{' '}
                {PRIVACY_URL ? <Text style={st.link} onPress={() => Linking.openURL(PRIVACY_URL)}>Privacy Policy</Text> : 'Privacy Policy'}.
              </Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const useSt = makeStyles((c) => ({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  card: { backgroundColor: c.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 22, maxHeight: '92%' },
  x: { position: 'absolute', right: 12, top: 12, zIndex: 2, padding: 6 },
  badge: { alignSelf: 'center', width: 56, height: 56, borderRadius: 16, backgroundColor: '#FF5A00', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  h1: { fontSize: 22, fontWeight: '800', color: c.text, textAlign: 'center' },
  sub: { fontSize: 15, color: c.muted, textAlign: 'center', marginTop: 6, marginBottom: 16, lineHeight: 21 },
  perks: { gap: 14, marginBottom: 18 },
  perk: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  perkT: { fontSize: 15, fontWeight: '700', color: c.text },
  perkB: { fontSize: 13.5, color: c.muted, marginTop: 1, lineHeight: 19 },
  primary: { backgroundColor: c.accent, borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginTop: 4 },
  primaryT: { color: '#fff', fontSize: 17, fontWeight: '800' },
  later: { alignItems: 'center', paddingVertical: 14 },
  laterT: { color: c.muted, fontSize: 15, fontWeight: '600' },
  err: { color: c.alert, fontSize: 13.5, textAlign: 'center', marginBottom: 10 },
  legal: { fontSize: 11.5, color: c.faint, lineHeight: 17, marginTop: 6, textAlign: 'center' },
  link: { color: c.accent, textDecorationLine: 'underline' },
}));
