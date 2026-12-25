// SoCal Bite News — a read-only scroll of reports from vetted captains. Captains set up a profile
// (you approve it in the admin app) and then post their own reports: caption + up to 5 photos + a
// voice clip. Posts auto-clear after 4 days (server side). Audio uses expo-audio (needs a native build).
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Dimensions, FlatList, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable,
  RefreshControl, ScrollView, Text, TextInput, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import {
  useAudioRecorder, useAudioPlayer, useAudioPlayerStatus, AudioModule, setAudioModeAsync, RecordingPresets,
} from 'expo-audio';
import { colors, makeStyles } from '../theme';
import { ScreenHeader, Sheet, Btn, SmallBtn, Card, Note } from '../components/ui';
import { ageText } from '../api';
import { track } from '../analytics';
import {
  myCaptain, applyCaptain, cancelCaptainChange, feed as loadFeed, createPost, uploadImage, uploadAudio, postsLeftToday,
  type BitePost, type Captain,
} from '../bite/biteApi';
import { byBoat, type ByBoatEntry } from '../reports/reportsApi';

const W = Dimensions.get('window').width;
const MAX_SECS = 150; // 2.5 min hard cap
const fmtDur = (s: number) => { const m = Math.floor(s / 60); const ss = Math.round(s % 60); return `${m}:${String(ss).padStart(2, '0')}`; };

export function BiteNewsScreen({ onOpenCounts }: { onOpenCounts?: (slug: string) => void }) {
  const st = useSt();
  const [posts, setPosts] = useState<BitePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [captain, setCaptain] = useState<Captain | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  // Today's dock counts keyed by lower(boat), so each post can show its boat's official count + a Book button.
  const [byBoatMap, setByBoatMap] = useState<Record<string, ByBoatEntry>>({});

  const refresh = useCallback(async () => {
    try {
      const [f, c] = await Promise.all([loadFeed(), myCaptain().catch(() => null)]);
      setPosts(f); setCaptain(c);
      byBoat().then(setByBoatMap).catch(() => {});
    } catch { /* keep whatever we had */ }
  }, []);

  useEffect(() => { track('screen_view', { screen: 'bite_news' }); (async () => { await refresh(); setLoading(false); })(); }, [refresh]);

  const header = (
    <View style={st.cta}>
      {!captain ? (
        <Card>
          <Text style={st.ctaTitle}>Are you a captain?</Text>
          <Note>Share your fish reports with the whole SoCal fleet. Set up your boat once, and post whenever you want.</Note>
          <View style={{ height: 10 }} />
          <Btn label="Become a captain" kind="primary" icon="boat-outline" onPress={() => setSetupOpen(true)} />
        </Card>
      ) : captain.status === 'pending' ? (
        <Card tone="warn"><Text style={st.ctaTitle}>Your captain profile is under review</Text>
          <Note>Once it's approved you can start posting reports. We'll have it sorted shortly.</Note>
          <View style={{ height: 8 }} />
          <Btn label="Edit my boat profile" onPress={() => setSetupOpen(true)} /></Card>
      ) : captain.status === 'banned' ? null : (
        <View style={{ gap: 8 }}>
          <Btn label="Post a report" kind="primary" icon="add-circle-outline" onPress={() => setComposeOpen(true)} />
          <Btn label="Edit boat profile" icon="create-outline" onPress={() => setSetupOpen(true)} />
          {captain.pending_changes ? (
            <Card tone="warn"><Text style={st.ctaTitle}>Profile changes waiting for approval</Text>
              <Note>Your current profile stays up until Channel Nav approves the update. You'll get a notification.</Note>
              <View style={{ height: 8 }} />
              <Btn label="Cancel this change" onPress={async () => { try { setCaptain(await cancelCaptainChange()); } catch (e: any) { Alert.alert('Could not cancel', e?.message || String(e)); } }} /></Card>
          ) : captain.change_note ? (
            <Card><Text style={st.ctaTitle}>Your last profile change wasn't approved</Text><Note>{captain.change_note}</Note></Card>
          ) : null}
        </View>
      )}
    </View>
  );

  return (
    <View style={st.root}>
      <ScreenHeader title="SoCal Bite News" subtitle="Captain reports · last 4 days" />
      {loading ? (
        <View style={st.center}><ActivityIndicator color={colors.accent} /></View>
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(p) => p.id}
          ListHeaderComponent={header}
          renderItem={({ item }) => <PostCard post={item} match={byBoatMap[(item.captains?.boat_name || '').toLowerCase()]} onOpenCounts={onOpenCounts} />}
          contentContainerStyle={{ padding: 12, paddingBottom: 28, gap: 12 }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent}
            onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}
          ListEmptyComponent={<Card><Note>No reports in the last few days. When captains post, they'll show up here.</Note></Card>}
        />
      )}

      <Modal visible={setupOpen} transparent animationType="slide" onRequestClose={() => setSetupOpen(false)}>
        <SetupSheet captain={captain} onClose={() => setSetupOpen(false)} onSaved={(c) => { setCaptain(c); setSetupOpen(false); }} />
      </Modal>
      <Modal visible={composeOpen} transparent animationType="slide" onRequestClose={() => setComposeOpen(false)}>
        <ComposeSheet captain={captain} onClose={() => setComposeOpen(false)} onPosted={() => { setComposeOpen(false); refresh(); }} />
      </Modal>
    </View>
  );
}

