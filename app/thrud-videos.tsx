// Thrud videos (E-Chop): post short videos (max 15 s) of your meals. Hemera approves each video
// before customers see it on Thrud. Customers can like, comment and add the meal to their cart.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { useMyStore } from '../src/lib/store';
import { formatNaira } from '../src/lib/vendor';
import { supabase } from '../src/lib/supabase';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';
import {
  CAPTION_MAX, MAX_BYTES, MAX_SECONDS, STATUS_TEXT, deleteVideo, listMyVideos, listVideoProducts, uploadVideo, videoUrl,
  type MyVideo, type VideoProduct, type VideoStatus,
} from '../src/lib/thrud';

// expo-video is a native module: an app build without it would crash on import, so load it carefully.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ExpoVideo: any = (() => { try { return require('expo-video'); } catch { return null; } })();

const BLUE = '#255DDE';
const TONE: Record<VideoStatus, { bg: string; color: string }> = {
  pending: { bg: 'rgba(245,158,11,0.14)', color: '#B45309' },
  approved: { bg: 'rgba(52,199,89,0.14)', color: '#15803D' },
  rejected: { bg: 'rgba(226,58,46,0.10)', color: foodColors.primary },
};
type Tab = 'all' | VideoStatus;
const TABS: { key: Tab; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'pending', label: 'Waiting' }, { key: 'approved', label: 'Live' }, { key: 'rejected', label: 'Not approved' },
];

type Picked = { uri: string; durationSec: number; mimeType?: string | null };

