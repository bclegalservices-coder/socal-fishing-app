// Channel Nav Pro paywall (Nov 22). Shown when someone taps a locked spotter feature, or from the Me tab.
// Explains the feature, the 10-day free trial and the $4.99/month price, with the legal auto-renew disclosure and
// one-tap links to subscribe / manage (Stripe) and to the Terms & Privacy.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, makeStyles } from '../theme';
import { PRIVACY_URL, TERMS_URL } from '../config';
import { openManage, startSubscribe, startTrial, usePro } from '../pro';
import { goSignIn } from '../signup';
import { track } from '../analytics';

const PERKS = [
  ['airplane', 'Spotter planes', 'See which planes are circling low over the water — usually a boat already on fish.'],
  ['git-network', 'Their flight loops', 'The actual path each plane is flying, so you can read where the school is.'],
  ['notifications', 'Circling alerts', 'A heads-up when a plane starts circling near you.'],
  ['time', 'Spotter history', "Where spotters worked earlier today, even after they've flown off."],
] as const;

// autoStart (Dec 27): opened by tapping a spotter feature on the map → a member who never had the trial gets it
// started right away. From the Me tab it's offered with a button instead.
export function ProPaywall({ visible, onClose, autoStart = false }: { visible: boolean; onClose: () => void; autoStart?: boolean }) {
  const st = useSt();
  const insets = useSafeAreaInsets();
  const pro = usePro();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Dec 27: first tap on spotter planes (signed in, never trialed) starts the free trial right here, no card.
  const [starting, setStarting] = useState(false);
  const [justStarted, setJustStarted] = useState(false);
  const tried = useRef(false);
  const kickOff = async () => {
    setStarting(true); setErr(null);
    const e = await startTrial();
    setStarting(false);
    if (e) setErr(e); else { setJustStarted(true); track('pro_trial_start'); }
  };
  useEffect(() => {
    if (!visible) { tried.current = false; setJustStarted(false); return; }
    if (autoStart && pro.signedIn && pro.trialAvailable && !tried.current) { tried.current = true; kickOff(); }
  }, [visible, pro.signedIn, pro.trialAvailable]);

  const subscribed = pro.status === 'active' || pro.status === 'past_due';
  // Dec 27: signed out → explain the free account first ("How it works"), then they get the 10-day trial.
  const signedOut = pro.signedIn === false && !subscribed && pro.status !== 'comp';
  const comp = pro.status === 'comp';
  const trialOn = pro.status === 'trialing' && (pro.trialDaysLeft ?? 0) > 0 && !subscribed;
  const renew = pro.renewsAt ? new Date(pro.renewsAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : null;

  const headline = starting ? 'Starting your free 10-day trial…'
    : justStarted ? 'Your free 10-day trial has started'
    : comp ? "You've got Pro, on the house"
    : subscribed ? (pro.cancelAtPeriodEnd ? 'Your Pro ends soon' : "You're a Pro member")
    : pro.status === 'trialing' ? `Pro free trial — ${pro.trialDaysLeft ?? 0} day${pro.trialDaysLeft === 1 ? '' : 's'} left`
    : 'Unlock spotter planes';

  const sub = starting ? 'One moment. No card needed.'
    : justStarted ? 'Spotter planes are unlocked.'
    : pro.signedIn && pro.trialAvailable ? 'Try every Pro feature free for 10 days. No card needed.'
    : comp ? 'Enjoy — a friend of the app.'
    : subscribed ? (pro.cancelAtPeriodEnd ? `Access runs until ${renew}. You can turn it back on anytime.` : renew ? `$4.99/month · renews ${renew}` : '$4.99/month')
    : pro.status === 'trialing' ? 'Spotter planes are unlocked. Your free trial is on.'
    : signedOut ? 'Try every Pro feature free for 10 days. Keep it for $4.99/month only if you love it.'
    : 'Your free trial has ended. Keep spotter planes for $4.99/month.';

  const doSubscribe = async () => { setBusy(true); setErr(null); const e = await startSubscribe(); setBusy(false); if (e) setErr(e); };
  const doSignUp = (how: 'create' | 'sign_in') => { track('pro_signup_tap', { how }); onClose(); goSignIn(); };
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

            {signedOut ? (
              <View style={st.how}>
                <Text style={st.howH}>HOW IT WORKS</Text>
                {HOW.map(([n, title, body]) => (
                  <View key={n} style={st.step}>
                    <View style={st.num}><Text style={st.numT}>{n}</Text></View>
                    <View style={{ flex: 1 }}><Text style={st.stepT}>{title}</Text><Text style={st.stepB}>{body}</Text></View>
                  </View>
                ))}
                <View style={st.free}>
                  <Ionicons name="checkmark" size={18} color={colors.live} style={{ marginTop: 1 }} />
                  <Text style={st.freeT}>Your free account also backs up your spots and lets you join a Crew. <Text style={{ fontWeight: '700', color: colors.text }}>Those stay free forever.</Text> Bite News is free for everyone, no account needed.</Text>
                </View>
              </View>
            ) : null}

            {err ? <Text style={st.err}>{err}</Text> : null}

            {comp ? null : signedOut ? (
              <>
                <Pressable style={st.primary} onPress={() => doSignUp('create')} accessibilityRole="button"><Text style={st.primaryT}>Create free account</Text></Pressable>
                <Pressable style={st.signin} onPress={() => doSignUp('sign_in')} accessibilityRole="button"><Text style={st.signinT}>Already have an account? Sign in</Text></Pressable>
              </>
            ) : subscribed ? (
              <Pressable style={st.primary} onPress={doManage} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={st.primaryT}>Manage or cancel</Text>}
              </Pressable>
            ) : starting ? (
              <View style={st.primary}><ActivityIndicator color="#fff" /></View>
            ) : pro.signedIn && pro.trialAvailable ? (
              <Pressable style={st.primary} onPress={kickOff} accessibilityRole="button"><Text style={st.primaryT}>Start my free 10-day trial</Text></Pressable>
            ) : trialOn ? (
              // Dec 27: during the free trial there is NO card step. Card is asked for only once the 10 days are up.
              <>
                <View style={st.noCard}>
                  <Ionicons name="card-outline" size={18} color={colors.live} />
                  <Text style={st.noCardT}>No card needed. Enjoy all {pro.trialDaysLeft} day{pro.trialDaysLeft === 1 ? '' : 's'} free. If you want to keep Pro after that, we'll ask then.</Text>
                </View>
                <Pressable style={st.primary} onPress={onClose} accessibilityRole="button"><Text style={st.primaryT}>Show me spotter planes</Text></Pressable>
              </>
            ) : pro.stripe ? (
              <Pressable style={st.primary} onPress={doSubscribe} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={st.primaryT}>Subscribe — $4.99/month</Text>}
              </Pressable>
            ) : (
              <View style={[st.primary, { opacity: 0.6 }]}><Text style={st.primaryT}>Subscriptions open soon</Text></View>
            )}

            {trialOn ? null : <Pressable onPress={onClose} style={st.later}><Text style={st.laterT}>{subscribed || comp ? 'Done' : 'Not now'}</Text></Pressable>}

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

