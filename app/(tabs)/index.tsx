import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, RefreshControl, ActivityIndicator, Pressable, Switch,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { BusinessHeader } from '../../src/components/BusinessHeader';
import { useAuth } from '../../src/context/AuthContext';
import { useAvailability } from '../../src/context/AvailabilityContext';
import { supabase } from '../../src/lib/supabase';
import { formatNaira } from '../../src/lib/vendor';

type Stat = { label: string; value: string; icon: keyof typeof Feather.glyphMap; color: string };

// New = broadcast offers still open for the vendor to accept.
const NEW_STATUSES = ['scheduled', 'broadcast', 'pending', 'placed'];
const PROGRESS_STATUSES = ['accepted', 'processing', 'picked-up', 'preparing', 'in-progress'];
const READY_STATUSES = ['ready', 'ready-for-dispatch'];
const DONE_STATUSES = ['delivered', 'completed'];
const CANCELLED_STATUSES = ['cancelled', 'canceled', 'rejected', 'failed', 'refunded'];

const forest = foodColors.forestGreen;
const AMBER = { bg: 'rgba(245,158,11,0.14)', color: '#B45309' };

function statusTone(status: string) {
  if (NEW_STATUSES.includes(status)) return AMBER;
  if (READY_STATUSES.includes(status)) return { bg: 'rgba(31,107,79,0.12)', color: forest };
  if (DONE_STATUSES.includes(status)) return { bg: 'rgba(52,199,89,0.16)', color: '#1B7A38' };
  if (CANCELLED_STATUSES.includes(status)) return { bg: 'rgba(255,59,48,0.10)', color: foodColors.error };
  return { bg: 'rgba(37,93,222,0.10)', color: foodColors.badgeBlue };
}