function Avatar({ url, name, size = 40 }: { url: string | null; name: string; size?: number }) {
  const st = useSt();
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  if (url) return <Image source={{ uri: url }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.panelSolid }} />;
  return <View style={[st.avatar, { width: size, height: size, borderRadius: size / 2 }]}><Text style={st.avatarT}>{initials}</Text></View>;
}

/** Tap-to-play voice clip. Each card that has audio mounts its own player.
 *  Feed cards pass postId + captainId so the admin page can count plays per captain: a "play" is a start from the
 *  beginning (resuming after pause doesn't count again); "done" = listened to the end. The composer preview passes none. */
function AudioBar({ url, postId, captainId }: { url: string; postId?: string; captainId?: string | null }) {
  const st = useSt();
  const player = useAudioPlayer(url);
  const status = useAudioPlayerStatus(player);
  const ids = postId ? { post: postId, captain: captainId || 'unknown' } : null;
  useEffect(() => { if (ids && status.didJustFinish) track('bite_audio_done', ids); }, [status.didJustFinish]);   // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => {
    if (status.playing) { player.pause(); return; }
    const atEnd = !!status.duration && (status.currentTime ?? 0) >= status.duration - 0.15;
    if (atEnd) player.seekTo(0);
    if (ids && (atEnd || (status.currentTime ?? 0) < 0.5)) track('bite_audio_play', ids);
    player.play();
  };
  return (
    <Pressable style={st.audio} onPress={toggle} accessibilityRole="button" accessibilityLabel="Play voice report">
      <View style={st.audioBtn}><Ionicons name={status.playing ? 'pause' : 'play'} size={16} color={colors.accentInk} /></View>
      <Text style={st.audioT}>Voice report{status.duration ? ` · ${fmtDur(status.duration)}` : ''}</Text>
    </Pressable>
  );
}

