// Fish reports — the scraped dock-count board. Each landing is a card: a header with Book a trip /
// Call and a Today/Yesterday date, then its boats as dense scoreboard rows (boat · trip · anglers ·
// counts) right there inline — no tapping to expand. Bridges to Bite News on the boat (the mic chip).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, makeStyles } from '../theme';
import { ScreenHeader, SmallBtn, Note } from '../components/ui';
import { ageText, readCache } from '../api';
import { track } from '../analytics';
import { landingsList, speciesText, type LandingSummary } from '../reports/reportsApi';

const openURL = (u?: string | null) => { if (u) Linking.openURL(u).catch(() => {}); };

/** 'Today' / 'Yesterday' / 'Dec 11' from an ISO yyyy-mm-dd date. */
function dateLabel(iso?: string | null): string {
  if (!iso) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  const rd = new Date(y, m - 1, d);
  const diff = Math.round((today.getTime() - rd.getTime()) / 86400000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return rd.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function LandingCard({ l, onOpenCaptain }: { l: LandingSummary; onOpenCaptain: (boat: string) => void }) {
  const st = useSt();
  const has = l.boats.length > 0;
  const date = dateLabel(l.report_date);
  const book = () => { track('book_tap', { landing: l.slug, where: 'reports' }); openURL(l.booking_url || l.website || ''); };
  const call = () => { track('call_tap', { landing: l.slug, where: 'reports' }); openURL(`tel:${l.phone}`); };

  return (
    <View style={st.card}>
      <View style={st.head}>
        <View style={[st.tile, has && st.tileHot]}>
          <Ionicons name="boat" size={18} color={has ? colors.accent : colors.faint} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.name} numberOfLines={1}>{l.name}</Text>
          <Text style={st.sub} numberOfLines={1}>{has ? (l.port || '') : 'No recent trips'}</Text>
        </View>
        {has && date ? <View style={st.datePill}><Text style={st.datePillT}>{date}</Text></View> : null}
      </View>

      {(l.booking_url || l.phone) ? (
        <View style={st.actions}>
          {l.booking_url ? <SmallBtn label="Book a trip" tone="accent" icon="calendar-outline" onPress={book} /> : null}
          {l.phone ? <SmallBtn label="Call" icon="call-outline" onPress={call} /> : null}
        </View>
      ) : null}

      {has ? (
        <View>
          {l.boats.map((b, i) => (
            <View key={`${b.boat}-${b.trip_type}-${i}`} style={st.row}>
              <View style={st.rTop}>
                <Text style={st.rBoat} numberOfLines={1}>{b.boat}</Text>
                {b.captain_id ? (
                  <Pressable onPress={() => onOpenCaptain(b.boat)} hitSlop={10} style={st.mic}>
                    <Ionicons name="mic" size={16} color={colors.accent} />
                  </Pressable>
                ) : null}
              </View>
              {(b.trip_type || b.anglers != null) ? (
                <Text style={st.rMeta}>{[b.trip_type, b.anglers != null ? `${b.anglers} anglers` : null].filter(Boolean).join(' · ')}</Text>
              ) : null}
              <Text style={st.rFish}>{speciesText(b.species) || b.raw_text || '—'}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={st.emptyRow}>No trips reported in the last few days.</Text>
      )}
    </View>
  );
}

export function FishReportsScreen({ onOpenCaptain }: { openSlug?: { slug: string; at: number } | null; onOpenCaptain: (boat: string) => void }) {
  const st = useSt();
  const [list, setList] = useState<LandingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cached, setCached] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    try { const r = await landingsList(); setList(r.data.landings); setCached(r.cached); setSavedAt(r.savedAt); } catch { /* keep what we had */ }
  }, []);
  useEffect(() => {
    track('screen_view', { screen: 'fish_reports' });
    let alive = true;
    (async () => {
      // Show the saved copy instantly ONLY if it's recent (under 2 h). Older than that, or none, → spinner
      // until a fresh fetch lands, so stale data is never shown. Either way we always refresh.
      const FRESH_MS = 2 * 60 * 60 * 1000;
      const c = await readCache<{ landings: LandingSummary[] }>('landings');
      if (alive && c && Date.now() - c.savedAt < FRESH_MS) {
        setList(c.data.landings); setCached(true); setSavedAt(c.savedAt); setLoading(false);
      }
      await load();
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  }, [load]);

  const groups: { region: string; items: LandingSummary[] }[] = [];
  for (const l of list) {
    const reg = l.region || 'Other';
    const g = groups[groups.length - 1];
    if (g && g.region === reg) g.items.push(l); else groups.push({ region: reg, items: [l] });
  }

  return (
    <View style={st.root}>
      <ScreenHeader title="Fish reports" subtitle="Dock counts by landing" />
      {loading ? (
        <View style={st.center}><ActivityIndicator color={colors.accent} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={st.pad}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent}
            onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
          {cached && savedAt ? <Note>Showing saved counts · {ageText(new Date(savedAt).toISOString())}</Note> : null}
          {groups.length === 0 ? <Note>No landings yet. Counts show up here once the daily report job has run.</Note> : null}
          {groups.map((g) => (
            <View key={g.region} style={{ marginBottom: 6 }}>
              <Text style={st.region}>{g.region}</Text>
              {g.items.map((l) => <LandingCard key={l.slug} l={l} onOpenCaptain={onOpenCaptain} />)}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const useSt = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pad: { padding: 12, paddingBottom: 28, gap: 12 },
  region: { color: colors.muted, fontSize: 12.5, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 8, marginTop: 4 },
  card: { backgroundColor: colors.panelSolid, borderWidth: 1, borderColor: colors.border, borderRadius: 14, marginBottom: 10, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  tile: { width: 36, height: 36, borderRadius: 9, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  tileHot: { backgroundColor: colors.infoBg },
  name: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 1 },
  datePill: { backgroundColor: colors.infoBg, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  datePillT: { color: colors.accent, fontSize: 11, fontWeight: '800' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 12 },
  row: { paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  rTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rBoat: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  rMeta: { color: colors.muted, fontSize: 11.5, marginTop: 1 },
  rFish: { color: colors.text, fontSize: 13.5, lineHeight: 19, marginTop: 3, fontWeight: '500' },
  mic: { padding: 2 },
  emptyRow: { color: colors.muted, fontSize: 13, paddingHorizontal: 12, paddingBottom: 12, paddingTop: 2 },
}));