export default function ThrudVideosScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const { store, loading: storeLoading } = useMyStore(vendor?.id);

  const [videos, setVideos] = useState<MyVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('all');
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);
  const [composer, setComposer] = useState(false);
  const [watching, setWatching] = useState<MyVideo | null>(null);

  const load = useCallback(async () => {
    if (!vendor?.id) return;
    try {
      setVideos(await listMyVideos(vendor.id));
    } catch (e: any) {
      setDialog({ tone: 'error', title: 'Could not load videos', message: e?.message });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [vendor?.id]);

  useEffect(() => { void load(); }, [load]);

  // Live: approval / rejection shows up straight away.
  useEffect(() => {
    if (!vendor?.id) return;
    const ch = supabase
      .channel(`thrud-${vendor.id}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'product_videos', filter: `vendor_id=eq.${vendor.id}` }, () => { void load(); })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [vendor?.id, load]);

  const shown = useMemo(() => (tab === 'all' ? videos : videos.filter((v) => v.status === tab)), [videos, tab]);
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: videos.length, pending: 0, approved: 0, rejected: 0 };
    videos.forEach((v) => { c[v.status] += 1; });
    return c;
  }, [videos]);

  const isWash = vendor?.category === 'ewash';
  const storeReady = !!store && store.status === 'approved';

  function askDelete(v: MyVideo) {
    setDialog({
      tone: 'confirm',
      title: 'Delete this video?',
      message: v.status === 'approved' ? 'Customers will no longer see it on Thrud.' : 'It will be removed.',
      primaryLabel: 'Delete',
      onPrimary: async () => {
        setDialog(null);
        try {
          await deleteVideo(v);
          setVideos((prev) => prev.filter((x) => x.id !== v.id));
        } catch (e: any) {
          setDialog({ tone: 'error', title: 'Could not delete', message: e?.message });
        }
      },
      secondaryLabel: 'Cancel',
      onSecondary: () => setDialog(null),
    });
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Feather name="chevron-left" size={ms(24)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Thrud videos</Text>
        <View style={styles.backBtn} />
      </View>

      {isWash ? (
        <View style={styles.center}><Text style={styles.muted}>Thrud videos are for E-Chop restaurants.</Text></View>
      ) : loading || storeLoading ? (
        <View style={styles.center}><ActivityIndicator color={foodColors.primary} /></View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(v) => v.id}
          contentContainerStyle={{ paddingHorizontal: ms(20), paddingBottom: insets.bottom + ms(110) }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
          ListHeaderComponent={
            <View>
              <View style={styles.intro}>
                <Feather name="film" size={ms(18)} color={BLUE} />
                <Text style={styles.introText}>
                  Post a short video (up to {MAX_SECONDS} seconds) of one of your meals. Hemera reviews it first; once approved,
                  customers near you see it on Thrud and can like, comment and add the meal to their cart.
                </Text>
              </View>
              {!storeReady && (
                <View style={styles.warn}>
                  <Feather name="alert-circle" size={ms(15)} color="#B45309" />
                  <Text style={styles.warnText}>{store ? 'Your store needs to be approved before you can post videos.' : 'Set up your store first, then post videos of your meals.'}</Text>
                </View>
              )}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
                {TABS.map((t) => (
                  <TouchableOpacity key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, tab === t.key && styles.tabOn]}>
                    <Text style={[styles.tabText, tab === t.key && styles.tabTextOn]}>{t.label} {counts[t.key]}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Feather name="video" size={ms(34)} color={foodColors.textMuted} />
              <Text style={styles.emptyTitle}>{tab === 'all' ? 'No videos yet' : 'Nothing here'}</Text>
              {tab === 'all' && <Text style={styles.muted}>Tap “Post a video” to share your first meal video.</Text>}
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <TouchableOpacity onPress={() => setWatching(item)} activeOpacity={0.85} style={styles.thumbWrap}>
                {item.product?.image_url ? <Image source={{ uri: item.product.image_url }} style={styles.thumb} /> : <View style={[styles.thumb, { backgroundColor: '#222' }]} />}
                <View style={styles.playDot}><Feather name="play" size={ms(14)} color="#fff" /></View>
              </TouchableOpacity>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.cardTitle} numberOfLines={1}>{item.product?.name ?? 'Meal'}</Text>
                {!!item.caption && <Text style={styles.cardCaption} numberOfLines={2}>{item.caption}</Text>}
                <View style={[styles.pill, { backgroundColor: TONE[item.status].bg }]}>
                  <Text style={[styles.pillText, { color: TONE[item.status].color }]}>{STATUS_TEXT[item.status]}</Text>
                </View>
                {item.status === 'rejected' && !!item.reject_reason && (
                  <Text style={styles.reason}>Reason: {item.reject_reason}</Text>
                )}
                {item.status === 'approved' && (
                  <Text style={styles.stats}>👍 {item.like_count}   💬 {item.comment_count}</Text>
                )}
                <Text style={styles.date}>{new Date(item.created_at).toLocaleString()}</Text>
              </View>
              <TouchableOpacity onPress={() => askDelete(item)} hitSlop={10} style={{ padding: 4 }}>
                <Feather name="trash-2" size={ms(17)} color={foodColors.textMuted} />
              </TouchableOpacity>
            </View>
          )}
        />
      )}

      {!isWash && (
        <View style={[styles.footer, { paddingBottom: insets.bottom + ms(14) }]}>
          <TouchableOpacity style={[styles.primaryBtn, !storeReady && { opacity: 0.5 }]} disabled={!storeReady} onPress={() => setComposer(true)}>
            <Feather name="plus" size={ms(18)} color="#fff" />
            <Text style={styles.primaryText}>Post a video</Text>
          </TouchableOpacity>
        </View>
      )}

      {composer && store && vendor && (
        <Composer
          vendorId={vendor.id}
          storeId={store.id}
          onClose={() => setComposer(false)}
          onDone={() => {
            setComposer(false);
            void load();
            setDialog({ tone: 'success', title: 'Video sent for review', message: 'Hemera will review it. You’ll get a notification once it’s approved or if it needs changes.' });
          }}
        />
      )}

      <Modal visible={!!watching} transparent animationType="fade" onRequestClose={() => setWatching(null)}>
        <View style={styles.watchBg}>
          {watching && (ExpoVideo
            ? <Player uri={videoUrl(watching.video_path)} />
            : <Text style={styles.watchNote}>Update the Hemera Business app to play videos here.</Text>)}
          <TouchableOpacity style={[styles.watchClose, { top: insets.top + 10 }]} onPress={() => setWatching(null)}>
            <Feather name="x" size={24} color="#fff" />
          </TouchableOpacity>
        </View>
      </Modal>

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

function Player({ uri }: { uri: string }) {
  const player = ExpoVideo.useVideoPlayer(uri, (p: any) => { p.loop = true; p.play(); });
  const VideoView = ExpoVideo.VideoView;
  return <VideoView player={player} style={{ width: '100%', height: '80%' }} contentFit="contain" nativeControls />;
}

function Composer({ vendorId, storeId, onClose, onDone }: { vendorId: string; storeId: string; onClose: () => void; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [products, setProducts] = useState<VideoProduct[] | null>(null);
  const [productId, setProductId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    listVideoProducts(storeId)
      .then((rows) => setProducts(rows))
      .catch((e) => { setErr(e?.message ?? 'Could not load your meals.'); setProducts([]); });
  }, [storeId]);

  const approved = (products ?? []).filter((p) => (p.review_status ?? 'approved') === 'approved');
  const waiting = (products ?? []).length - approved.length;

  async function pick(fromCamera: boolean) {
    setErr(null);
    const perm = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { setErr(fromCamera ? 'Allow camera access to record a video.' : 'Allow access to your videos to pick one.'); return; }
    const opts = { mediaTypes: ['videos'] as any, videoMaxDuration: MAX_SECONDS, allowsEditing: true, quality: 0.7 as any };
    const result = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (result.canceled || !result.assets?.[0]) return;
    const a = result.assets[0];
    const secs = typeof a.duration === 'number' ? a.duration / 1000 : NaN;   // expo-image-picker gives milliseconds
    if (!Number.isFinite(secs) || secs <= 0) { setErr('Could not read how long this video is. Try another one.'); return; }
    if (secs > MAX_SECONDS + 0.5) { setErr(`This video is ${Math.round(secs)} seconds. Videos can be at most ${MAX_SECONDS} seconds — trim it and try again.`); return; }
    if (a.fileSize && a.fileSize > MAX_BYTES) { setErr('This video is too big (max 50 MB). Pick a shorter or lower-quality video.'); return; }
    setPicked({ uri: a.uri, durationSec: Math.min(secs, MAX_SECONDS), mimeType: a.mimeType });
  }

  async function submit() {
    if (!productId || !picked) return;
    setBusy(true); setErr(null);
    try {
      await uploadVideo({ vendorId, storeId, productId, localUri: picked.uri, durationSec: picked.durationSec, caption, mimeType: picked.mimeType });
      onDone();
    } catch (e: any) {
      setErr(e?.message ?? 'Could not upload the video.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => !busy && onClose()}>
      <KeyboardAvoidingView behavior="padding" style={styles.sheetWrap}>
      <Pressable style={styles.sheetBg} onPress={() => !busy && onClose()} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle}>Post a video</Text>
          <TouchableOpacity onPress={onClose} disabled={busy} hitSlop={10}><Feather name="x" size={20} color={foodColors.textPrimary} /></TouchableOpacity>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 6 }}>
          <Text style={styles.label}>1. Which meal is this video of?</Text>
          {products === null ? (
            <ActivityIndicator color={foodColors.primary} style={{ marginVertical: 12 }} />
          ) : approved.length === 0 ? (
            <Text style={styles.muted}>You have no approved meals yet. Add meals in your store and wait for approval.</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
              {approved.map((p) => (
                <TouchableOpacity key={p.id} onPress={() => setProductId(p.id)} style={[styles.meal, productId === p.id && styles.mealOn]}>
                  {p.image_url ? <Image source={{ uri: p.image_url }} style={styles.mealImg} /> : <View style={[styles.mealImg, { backgroundColor: foodColors.border }]} />}
                  <Text style={styles.mealName} numberOfLines={2}>{p.name}</Text>
                  <Text style={styles.mealPrice}>{formatNaira(Math.round(p.price_kobo / 100))}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
          {waiting > 0 && <Text style={styles.hint}>{waiting} meal{waiting === 1 ? ' is' : 's are'} still waiting for approval and can’t have videos yet.</Text>}

          <Text style={styles.label}>2. Video (max {MAX_SECONDS} seconds)</Text>
          {picked ? (
            <View style={styles.pickedRow}>
              <Feather name="check-circle" size={18} color="#15803D" />
              <Text style={styles.pickedText}>Video ready · {Math.round(picked.durationSec)} s</Text>
              <TouchableOpacity onPress={() => setPicked(null)} disabled={busy}><Text style={styles.change}>Change</Text></TouchableOpacity>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity style={styles.pickBtn} onPress={() => pick(true)}>
                <Feather name="video" size={18} color={BLUE} /><Text style={styles.pickText}>Record</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.pickBtn} onPress={() => pick(false)}>
                <Feather name="image" size={18} color={BLUE} /><Text style={styles.pickText}>From gallery</Text>
              </TouchableOpacity>
            </View>
          )}

          <Text style={styles.label}>3. Caption (optional)</Text>
          <TextInput
            value={caption}
            onChangeText={setCaption}
            maxLength={CAPTION_MAX}
            placeholder="e.g. Smoky party jollof with grilled chicken"
            placeholderTextColor={foodColors.textMuted}
            style={styles.input}
            multiline
          />
          <Text style={styles.counter}>{caption.length}/{CAPTION_MAX}</Text>

          {!!err && <Text style={styles.err}>{err}</Text>}
        </ScrollView>
        <TouchableOpacity style={[styles.primaryBtn, (!productId || !picked || busy) && { opacity: 0.5 }]} disabled={!productId || !picked || busy} onPress={submit}>
          {busy ? <ActivityIndicator color="#fff" /> : <><Feather name="upload" size={ms(17)} color="#fff" /><Text style={styles.primaryText}>Send for approval</Text></>}
        </TouchableOpacity>
        {busy && <Text style={[styles.hint, { textAlign: 'center' }]}>Uploading… keep the app open.</Text>}
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { fontFamily: fonts.poppins.semiBold, fontSize: ms(17), color: foodColors.textPrimary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  muted: { fontFamily: fonts.poppins.regular, fontSize: ms(12.5), color: foodColors.textSecondary, textAlign: 'center' },

  intro: { flexDirection: 'row', gap: 10, backgroundColor: 'rgba(37,93,222,0.08)', borderRadius: 14, padding: 12, marginBottom: 12 },
  introText: { flex: 1, fontFamily: fonts.poppins.regular, fontSize: ms(12), color: foodColors.textPrimary, lineHeight: ms(18) },
  warn: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: 'rgba(245,158,11,0.12)', borderRadius: 12, padding: 10, marginBottom: 12 },
  warnText: { flex: 1, fontFamily: fonts.poppins.medium, fontSize: ms(12), color: '#92400E' },
  tabs: { gap: 8, paddingBottom: 12 },
  tab: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: foodColors.surface, borderWidth: 1, borderColor: foodColors.border },
  tabOn: { backgroundColor: foodColors.primaryDark, borderColor: foodColors.primaryDark },
  tabText: { fontFamily: fonts.poppins.semiBold, fontSize: ms(11.5), color: foodColors.textSecondary },
  tabTextOn: { color: '#fff' },

  empty: { alignItems: 'center', gap: 6, paddingVertical: 40 },
  emptyTitle: { fontFamily: fonts.poppins.semiBold, fontSize: ms(14), color: foodColors.textPrimary },

  card: { flexDirection: 'row', gap: 12, backgroundColor: foodColors.surface, borderRadius: 16, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: foodColors.border },
  thumbWrap: { width: ms(64), height: ms(86), borderRadius: 12, overflow: 'hidden' },
  thumb: { width: '100%', height: '100%' },
  playDot: { position: 'absolute', top: '50%', left: '50%', marginLeft: -14, marginTop: -14, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontFamily: fonts.poppins.semiBold, fontSize: ms(13.5), color: foodColors.textPrimary },
  cardCaption: { fontFamily: fonts.poppins.regular, fontSize: ms(12), color: foodColors.textSecondary, marginTop: 1 },
  pill: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, marginTop: 6 },
  pillText: { fontFamily: fonts.poppins.semiBold, fontSize: ms(10.5) },
  reason: { fontFamily: fonts.poppins.regular, fontSize: ms(11.5), color: foodColors.primary, marginTop: 4 },
  stats: { fontFamily: fonts.poppins.medium, fontSize: ms(11.5), color: foodColors.textPrimary, marginTop: 4 },
  date: { fontFamily: fonts.poppins.regular, fontSize: ms(10.5), color: foodColors.textMuted, marginTop: 4 },

  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: ms(20), paddingTop: 12, backgroundColor: foodColors.background },
  primaryBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: BLUE, borderRadius: 14, paddingVertical: ms(14) },
  primaryText: { color: '#fff', fontFamily: fonts.poppins.semiBold, fontSize: ms(14) },

  watchBg: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  watchClose: { position: 'absolute', right: 16, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  watchNote: { color: '#fff', fontFamily: fonts.poppins.medium, fontSize: ms(13), textAlign: 'center', paddingHorizontal: 30 },

  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheetBg: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: foodColors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: ms(20), paddingTop: 14, maxHeight: '88%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  sheetTitle: { fontFamily: fonts.poppins.semiBold, fontSize: ms(16), color: foodColors.textPrimary },
  label: { fontFamily: fonts.poppins.semiBold, fontSize: ms(12.5), color: foodColors.textPrimary, marginTop: 14, marginBottom: 8 },
  hint: { fontFamily: fonts.poppins.regular, fontSize: ms(11), color: foodColors.textSecondary, marginTop: 6 },
  meal: { width: ms(96), borderRadius: 12, borderWidth: 1.5, borderColor: foodColors.border, padding: 6 },
  mealOn: { borderColor: BLUE, backgroundColor: 'rgba(37,93,222,0.06)' },
  mealImg: { width: '100%', height: ms(62), borderRadius: 8 },
  mealName: { fontFamily: fonts.poppins.medium, fontSize: ms(11), color: foodColors.textPrimary, marginTop: 4 },
  mealPrice: { fontFamily: fonts.poppins.semiBold, fontSize: ms(11), color: foodColors.textPrimary },
  pickBtn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: BLUE, borderRadius: 12, paddingVertical: 12 },
  pickText: { fontFamily: fonts.poppins.semiBold, fontSize: ms(13), color: BLUE },
  pickedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(52,199,89,0.1)', borderRadius: 12, padding: 12 },
  pickedText: { flex: 1, fontFamily: fonts.poppins.medium, fontSize: ms(12.5), color: foodColors.textPrimary },
  change: { fontFamily: fonts.poppins.semiBold, fontSize: ms(12.5), color: BLUE },
  input: { borderWidth: 1, borderColor: foodColors.border, borderRadius: 12, padding: 12, minHeight: 64, textAlignVertical: 'top', fontFamily: fonts.poppins.regular, fontSize: ms(13), color: foodColors.textPrimary },
  counter: { alignSelf: 'flex-end', fontFamily: fonts.poppins.regular, fontSize: ms(10.5), color: foodColors.textMuted, marginTop: 4 },
  err: { fontFamily: fonts.poppins.medium, fontSize: ms(12), color: foodColors.primary, marginTop: 10 },
});