/** Full-screen photo viewer: swipe between a post's photos, tap the X to close. */
function Lightbox({ photos, index, onClose }: { photos: string[]; index: number; onClose: () => void }) {
  const st = useSt();
  const [cur, setCur] = useState(index);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={st.lbWrap}>
        <Pressable style={st.lbClose} onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close photo">
          <Ionicons name="close" size={26} color="#fff" />
        </Pressable>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}
          contentOffset={{ x: index * W, y: 0 }}
          onMomentumScrollEnd={(e: any) => setCur(Math.round(e.nativeEvent.contentOffset.x / W))}>
          {photos.map((u, i) => (
            <View key={i} style={st.lbPage}><Image source={{ uri: u }} style={st.lbImg} resizeMode="contain" /></View>
          ))}
        </ScrollView>
        {photos.length > 1 ? (
          <View style={st.lbDots}>
            {photos.map((_, i) => <View key={i} style={[st.lbDot, i === cur ? st.lbDotOn : null]} />)}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function PostCard({ post, match, onOpenCounts }: { post: BitePost; match?: ByBoatEntry; onOpenCounts?: (slug: string) => void }) {
  const st = useSt();
  const boat = post.captains?.boat_name || 'Captain';
  const photos = post.photo_paths || [];
  const [viewer, setViewer] = useState<number | null>(null);
  return (
    <Card>
      <View style={st.head}>
        <Avatar url={post.captains?.logo_path ?? null} name={boat} />
        <View style={{ flex: 1 }}>
          <View style={st.boatRow}>
            <Text style={st.boat} numberOfLines={1}>{boat}</Text>
            <Ionicons name="checkmark-circle" size={15} color={colors.ok} />
          </View>
          <Text style={st.meta} numberOfLines={1}>{[post.captains?.captain_name, ageText(post.created_at)].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>
      {post.caption ? <Text style={st.caption}>{post.caption}</Text> : null}
      {photos.length === 1 ? (
        <Pressable onPress={() => setViewer(0)} accessibilityRole="imagebutton" accessibilityLabel="Open photo">
          <Image source={{ uri: photos[0] }} style={st.single} resizeMode="cover" />
        </Pressable>
      ) : photos.length > 1 ? (
        <View>
          <View style={st.thumbRow}>
            {photos.slice(0, 4).map((u, i) => (
              <Pressable key={i} onPress={() => setViewer(i)} style={st.feedThumbWrap} accessibilityRole="imagebutton" accessibilityLabel={`Open photo ${i + 1}`}>
                <Image source={{ uri: u }} style={st.feedThumb} resizeMode="cover" />
              </Pressable>
            ))}
          </View>
          {photos.length === 5 ? (
            <Pressable onPress={() => setViewer(4)} accessibilityRole="imagebutton" accessibilityLabel="Open photo 5" style={st.fifth}>
              <Image source={{ uri: photos[4] }} style={st.single} resizeMode="cover" />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {photos.length > 1 ? <Text style={st.count}>{photos.length} photos · tap to enlarge</Text> : null}
      {post.audio_path ? <AudioBar url={post.audio_path} postId={post.id} captainId={post.captain_id} /> : null}
      {match ? (
        <View style={st.dock}>
          <Text style={st.dockLabel}>Today's dock count</Text>
          <Text style={st.dockText}>{match.summary || 'Counts posted'}</Text>
          <View style={st.dockActions}>
            {match.booking_url ? <SmallBtn tone="accent" icon="calendar-outline" label="Book this boat" onPress={() => { track('book_tap', { landing: match.landing_slug, where: 'bite' }); Linking.openURL(match.booking_url!).catch(() => {}); }} /> : null}
            {onOpenCounts ? <SmallBtn icon="list-outline" label="See in Counts" onPress={() => onOpenCounts(match.landing_slug)} /> : null}
          </View>
        </View>
      ) : null}
      {viewer !== null ? <Lightbox photos={photos} index={viewer} onClose={() => setViewer(null)} /> : null}
    </Card>
  );
}

function SetupSheet({ captain, onClose, onSaved }: { captain: Captain | null; onClose: () => void; onSaved: (c: Captain) => void }) {
  const st = useSt();
  // Start from any change that's already waiting for approval, so the captain edits on top of it.
  const pend = captain?.pending_changes ?? null;
  const approved = captain?.status === 'approved';
  const [boat, setBoat] = useState(pend?.boat_name ?? captain?.boat_name ?? '');
  const [name, setName] = useState((pend && 'captain_name' in pend ? pend.captain_name : captain?.captain_name) ?? '');
  const [port, setPort] = useState((pend && 'home_port' in pend ? pend.home_port : captain?.home_port) ?? '');
  const [logoUri, setLogoUri] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(pend?.logo_path ?? captain?.logo_path ?? null);
  const [busy, setBusy] = useState(false);

  const pickLogo = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.9, exif: false, mediaTypes: ['images'] as any });
    if (!r.canceled && r.assets[0]) setLogoUri(r.assets[0].uri);
  };

  const save = async () => {
    if (boat.trim().length < 2) return Alert.alert('Add your boat name first.');
    setBusy(true);
    try {
      let url = logoUrl;
      if (logoUri) url = await uploadImage(logoUri, 'logo');
      const c = await applyCaptain(boat.trim(), name.trim(), port.trim(), url);
      track('captain_apply', approved ? { edit: true } : undefined);
      if (approved && c.pending_changes) Alert.alert('Sent for approval', "Your changes go live as soon as Channel Nav approves them. Your current profile stays up until then.");
      onSaved(c);
    } catch (e: any) {
      Alert.alert('Could not save', e?.message || String(e));
    } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={st.modalWrap} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Pressable style={st.scrim} onPress={onClose} />
      <View style={st.modalDock}>
        <Sheet maxHeight={560} onClose={onClose}>
          <Text style={st.sheetTitle}>{captain ? 'Edit boat profile' : 'Set up your captain profile'}</Text>
          <Text style={st.label}>BOAT NAME</Text>
          <TextInput value={boat} onChangeText={setBoat} placeholder="e.g. Reel Deal Sportfishing" placeholderTextColor={colors.faint} autoCorrect={false} autoCapitalize="words" style={st.input} />
          <Text style={st.label}>BOAT LOGO</Text>
          <Pressable style={st.logoBox} onPress={pickLogo} accessibilityRole="button" accessibilityLabel="Add your logo">
            {logoUri || logoUrl ? <Image source={{ uri: logoUri || logoUrl! }} style={st.logoImg} />
              : <View style={st.logoEmpty}><Ionicons name="image-outline" size={28} color={colors.muted} /><Text style={st.logoHint}>Tap to add your logo</Text><Text style={st.logoHint2}>Square image looks best</Text></View>}
          </Pressable>
          <Text style={st.label}>HOME PORT</Text>
          <TextInput value={port} onChangeText={setPort} placeholder="e.g. Dana Point Harbor" placeholderTextColor={colors.faint} autoCorrect autoCapitalize="words" spellCheck style={st.input} />
          <Text style={st.label}>CAPTAIN NAME</Text>
          <TextInput value={name} onChangeText={setName} placeholder="e.g. Capt. Mike R." placeholderTextColor={colors.faint} autoCorrect={false} autoCapitalize="words" style={st.input} />
          <View style={{ height: 12 }} />
          <Btn label={busy ? 'Saving…' : approved ? 'Submit changes for approval' : captain ? 'Save changes' : 'Submit for approval'} kind="primary" disabled={busy} onPress={save} />
          {!captain ? <Note>New captains are reviewed before the first post goes live.</Note>
            : approved ? <Note>Changes are reviewed by Channel Nav before they go live. Your current profile stays up until then.</Note> : null}
        </Sheet>
      </View>
    </KeyboardAvoidingView>
  );
}

function ComposeSheet({ captain, onClose, onPosted }: { captain: Captain | null; onClose: () => void; onPosted: () => void }) {
  const st = useSt();
  const [caption, setCaption] = useState('');
  const [uris, setUris] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);

  // voice
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [audioUri, setAudioUri] = useState<string | null>(null);
  const [audioSecs, setAudioSecs] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopRef = useRef<() => void>(() => {});

  useEffect(() => { if (captain) postsLeftToday(captain.id).then(setLeft).catch(() => setLeft(null)); }, [captain]);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const stopRec = useCallback(async () => {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    try { await recorder.stop(); setAudioUri(recorder.uri ?? null); } catch { /* ignore */ }
    setRecording(false);
  }, [recorder]);
  stopRef.current = stopRec;

  const startRec = async () => {
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) return Alert.alert('Microphone needed', 'Allow microphone access to record a voice report.');
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e: any) { return Alert.alert('Could not start recording', e?.message || String(e)); }
    setAudioUri(null); setAudioSecs(0); setElapsed(0); setRecording(true);
    timer.current = setInterval(() => setElapsed((e) => { const n = e + 1; setAudioSecs(n); if (n >= MAX_SECS) stopRef.current(); return n; }), 1000);
  };

  const removeAudio = () => { setAudioUri(null); setAudioSecs(0); setElapsed(0); };

  const addPhotos = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.9, exif: false, mediaTypes: ['images'] as any, allowsMultipleSelection: true, selectionLimit: 5 - uris.length });
    if (!r.canceled) setUris((prev) => [...prev, ...r.assets.map((a) => a.uri)].slice(0, 5));
  };

  const post = async () => {
    if (recording) return Alert.alert('Stop the recording first.');
    if (!caption.trim() && !uris.length && !audioUri) return Alert.alert('Add a caption, a photo, or a voice report.');
    setBusy(true);
    try {
      const urls: string[] = [];
      for (const u of uris) urls.push(await uploadImage(u, 'photo'));
      let audioUrl: string | null = null;
      if (audioUri) audioUrl = await uploadAudio(audioUri);
      await createPost(caption.trim(), urls, audioUrl, audioUrl ? audioSecs : null);
      track('bite_post', { audio: audioUrl ? 1 : 0, photos: urls.length });
      onPosted();
    } catch (e: any) {
      Alert.alert('Could not post', e?.message || String(e));
    } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={st.modalWrap} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Pressable style={st.scrim} onPress={onClose} />
      <View style={st.modalDock}>
        <Sheet maxHeight={620} onClose={onClose}>
          <Text style={st.sheetTitle}>New report</Text>

          <Text style={st.label}>VOICE REPORT (optional)</Text>
          {audioUri ? (
            <View style={{ gap: 6 }}>
              <AudioBar url={audioUri} />
              <Pressable onPress={removeAudio} style={st.reRec} hitSlop={6} accessibilityRole="button" accessibilityLabel="Delete recording and record again">
                <Ionicons name="trash-outline" size={14} color={colors.alert} />
                <Text style={st.reRecT}>Delete & record again</Text>
              </Pressable>
            </View>
          ) : recording ? (
            <Pressable style={[st.recBtn, { backgroundColor: colors.alert }]} onPress={stopRec} accessibilityRole="button" accessibilityLabel="Stop recording">
              <Ionicons name="stop" size={20} color="#fff" />
              <Text style={st.recBtnT}>Recording… {fmtDur(elapsed)} — tap to stop</Text>
            </Pressable>
          ) : (
            <Pressable style={st.recBtn} onPress={startRec} accessibilityRole="button" accessibilityLabel="Record a voice report">
              <Ionicons name="mic" size={20} color={colors.accentInk} />
              <Text style={st.recBtnT}>Tap to record · up to 2 min</Text>
            </Pressable>
          )}

          <Text style={st.label}>PHOTOS (up to 5)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {uris.map((u, i) => (
              <View key={i}>
                <Image source={{ uri: u }} style={st.thumb} />
                <Pressable style={st.thumbX} onPress={() => setUris(uris.filter((_, j) => j !== i))} hitSlop={6}><Ionicons name="close-circle" size={22} color="#fff" /></Pressable>
              </View>
            ))}
            {uris.length < 5 ? <Pressable style={st.addPhoto} onPress={addPhotos}><Ionicons name="add" size={28} color={colors.accent} /></Pressable> : null}
          </ScrollView>

          <Text style={st.label}>CAPTION</Text>
          <TextInput value={caption} onChangeText={setCaption} placeholder="What's biting? Where, what, how…" placeholderTextColor={colors.faint}
            autoCorrect autoCapitalize="sentences" spellCheck
            style={[st.input, { height: 88, textAlignVertical: 'top' }]} multiline maxLength={1000} />
          <View style={{ height: 12 }} />
          <Btn label={busy ? 'Posting…' : 'Post report'} kind="primary" disabled={busy} onPress={post} />
          <Note>{left == null ? 'Clears after 4 days.' : `${left} of 3 reports left today · clears after 4 days.`}</Note>
        </Sheet>
      </View>
    </KeyboardAvoidingView>
  );
}