export default function HomeScreen() {
  const router = useRouter();
  const { vendor } = useAuth();

  const [stats, setStats] = useState<Stat[]>([]);
  const [recent, setRecent] = useState<any[]>([]);
  const [earnings, setEarnings] = useState({ totalKobo: 0, availableKobo: 0 });
  const [storeStatus, setStoreStatus] = useState<'none' | 'pending' | 'published'>('published');
  const { accepting, busy: availabilityBusy, setAccepting: toggleAccepting } = useAvailability();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // ASSUMPTION: adjust to however the business category is stored on `vendor`.
  const category = String((vendor as any)?.business_category ?? (vendor as any)?.category ?? '').toLowerCase();
  const isWash = category.includes('wash');
  const needsStore = !isWash && storeStatus !== 'published';

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    try {
      const [ordersRes, earningsRes, storeRes] = await Promise.all([
        supabase
          .from('orders')
          .select('id, status, total_kobo, metadata, created_at')
          .eq('vendor_id', vendor.id)
          .order('created_at', { ascending: false })
          .limit(50),
        // ASSUMPTION: a ledger-backed view. Earnings must come from the ledger, not gross order totals.
        supabase
          .from('vendor_earnings')
          .select('total_kobo, available_kobo')
          .eq('vendor_id', vendor.id)
          .maybeSingle(),
        // ASSUMPTION: E-Chop only; ignored for E-Wash.
        supabase
          .from('stores')
          .select('id, status')
          .eq('vendor_id', vendor.id)
          .limit(1),
      ]);

      const list = (ordersRes.data ?? []) as any[];
      const count = (statuses: string[]) => list.filter((o) => statuses.includes(String(o.status))).length;

      setStats([
        { label: 'New orders',         value: String(count(NEW_STATUSES)),      icon: 'bell',         color: foodColors.primary },
        { label: 'In progress',        value: String(count(PROGRESS_STATUSES)), icon: 'clock',        color: foodColors.badgeBlue },
        isWash
          ? { label: 'Ready for dispatch', value: String(count(READY_STATUSES)), icon: 'truck',       color: forest }
          : { label: 'Ready',              value: String(count(READY_STATUSES)), icon: 'package',     color: forest },
        { label: 'Completed',          value: String(count(DONE_STATUSES)),     icon: 'check-circle', color: foodColors.success },
      ]);

      setRecent(list.slice(0, 3));

      const e: any = earningsRes.data;
      setEarnings({ totalKobo: Number(e?.total_kobo ?? 0), availableKobo: Number(e?.available_kobo ?? 0) });

      const store: any = (storeRes.data ?? [])[0];
      setStoreStatus(!store ? 'none' : store.status === 'published' ? 'published' : 'pending');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [vendor?.id, isWash]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = () => { setRefreshing(true); load(); };

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  })();

  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <BusinessHeader />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.title} numberOfLines={2} ellipsizeMode="tail">
          {greeting}, {vendor?.business_name ?? 'there'}
        </Text>
        <Text style={styles.subtitle}>{today}</Text>

        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(40) }} />
        ) : (
          <>
            {/* E-Chop onboarding: primary action until the store is published */}
            {needsStore && (
              <View style={styles.setupCard}>
                <View style={styles.setupGlow} />
                <View style={styles.setupTop}>
                  <View style={styles.setupIcon}>
                    <Feather name="shopping-bag" size={ms(20)} color="#fff" />
                  </View>
                  <View style={styles.setupBadge}>
                    <Text style={styles.setupBadgeText}>
                      {storeStatus === 'pending' ? 'Pending approval' : 'Not set up'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.setupTitle}>Set up your store</Text>
                <Text style={styles.setupText}>
                  Create your store to start listing products and receiving customer orders on Hemera eShop.
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.setupBtn, pressed && { opacity: 0.9 }]}
                  onPress={() => router.push('/services' as any)}
                >
                  <Text style={styles.setupBtnText}>Create store</Text>
                  <Feather name="arrow-right" size={ms(16)} color="#fff" />
                </Pressable>
              </View>
            )}

            {/* E-Wash availability */}
            {isWash && (
              <View style={styles.availCard}>
                <View style={[styles.availIcon, { backgroundColor: accepting ? 'rgba(52,199,89,0.14)' : 'rgba(26,26,26,0.06)' }]}>
                  <View style={[styles.availDot, accepting ? styles.availDotOn : styles.availDotOff]} />
                </View>
                <View style={styles.availInfo}>
                  <Text style={styles.availTitle}>{accepting ? 'Accepting orders' : 'Paused'}</Text>
                  <Text style={styles.availSub} numberOfLines={1}>
                    {accepting ? 'Receiving offers in your service area' : 'No new offers. Accepted orders continue.'}
                  </Text>
                </View>
                <Switch
                  value={accepting}
                  onValueChange={toggleAccepting}
                  disabled={availabilityBusy}
                  trackColor={{ false: '#CFC8BF', true: foodColors.success }}
                  thumbColor="#fff"
                  ios_backgroundColor="#CFC8BF"
                />
              </View>
            )}

            {/* Earnings */}
            <View style={styles.earnCard}>
              <View style={styles.earnGlow} />
              <View style={styles.earnRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.earnLabel}>Total earnings</Text>
                  <Text style={styles.earnValue}>{formatNaira(Math.round(earnings.totalKobo / 100))}</Text>
                  <Text style={styles.earnSub}>
                    {formatNaira(Math.round(earnings.availableKobo / 100))} available to withdraw
                  </Text>
                </View>
                <Pressable
                  style={({ pressed }) => [styles.earnBtn, pressed && { opacity: 0.9 }]}
                  onPress={() => router.push('/request-payout' as any)}
                >
                  <Text style={styles.earnBtnText}>Withdraw</Text>
                  <Feather name="arrow-up-right" size={ms(14)} color="#fff" />
                </Pressable>
              </View>
            </View>

            <View style={styles.grid}>
              {stats.map((s) => (
                <View key={s.label} style={styles.statCard}>
                  <View style={[styles.statIcon, { backgroundColor: `${s.color}1a` }]}>
                    <Feather name={s.icon} size={ms(16)} color={s.color} />
                  </View>
                  <Text style={styles.statValue}>{s.value}</Text>
                  <Text style={styles.statLabel}>{s.label}</Text>
                </View>
              ))}
            </View>

            <View style={styles.sectionRow}>
              <Text style={styles.sectionTitle}>Recent orders</Text>
              {recent.length > 0 && (
                <Pressable onPress={() => router.push('/orders' as any)} hitSlop={8}>
                  <Text style={styles.seeAll}>See all</Text>
                </Pressable>
              )}
            </View>

            {recent.length === 0 ? (
              <View style={styles.emptyCard}>
                <Feather name="inbox" size={ms(18)} color={foodColors.textMuted} />
                <Text style={styles.emptyText}>No orders yet</Text>
              </View>
            ) : (
              recent.map((o) => {
                const status = String(o.status ?? '').toLowerCase();
                const label = status.replace(/-/g, ' ');
                const tone = statusTone(status);
                const metaRef = o.metadata?.ref;
                const ref = (metaRef && String(metaRef).trim())
                  ? String(metaRef).toUpperCase()
                  : String(o.id).replace(/-/g, '').slice(0, 8).toUpperCase();
                return (
                  <Pressable
                    key={o.id}
                    style={({ pressed }) => [styles.orderRow, pressed && { opacity: 0.92 }]}
                    onPress={() => router.push({ pathname: '/order-details', params: { id: o.id } } as any)}
                  >
                    <View style={styles.orderIcon}>
                      <Feather name="package" size={ms(16)} color={foodColors.primary} />
                    </View>
                    <View style={styles.orderInfo}>
                      <Text style={styles.orderTitle} numberOfLines={1}>Order #{ref}</Text>
                      <Text style={styles.orderSub} numberOfLines={1}>
                        {String(o.metadata?.title ?? 'Order')}
                      </Text>
                    </View>
                    <View style={styles.orderRight}>
                      <Text style={styles.orderAmount}>
                        {formatNaira(Math.round(Number(o.total_kobo ?? 0) / 100))}
                      </Text>
                      <View style={[styles.orderPill, { backgroundColor: tone.bg }]}>
                        <Text style={[styles.orderPillText, { color: tone.color }]} numberOfLines={1}>
                          {label.charAt(0).toUpperCase() + label.slice(1)}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })
            )}
          </>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

const DARK = foodColors.primaryDark;
const SOFT_TEXT = '#6B655F'; // darker than textSecondary so small text stays readable

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  content: { paddingHorizontal: ms(20), paddingBottom: ms(24) },
  title: { fontSize: ms(17), lineHeight: ms(23), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, letterSpacing: -0.3 },
  subtitle: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: SOFT_TEXT, marginTop: ms(2), marginBottom: ms(20) },

  // E-Chop setup
  setupCard: { backgroundColor: DARK, borderRadius: ms(24), padding: ms(20), marginBottom: ms(12), overflow: 'hidden' },
  setupGlow: { position: 'absolute', top: -ms(70), right: -ms(50), width: ms(200), height: ms(200), borderRadius: ms(100), backgroundColor: 'rgba(226,58,46,0.35)' },
  setupTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(14) },
  setupIcon: { width: ms(42), height: ms(42), borderRadius: ms(14), backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center' },
  setupBadge: { paddingHorizontal: ms(10), paddingVertical: ms(4), borderRadius: ms(999), backgroundColor: 'rgba(255,255,255,0.12)' },
  setupBadgeText: { fontSize: ms(10), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  setupTitle: { fontSize: ms(16), lineHeight: ms(22), fontFamily: fonts.poppins.bold, color: '#fff' },
  setupText: { fontSize: ms(11), lineHeight: ms(17), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)', marginTop: ms(4), marginBottom: ms(14) },
  setupBtn: { height: ms(46), borderRadius: ms(14), backgroundColor: foodColors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8) },
  setupBtnText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },

  // E-Wash availability
  availCard: { flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface, borderRadius: ms(20), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(12) },
  availIcon: { width: ms(38), height: ms(38), borderRadius: ms(12), alignItems: 'center', justifyContent: 'center' },
  availDot: { width: ms(10), height: ms(10), borderRadius: ms(5) },
  availDotOn: { backgroundColor: foodColors.success, borderWidth: ms(4), borderColor: 'rgba(52,199,89,0.25)', width: ms(18), height: ms(18), borderRadius: ms(9) },
  availDotOff: { backgroundColor: foodColors.textSecondary },
  availInfo: { flex: 1, minWidth: 0 },
  availTitle: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  availSub: { fontSize: ms(10.5), fontFamily: fonts.poppins.regular, color: SOFT_TEXT, marginTop: ms(1) },

  // Earnings
  earnCard: { backgroundColor: DARK, borderRadius: ms(24), padding: ms(20), overflow: 'hidden', marginBottom: ms(12) },
  earnGlow: { position: 'absolute', top: -ms(70), right: -ms(50), width: ms(200), height: ms(200), borderRadius: ms(100), backgroundColor: 'rgba(226,58,46,0.3)' },
  earnRow: { flexDirection: 'row', alignItems: 'flex-end', gap: ms(12) },
  earnLabel: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)' },
  earnValue: { fontSize: ms(26), lineHeight: ms(36), fontFamily: fonts.poppins.bold, color: '#fff', letterSpacing: -0.8 },
  earnSub: { fontSize: ms(10.5), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)' },
  earnBtn: { height: ms(38), paddingHorizontal: ms(16), borderRadius: ms(12), backgroundColor: foodColors.primary, flexDirection: 'row', alignItems: 'center', gap: ms(6) },
  earnBtnText: { fontSize: ms(11.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: ms(10) },
  statCard: { width: '48.5%', backgroundColor: foodColors.surface, borderRadius: ms(18), padding: ms(14), borderWidth: 1, borderColor: foodColors.border },
  statIcon: { width: ms(32), height: ms(32), borderRadius: ms(10), alignItems: 'center', justifyContent: 'center', marginBottom: ms(10) },
  statValue: { fontSize: ms(18), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  statLabel: { fontSize: ms(10.5), fontFamily: fonts.poppins.regular, color: SOFT_TEXT, marginTop: ms(1) },

  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: ms(26), marginBottom: ms(12) },
  sectionTitle: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  seeAll: { fontSize: ms(11.5), fontFamily: fonts.poppins.semiBold, color: '#C22F24' },

  emptyCard: { flexDirection: 'row', alignItems: 'center', gap: ms(10), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(18), borderWidth: 1, borderColor: foodColors.border },
  emptyText: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: SOFT_TEXT },

  orderRow: { flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface, borderRadius: ms(16), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(8) },
  orderIcon: { width: ms(36), height: ms(36), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.1)', alignItems: 'center', justifyContent: 'center' },
  orderInfo: { flex: 1, minWidth: 0 },
  orderTitle: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  orderSub: { fontSize: ms(10.5), fontFamily: fonts.poppins.regular, color: SOFT_TEXT, marginTop: ms(2) },
  orderRight: { alignItems: 'flex-end', gap: ms(5), flexShrink: 0 },
  orderAmount: { fontSize: ms(12), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  orderPill: { paddingHorizontal: ms(8), paddingVertical: ms(3), borderRadius: ms(8) },
  orderPillText: { fontSize: ms(9.5), fontFamily: fonts.poppins.bold },

  bottomSpacer: { height: ms(20) },
});