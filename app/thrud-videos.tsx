// Thrud videos (E-Chop): check how your meal videos are doing — status, likes and comments.
// Videos are added with a product (Products → add / edit a product → "Video for Thrud").
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, RefreshControl,
  ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';
import {
  STATUS_TEXT, listMyVideos,
  type MyVideo, type VideoStatus,
} from '../src/lib/thrud';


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


export default function ThrudVideosScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();

  const [videos, setVideos] = useState<MyVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('all');
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);
  const [followers, setFollowers] = useState<number | null>(null);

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
  useEffect(() => {
    supabase.rpc('hemera_my_store_followers').then(({ data, error }: { data: unknown; error: unknown }) => {
      if (!error && typeof data === 'number') setFollowers(data);
    });
  }, []);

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
      ) : loading ? (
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
                <Feather name="bar-chart-2" size={ms(18)} color={BLUE} />
                <Text style={styles.introText}>
                  Check your likes, comments and followers, and see which videos are live, waiting for approval or not approved.
                  To add a video, open Products and add or edit a meal.
                </Text>
              </View>
              {followers !== null && (
                <View style={styles.statsRow}>
                  <View style={styles.statBox}><Text style={styles.statNum}>{followers.toLocaleString()}</Text><Text style={styles.statLabel}>Followers</Text></View>
                  <View style={styles.statBox}><Text style={styles.statNum}>{videos.reduce((n, v) => n + (v.like_count ?? 0), 0).toLocaleString()}</Text><Text style={styles.statLabel}>Likes</Text></View>
                  <View style={styles.statBox}><Text style={styles.statNum}>{videos.reduce((n, v) => n + (v.comment_count ?? 0), 0).toLocaleString()}</Text><Text style={styles.statLabel}>Comments</Text></View>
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
              {tab === 'all' && <Text style={styles.muted}>Add a video when you add or edit a meal in Products.</Text>}
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <TouchableOpacity onPress={() => router.push(`/thrud-video/${item.id}` as any)} activeOpacity={0.85} style={styles.thumbWrap}>
                {item.product?.image_url ? <Image source={{ uri: item.product.image_url }} style={styles.thumb} /> : <View style={[styles.thumb, { backgroundColor: '#222' }]} />}
                <View style={styles.playDot}><Feather name="play" size={ms(14)} color="#fff" /></View>
              </TouchableOpacity>
              <TouchableOpacity style={{ flex: 1, minWidth: 0 }} activeOpacity={0.8} onPress={() => router.push(`/thrud-video/${item.id}` as any)}>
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
                <Text style={styles.viewLink}>View likes & comments ›</Text>
              </TouchableOpacity>
            </View>
          )}
        />
      )}



      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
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
  statsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  statBox: { flex: 1, backgroundColor: foodColors.surface, borderRadius: 14, borderWidth: 1, borderColor: foodColors.border, paddingVertical: 10, alignItems: 'center' },
  statNum: { fontFamily: fonts.poppins.bold, fontSize: ms(16), color: foodColors.textPrimary },
  statLabel: { fontFamily: fonts.poppins.medium, fontSize: ms(10.5), color: foodColors.textSecondary },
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
  viewLink: { fontFamily: fonts.poppins.semiBold, fontSize: ms(11.5), color: BLUE, marginTop: 5 },
  date: { fontFamily: fonts.poppins.regular, fontSize: ms(10.5), color: foodColors.textMuted, marginTop: 4 },



});