const useSt = makeStyles((colors) => ({
  single: { width: '100%', height: 220, borderRadius: 10, backgroundColor: colors.panelSolid, marginTop: 2 },
  thumbRow: { flexDirection: 'row', gap: 6, marginTop: 2 },
  feedThumbWrap: { flex: 1, aspectRatio: 1, borderRadius: 9, overflow: 'hidden' },
  feedThumb: { width: '100%', height: '100%', backgroundColor: colors.panelSolid },
  fifth: { marginTop: 6 },
  reRec: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 2 },
  reRecT: { color: colors.alert, fontSize: 12.5, fontWeight: '600' },
  lbWrap: { flex: 1, backgroundColor: 'rgba(0,0,0,0.96)', justifyContent: 'center' },
  lbClose: { position: 'absolute', top: 54, right: 20, zIndex: 2, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  lbPage: { width: W, alignItems: 'center', justifyContent: 'center' },
  lbImg: { width: W, height: '100%' },
  lbDots: { position: 'absolute', bottom: 48, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 7 },
  lbDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.4)' },
  lbDotOn: { backgroundColor: '#fff' },
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cta: { marginBottom: 2 },
  ctaTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 4 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  boatRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  boat: { color: colors.text, fontSize: 15, fontWeight: '800', flexShrink: 1 },
  meta: { color: colors.muted, fontSize: 12.5, marginTop: 1 },
  caption: { color: colors.text, fontSize: 14.5, lineHeight: 20, marginBottom: 8 },
  carousel: { marginHorizontal: -2 },
  count: { color: colors.muted, fontSize: 12, marginTop: 6 },
  avatar: { backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  avatarT: { color: colors.accentInk, fontWeight: '800', fontSize: 14 },
  audio: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border, borderRadius: 24, paddingVertical: 7, paddingHorizontal: 10, marginTop: 10 },
  audioBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  audioT: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  // dock-count strip (the bridge to Fish reports): the boat's official count + Book / See in Counts
  dock: { marginTop: 10, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10 },
  dockLabel: { color: colors.muted, fontSize: 11, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' },
  dockText: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 2 },
  dockActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  // sheets
  modalWrap: { flex: 1, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalDock: { paddingHorizontal: 8, paddingBottom: 8 },
  sheetTitle: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 6, paddingHorizontal: 2 },
  label: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, marginTop: 8, marginBottom: 4, paddingHorizontal: 2 },
  input: { backgroundColor: colors.panelSolid, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16 },
  recBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 14 },
  recBtnT: { color: colors.accentInk, fontSize: 15, fontWeight: '800' },
  recDone: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.panelSolid, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14 },
  recDoneT: { color: colors.text, fontSize: 14, fontWeight: '700', flex: 1 },
  logoBox: { height: 140, borderRadius: 14, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.accent, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.panelSolid },
  logoImg: { width: 120, height: 120, borderRadius: 14 },
  logoEmpty: { alignItems: 'center', gap: 3 },
  logoHint: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 4 },
  logoHint2: { color: colors.muted, fontSize: 12 },
  thumb: { width: 84, height: 84, borderRadius: 10, backgroundColor: colors.panelSolid },
  thumbX: { position: 'absolute', top: -6, right: -6 },
  addPhoto: { width: 84, height: 84, borderRadius: 10, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
}));
