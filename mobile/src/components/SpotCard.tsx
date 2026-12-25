// Dec 24: the spot card is short by default — the spot, four numbers and three buttons — so the map (and the yellow
// target on the spot) stays visible. Swipe it up, or tap More, for every action and the full conditions; swipe down
// to shrink it again (or close it when it's already short). Water temp and depth show once, at the top.
import { useState, type ReactNode } from 'react';
import { LayoutAnimation, Text, View, useWindowDimensions } from 'react-native';
import { colors } from '../theme';
import { bearingTrue, cardinal, distanceNm, formatLatLon, formatNm } from '../geo';
import type { Pt } from '../nav';
import { Btn, Note, Row, Sheet, Stat, Title } from './ui';
import { ConditionsView } from './ConditionsView';
import { PresentedBy } from '../ads/Sponsor';
import { useQuick } from '../quickConditions';
import { spotSub } from '../spotText';
import { track } from '../analytics';

type Props = {
  spot: Pt & { subtitle?: string; sponsor?: string; sponsorTags?: string[] }; boat: Pt | null; kind: 'spot' | 'pin' | 'saved';
  onGo: () => void; onAddToRoute: () => void; onSave?: () => void; onDelete?: () => void; onClose: () => void; onLog?: () => void; onWhale?: () => void; onWeather?: () => void; onShareToGroup?: () => void; protectedHere?: any[];
};

export function SpotCard({ spot, boat, kind, onGo, onAddToRoute, onSave, onDelete, onClose, onLog, onWhale, onWeather, onShareToGroup, protectedHere }: Props) {
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const d = boat ? distanceNm(boat.lat, boat.lon, spot.lat, spot.lon) : null;
  const b = boat ? bearingTrue(boat.lat, boat.lon, spot.lat, spot.lon) : null;
  const q = useQuick(spot.lat, spot.lon);
  const dots = '…';
  const water = q ? (q.waterF != null ? `${q.waterF.toFixed(1)}°F` : '—') : dots;
  const depth = q ? (q.depthFt != null ? `${Math.round(q.depthFt).toLocaleString()} ft` : '—') : dots;
  const wind = q ? (q.windKt != null ? `${Math.round(q.windKt)} kt${q.windDir != null ? ` ${cardinal(q.windDir)}` : ''}` : '—') : dots;
  const grow = (next: boolean) => {
    if (next === open) return;
    LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
    setOpen(next);
    if (next) track('spot_card_more', { kind });
  };
  const onSwipe = (dir: 'up' | 'down') => { if (dir === 'up') grow(true); else if (open) grow(false); else onClose(); };

  return (
    <Sheet maxHeight={open ? Math.round(height * 0.78) : 420} onClose={onClose} onSwipe={onSwipe} scroll={open}>
      {kind === 'pin' ? <Text style={{ color: colors.live, fontWeight: '600' }}>Dropped pin</Text> : <Title>{spot.name}</Title>}
      {spotSub(spot.subtitle) ? <Note>{spotSub(spot.subtitle)}</Note> : null}
      {protectedHere?.length ? (
        <Text style={{ color: colors.alert, backgroundColor: colors.alertBg, borderColor: colors.alert, borderWidth: 1, borderRadius: 10, padding: 8, fontWeight: '700' }}>
          {protectedHere[0].properties?.take === 'no_take' ? '⛔' : '⚠'} Inside {protectedHere[0].properties?.name ?? 'a protected area'}: {protectedHere[0].properties?.rule}
        </Text>
      ) : null}
      <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'], marginRight: 40 }}>{formatLatLon(spot.lat, spot.lon)}</Text>
      <Row>
        <Stat k="Water" v={water} color={colors.live} />
        <Stat k="Depth" v={depth} />
        <Stat k="Wind" v={wind} />
        <Stat k="From you" v={d != null ? `${formatNm(d)} NM` : 'No GPS'} />
      </Row>
      <Row>
        <Btn label="Go to" icon="navigate" kind="primary" onPress={onGo} />
        {onSave ? <Btn label="Save" icon="bookmark-outline" onPress={onSave} /> : null}
        {onDelete ? <Btn label="Delete" icon="trash-outline" kind="danger" onPress={onDelete} /> : null}
        <Btn label={open ? 'Less' : 'More'} icon={open ? 'chevron-down' : 'chevron-up'} onPress={() => grow(!open)} />
      </Row>
      {open ? (
        <>
          {b != null ? <Text style={{ color: colors.muted, fontSize: 14 }}>Bearing {Math.round(b)}°T from your boat</Text> : null}
          <Row>
            <Btn label="Add to route" icon="git-commit-outline" onPress={onAddToRoute} />
            {onLog ? <Btn label="Log catch" icon="fish-outline" onPress={onLog} /> : null}
          </Row>
          {onWhale || onShareToGroup ? (
            <Row>
              {onWhale ? <Btn label="Whale" icon="water-outline" onPress={onWhale} /> : null}
              {onShareToGroup ? <Btn label="Send to crew" icon="megaphone-outline" onPress={onShareToGroup} /> : null}
            </Row>
          ) : null}
          {onWeather ? <Btn label="5-day weather for this spot" icon="partly-sunny-outline" onPress={onWeather} /> : null}
        </>
      ) : (
        <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>Swipe up for full conditions and more</Text>
      )}
      {/* Full conditions load in the background as soon as the card opens, so swiping up shows them right away. */}
      <ViewWhenOpen open={open}><ConditionsView lat={spot.lat} lon={spot.lon} hide={['sst', 'depth']} /></ViewWhenOpen>
      {spot.sponsor ? <PresentedBy section={spot.sponsor} tags={spot.sponsorTags} /> : null}
    </Sheet>
  );
}

/** Keeps its child mounted (so it can load) but out of sight until the card is opened. */
function ViewWhenOpen({ open, children }: { open: boolean; children: ReactNode }) {
  return <View style={open ? null : { display: 'none' }}>{children}</View>;
}
