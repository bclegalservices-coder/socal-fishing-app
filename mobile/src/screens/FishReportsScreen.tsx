// Fish reports — the scraped dock-count board. A directory of SoCal landings (grouped by region)
// that opens into one landing's boats + counts, with Book / Call and a jump to the captain's Bite
// News post when that boat's captain has joined. Kept deliberately separate from Bite News; the two
// bridge on the boat (the "Captain's report" chip here, the dock-count strip over there).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, makeStyles } from '../theme';
import { ScreenHeader, Card, Note, Btn, SmallBtn, IconButton } from '../components/ui';
import { ageText } from '../api';
import { track } from '../analytics';
import { landingsList, landingDetail, speciesText, withUtm, type LandingSummary, type LandingDetail } from '../reports/reportsApi';

const openURL = (u?: string | null) => { if (u) Linking.openURL(u).catch(() => {}); };

export function FishReportsScreen({ openSlug, onOpenCaptain }: { openSlug?: { slug: string; at: number } | null; onOpenCaptain: (boat: string) => void }) {
  const st = useSt();
  const [list, setList] = useState<LandingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cached, setCached] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [detail, setDetail] = useState<LandingDetail | null>(null);
  const [dLoading, setDLoading] = useState(false);

  const load = useCallback(async () => {
    try { const r = await landingsList(); setList(r.data.landings); setCached(r.cached); setSavedAt(r.savedAt); } catch { /* keep what we had */ }
  }, []);
  useEffect(() => { track('screen_view', { screen: 'fish_reports' }); (async () => { await load(); setLoading(false); })(); }, [load]);

  const open = useCallback(async (slug: string) => {
    setSel(slug); setDetail(null); setDLoading(true);
    track('landing_open', { slug });
    try { const r = await landingDetail(slug); setDetail(r.data); } catch { /* ignore */ } finally { setDLoading(false); }
  }, []);
  useEffect(() => { if (openSlug?.slug) open(openSlug.slug); }, [openSlug?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── one landing ──
  if (sel) {
    const land = detail?.landing;
    const sub = [land?.port, detail?.date ? `counts for ${detail.date}` : null].filter(Boolean).join(' · ');
    return (
      <View style={st.root}>
        <ScreenHeader title={land?.name ?? 'Landing'} subtitle={sub || undefined} onBack={() => { setSel(null); setDetail(null); }} backLabel="Fish reports" />
        {dLoading && !detail ? (
          <View style={st.center}><ActivityIndicator color={colors.accent} /></View>
        ) : (
          <ScrollView contentContainerStyle={st.pad}>
            {land ? (
              <View style={st.actions}>
                {land.booking_url ? (
                  <View style={{ flex: 1 }}><Btn label="Book a trip" kind="primary" icon="calendar-outline"
                    onPress={() => { track('book_tap', { landing: land.slug, where: 'reports' }); openURL(withUtm(land.booking_url!, land.slug)); }} /></View>
                ) : land.website ? (
                  <View style={{ flex: 1 }}><Btn label="Visit site" kind="primary" icon="globe-outline"
                    onPress={() => { track('book_tap', { landing: land.slug, where: 'reports' }); openURL(withUtm(land.website!, land.slug)); }} /></View>
                ) : <View style={{ flex: 1 }} />}
                {land.phone ? <IconButton icon="call-outline" label="Call the landing"
                  onPress={() => { track('call_tap', { landing: land.slug, where: 'reports' }); openURL(`tel:${land.phone}`); }} /> : null}
              </View>
            ) : null}

            {detail && detail.boats.length === 0 ? (
              <Card><Note>No boats have reported here in the last few days. Check back after the afternoon trips get in.</Note></Card>
            ) : null}

            {detail?.boats.map((b, i) => (
              <Card key={`${b.boat}-${b.trip_type}-${i}`}>
                <View style={st.boatHead}>
                  <Text style={st.boatName} numberOfLines={1}>{b.boat}</Text>
                  <Text style={st.trip}>{[b.trip_type, b.anglers != null ? `${b.anglers} anglers` : null].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={st.counts}>{speciesText(b.species) || b.raw_text || '—'}</Text>
                {(b.captain_id || b.audio_url) ? (
                  <View style={st.chips}>
                    {b.captain_id ? <SmallBtn tone="accent" icon="mic-outline" label="Captain's report" onPress={() => onOpenCaptain(b.boat)} /> : null}
                    {b.audio_url ? <SmallBtn icon="play-outline" label="Listen" onPress={() => openURL(b.audio_url)} /> : null}
                  </View>
                ) : null}
              </Card>
            ))}

            {land ? <Note>Counts from the landing's own site. We link straight back to them to book.</Note> : null}
          </ScrollView>
        )}
      </View>
    );
  }

  // ── directory ──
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
          {groups.length === 0 ? <Card><Note>No landings yet. Counts show up here once the daily report job has run.</Note></Card> : null}
          {groups.map((g) => (
            <View key={g.region} style={{ marginBottom: 8 }}>
              <Text style={st.region}>{g.region}</Text>
              {g.items.map((l) => {
                const has = l.boats > 0;
                return (
                  <Pressable key={l.slug} onPress={() => open(l.slug)}
                    style={({ pressed }) => [st.card, pressed && st.cardPressed]}>
                    <View style={[st.tile, has && st.tileHot]}>
                      <Ionicons name="boat" size={20} color={has ? colors.accent : colors.faint} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={st.name} numberOfLines={1}>{l.name}</Text>
                      <Text style={has ? st.summary : st.empty} numberOfLines={2}>
                        {l.summary || 'No boats in yet today'}
                      </Text>
                    </View>
                    {has ? (
                      <View style={st.pill}><Text style={st.pillT}>{l.boats} {l.boats === 1 ? 'boat' : 'boats'}</Text></View>
                    ) : null}
                    <Ionicons name="chevron-forward" size={18} color={colors.faint} />
                  </Pressable>
                );
              })}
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
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.panelSolid, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12, marginBottom: 8 },
  cardPressed: { opacity: 0.6 },
  tile: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  tileHot: { backgroundColor: colors.infoBg },
  name: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  summary: { color: colors.muted, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  empty: { color: colors.faint, fontSize: 12.5, marginTop: 2 },
  pill: { backgroundColor: colors.infoBg, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  pillT: { color: colors.accent, fontSize: 11.5, fontWeight: '800' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  boatHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  boatName: { color: colors.text, fontSize: 15, fontWeight: '800', flexShrink: 1 },
  trip: { color: colors.muted, fontSize: 12.5 },
  counts: { color: colors.text, fontSize: 14.5, lineHeight: 20, marginTop: 6, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
}));
