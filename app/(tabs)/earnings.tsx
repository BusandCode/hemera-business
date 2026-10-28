import { useCallback, useState } from 'react';
import { useLiveRefresh } from '../../src/hooks/useLiveRefresh';
import {
  View, Text, ScrollView, StyleSheet, RefreshControl, ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { BusinessHeader } from '../../src/components/BusinessHeader';
import { supabase } from '../../src/lib/supabase';
import { getVendorEarnings, formatKobo, EMPTY_EARNINGS, type EarningsSummary } from '../../src/lib/earnings';
import { useAuth } from '../../src/context/AuthContext';

type Payout = {
  id: string;
  amount_kobo: number;
  status: string;
  created_at: string;
  reference: string | null;
};

export default function EarningsScreen() {
  const router = useRouter();
  const { vendor } = useAuth();
  const [earnings, setEarnings] = useState<EarningsSummary>(EMPTY_EARNINGS);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    try {
      const [summary, { data: payoutRows }] = await Promise.all([
        getVendorEarnings(vendor.id),
        supabase
          .from('vendor_payouts')
          .select('id, amount_kobo, status, created_at, reference')
          .eq('vendor_id', vendor.id)
          .order('created_at', { ascending: false }),
      ]);
      setEarnings(summary);
      setPayouts((payoutRows ?? []) as Payout[]);
    } catch (e) {
      console.warn('[earnings] load failed', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useLiveRefresh(load, ['orders', 'vendor_payouts']);   // updates by itself

  const onRefresh = () => { setRefreshing(true); load(); };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <BusinessHeader />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Earnings</Text>
        </View>

        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(40) }} />
        ) : (
          <>
            <View style={styles.heroCard}>
              <View style={styles.heroTop}>
                <View style={styles.heroIcon}>
                  <Feather name="bar-chart-2" size={ms(18)} color="#fff" />
                </View>
                {/* <View style={styles.livePill}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveText}>Live</Text>
                </View> */}
              </View>

              <Text style={styles.heroLabel}>TOTAL EARNINGS</Text>
              <Text style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit>
                {formatKobo(earnings.earnedKobo)}
              </Text>
              {/* <Text style={styles.heroNote}>
                {formatKobo(earnings.availableKobo)} available to withdraw
              </Text> */}

              <TouchableOpacity
                style={styles.payoutBtn}
                onPress={() => router.push('/request-payout' as any)}
                activeOpacity={0.9}
              >
                {/* <Feather name="arrow-up-circle" size={ms(18)} color={foodColors.primary} /> */}
                <Text style={styles.payoutBtnText}>Request payout</Text>
                <Feather name="arrow-right" size={ms(16)} color={foodColors.primary} />
              </TouchableOpacity>
            </View>

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Payout History</Text>
              {payouts.length > 0 && (
                <Text style={styles.sectionCount}>
                  {payouts.length} {payouts.length === 1 ? 'payout' : 'payouts'}
                </Text>
              )}
            </View>

            {payouts.length === 0 ? (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIcon}>
                  <Feather name="inbox" size={ms(22)} color={foodColors.textMuted} />
                </View>
                <Text style={styles.emptyTitle}>No payouts yet</Text>
                <Text style={styles.emptyText}>Your payout requests will show up here.</Text>
              </View>
            ) : (
              payouts.map((p) => (
                <View key={p.id} style={styles.payoutRow}>
                  <View style={styles.payoutIcon}>
                    <Feather name="download" size={ms(15)} color={foodColors.primary} />
                  </View>
                  <View style={styles.payoutInfo}>
                    <Text style={styles.payoutTitle} numberOfLines={1}>
                      Payout {p.reference ?? p.id.slice(0, 8).toUpperCase()}
                    </Text>
                    <Text style={styles.payoutSub}>
                      {new Date(p.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                      {' · '}
                      <Text style={{ textTransform: 'capitalize' }}>{p.status}</Text>
                    </Text>
                  </View>
                  <Text style={styles.payoutAmount}>{formatKobo(p.amount_kobo)}</Text>
                </View>
              ))
            )}
          </>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  content: { paddingHorizontal: ms(20), paddingBottom: ms(24) },

  header: { marginBottom: ms(18) },
  title: { fontSize: ms(22), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  subtitle: { fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  heroCard: {
    backgroundColor: foodColors.primary, borderRadius: ms(22),
    padding: ms(20),
    shadowColor: foodColors.primary, shadowOpacity: 0.25,
    shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 5,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(18) },
  heroIcon: {
    width: ms(38), height: ms(38), borderRadius: ms(12),
    backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center',
  },
  livePill: {
    flexDirection: 'row', alignItems: 'center', gap: ms(6),
    backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: ms(20),
    paddingHorizontal: ms(10), paddingVertical: ms(5),
  },
  liveDot: { width: ms(6), height: ms(6), borderRadius: ms(3), backgroundColor: '#fff' },
  liveText: { fontSize: ms(10.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  heroLabel: { fontSize: ms(10.5), fontFamily: fonts.poppins.bold, letterSpacing: 0.8, color: 'rgba(255,255,255,0.8)' },
  heroValue: { fontSize: ms(32), fontFamily: fonts.poppins.bold, color: '#fff', marginTop: ms(4) },
  heroNote: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.75)', marginTop: ms(2), marginBottom: ms(8) },

  payoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',marginTop: ms(15),
    backgroundColor: '#fff', borderRadius: ms(14),
    paddingVertical: ms(14), paddingHorizontal: ms(16),
  },
  payoutBtnText: { flex: 1, textAlign: 'center', fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.primary },

  sectionHeader: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between',
    marginTop: ms(28), marginBottom: ms(12),
  },
  sectionTitle: { fontSize: ms(18), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  sectionCount: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textMuted },

  emptyCard: {
    alignItems: 'center', backgroundColor: foodColors.surface, borderRadius: ms(18),
    paddingVertical: ms(28), paddingHorizontal: ms(20),
    borderWidth: 1, borderColor: foodColors.border,
  },
  emptyIcon: {
    width: ms(48), height: ms(48), borderRadius: ms(24),
    backgroundColor: foodColors.background, alignItems: 'center', justifyContent: 'center',
    marginBottom: ms(12),
  },
  emptyTitle: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  emptyText: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2), textAlign: 'center' },

  payoutRow: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14),
    borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(8),
  },
  payoutIcon: { width: ms(34), height: ms(34), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.1)', alignItems: 'center', justifyContent: 'center' },
  payoutInfo: { flex: 1, minWidth: 0 },
  payoutTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  payoutSub: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  payoutAmount: { fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },

  bottomSpacer: { height: ms(20) },
});