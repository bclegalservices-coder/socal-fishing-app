// Six items: Map · Weather · Spots · Reports · Bite News · More. "Me", "Community" and "Crew" live inside
// More now (components/MoreMenu.tsx), which also holds Spotter planes + Hoop netting (Crew moved into More
// Dec 12 to make room for Fish reports — the scraped dock-count board — next to Bite News).
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, makeStyles } from '../theme';

export type Tab = 'map' | 'weather' | 'spots' | 'crew' | 'reports' | 'bite' | 'community' | 'me';
// The screen-switching tabs. "me", "community" and "crew" are reached through the More button, not listed here.
// Fish reports (scraped dock counts) sits next to Bite News — the two "what's biting" surfaces, bridged on the boat.
const TABS: { key: Tab; label: string; icon: string; iconOn: string }[] = [
  { key: 'map', label: 'Map', icon: 'map-outline', iconOn: 'map' },
  { key: 'weather', label: 'Weather', icon: 'partly-sunny-outline', iconOn: 'partly-sunny' },
  { key: 'spots', label: 'Spots', icon: 'location-outline', iconOn: 'location' },
  { key: 'reports', label: 'Reports', icon: 'newspaper-outline', iconOn: 'newspaper' },
  { key: 'bite', label: 'Bite News', icon: 'fish-outline', iconOn: 'fish' },
];

export function TabBar({ tab, setTab, onMore, moreActive, badges = {}, badgeColors = {}, moreBadge, moreBadgeColor }: { tab: Tab; setTab: (t: Tab) => void; onMore: () => void; moreActive?: boolean; badges?: Partial<Record<Tab, boolean>>; badgeColors?: Partial<Record<Tab, string>>; moreBadge?: boolean; moreBadgeColor?: string }) {
  const st = useSt();
  const insets = useSafeAreaInsets();
  return (
    <View style={[st.bar, { paddingBottom: Math.max(insets.bottom, 6) }]} accessibilityRole="tablist">
      {TABS.map((t) => {
        const on = tab === t.key;
        return (
          <Pressable key={t.key} style={st.item} onPress={() => setTab(t.key)} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: on }}>
            <View style={[st.indicator, on && { backgroundColor: colors.accent }]} />
            <View>
              <Ionicons name={(on ? t.iconOn : t.icon) as any} size={24} color={on ? colors.accent : colors.muted} />
              {badges[t.key] ? <View style={[st.badge, badgeColors[t.key] ? { backgroundColor: badgeColors[t.key], width: 11, height: 11, borderRadius: 6 } : null]} /> : null}
            </View>
            <Text style={[st.label, on && { color: colors.accent }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{t.label}</Text>
          </Pressable>
        );
      })}
      {/* More: opens the menu with Spotter planes, Hoop netting, Community and Me. Lit when the menu is open or
          one of its screens is showing. A dot appears when the forum has unseen posts (Community lives here now). */}
      <Pressable key="more" style={st.item} onPress={onMore} accessibilityRole="button" accessibilityLabel="More" accessibilityState={{ selected: !!moreActive }}>
        <View style={[st.indicator, moreActive && { backgroundColor: colors.accent }]} />
        <View>
          <Ionicons name={(moreActive ? 'ellipsis-horizontal-circle' : 'ellipsis-horizontal-circle-outline') as any} size={24} color={moreActive ? colors.accent : colors.muted} />
          {moreBadge ? <View style={[st.badge, moreBadgeColor ? { backgroundColor: moreBadgeColor, width: 11, height: 11, borderRadius: 6 } : null]} /> : null}
        </View>
        <Text style={[st.label, moreActive && { color: colors.accent }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>More</Text>
      </Pressable>
    </View>
  );
}

const useSt = makeStyles((colors) => ({
  bar: { flexDirection: 'row', backgroundColor: colors.panelSolid, borderTopWidth: 1, borderColor: colors.border },
  item: { flex: 1, alignItems: 'center', gap: 2, minHeight: 54, justifyContent: 'flex-start', paddingTop: 0 },
  indicator: { width: 28, height: 3, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: 'transparent', marginBottom: 5 },
  label: { color: colors.muted, fontSize: 10.5, fontWeight: '700', paddingHorizontal: 1 },
  badge: { position: 'absolute', right: -3, top: -1, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.alert, borderWidth: 1.5, borderColor: colors.panelSolid },
}));