const HOW = [
  ['1', 'Create a free account', 'Just your email. We send a code, no password and no card.'],
  ['2', 'Tap spotter planes to start your trial', '10 days of Pro, free. No card needed.'],
  ['3', 'Keep Pro for $4.99/month', 'Only if you choose to. Cancel in one tap, anytime.'],
] as const;

const useSt = makeStyles((c) => ({
  how: { backgroundColor: c.panelSolid, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 14, gap: 12, marginBottom: 16 },
  howH: { fontSize: 12.5, fontWeight: '800', letterSpacing: 1, color: c.accent },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  numT: { color: c.accentInk, fontSize: 14, fontWeight: '800' },
  stepT: { fontSize: 15, fontWeight: '700', color: c.text },
  stepB: { fontSize: 13.5, color: c.muted, marginTop: 1, lineHeight: 19 },
  free: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 12 },
  freeT: { flex: 1, fontSize: 13.5, color: c.muted, lineHeight: 19 },
  noCard: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: c.panelSolid, borderRadius: 12, borderWidth: 1, borderColor: c.border, padding: 12, marginBottom: 12 },
  noCardT: { flex: 1, color: c.text, fontSize: 14.5, lineHeight: 20 },
  signin: { alignItems: 'center', paddingVertical: 12 },
  signinT: { color: c.accent, fontSize: 15, fontWeight: '700' },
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
