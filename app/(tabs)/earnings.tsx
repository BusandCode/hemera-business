import { useCallback, useState } from 'react';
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
import { formatNaira } from '../../src/lib/vendor';
import { supabase } from '../../src/lib/supabase';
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
  const [totalKobo, setTotalKobo] = useState(0);
  const [paidKobo, setPaidKobo] = useState(0);
  const [pendingKobo, setPendingKobo] = useState(0);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    try {
      const [{ data: orderRows }, { data: dismissedRows }] = await Promise.all([
        supabase.from('orders').select('id, total_kobo, status').eq('vendor_id', vendor.id),
        supabase.from('vendor_order_dismissals').select('order_id').eq('vendor_id', vendor.id),
      ]);
      const dismissedIds = new Set((dismissedRows ?? []).map((r: any) => r.order_id));

      let total = 0;
      for (const r of (orderRows ?? []) as any[]) {
        total += Number(r.total_kobo ?? 0);
      }
      setTotalKobo(total);

      const { data: payoutRows } = await supabase
        .from('vendor_payouts')
        .select('id, amount_kobo, status, created_at, reference')
        .eq('vendor_id', vendor.id)
        .order('created_at', { ascending: false });

      const list = (payoutRows ?? []) as Payout[];
      setPayouts(list);

      let paid = 0, pending = 0;
      for (const p of list) {
        if (p.status === 'paid') paid += p.amount_kobo;
        else if (p.status === 'pending' || p.status === 'processing') pending += p.amount_kobo;
      }
      setPaidKobo(paid);
      setPendingKobo(pending);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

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
        <Text style={styles.title}>Earnings</Text>
        <Text style={styles.subtitle}>Financial summary and payouts</Text>

        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(40) }} />
        ) : (
          <>
            <View style={styles.grid}>
              <StatCard
                label="TOTAL EARNINGS"
                value={formatNaira(Math.round(totalKobo / 100))}
                icon="bar-chart-2"
                color={foodColors.primary}
              />
              <StatCard
                label="PENDING SETTLEMENTS"
                value={formatNaira(Math.round(pendingKobo / 100))}
                icon="clock"
                color={foodColors.badgeBlue}
              />
              <StatCard
                label="COMPLETED SETTLEMENTS"
                value={formatNaira(Math.round(paidKobo / 100))}
                icon="check-circle"
                color={foodColors.success}
              />
              <StatCard
                label="ACTIVE DEBT"
                value="₦0"
                icon="x-circle"
                color={foodColors.primary}
              />
            </View>

            <Text style={styles.note}>Figures update automatically</Text>

            <TouchableOpacity
              style={styles.payoutBtn}
              onPress={() => router.push('/request-payout' as any)}
              activeOpacity={0.9}
            >
              <Feather name="arrow-up-circle" size={ms(18)} color="#fff" />
              <Text style={styles.payoutBtnText}>Request payout</Text>
              <Feather name="arrow-right" size={ms(16)} color="#fff" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.payoutBtn}
              onPress={() => router.push('/request-payout' as any)}
              activeOpacity={0.9}
            >
              <Feather name="arrow-up-circle" size={ms(18)} color="#fff" />
              <Text style={styles.payoutBtnText}>Request payout</Text>
              <Feather name="arrow-right" size={ms(16)} color="#fff" />
            </TouchableOpacity>

            <Text style={styles.sectionTitle}>Payout History</Text>

            {payouts.length === 0 ? (
              <View style={styles.emptyCard}>
                <Feather name="inbox" size={ms(20)} color={foodColors.textMuted} />
                <Text style={styles.emptyText}>No payouts yet</Text>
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
                  <Text style={styles.payoutAmount}>{formatNaira(Math.round(p.amount_kobo / 100))}</Text>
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

function StatCard({ label, value, icon, color }: {
  label: string;
  value: string;
  icon: keyof typeof Feather.glyphMap;
  color: string;
}) {
  return (
    <View style={styles.statCard}>
      <View style={[styles.statIcon, { backgroundColor: `${color}1a` }]}>
        <Feather name={icon} size={ms(16)} color={color} />
      </View>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  content: { paddingHorizontal: ms(20), paddingBottom: ms(24) },
  title: { fontSize: ms(22), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  subtitle: { fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2), marginBottom: ms(20) },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: ms(10) },
  statCard: {
    width: '48.5%', backgroundColor: foodColors.surface, borderRadius: ms(16),
    padding: ms(14), borderWidth: 1, borderColor: foodColors.border,
  },
  statIcon: { width: ms(32), height: ms(32), borderRadius: ms(10), alignItems: 'center', justifyContent: 'center', marginBottom: ms(10) },
  statLabel: { fontSize: ms(9.5), fontFamily: fonts.poppins.bold, letterSpacing: 0.4, color: foodColors.textMuted, marginBottom: ms(4) },
  statValue: { fontSize: ms(18), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },

  note: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: ms(12) },

  sectionTitle: { fontSize: ms(18), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(24), marginBottom: ms(12) },

  emptyCard: { flexDirection: 'row', alignItems: 'center', gap: ms(10), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(18) },
  emptyText: { fontSize: ms(13), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },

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

  payoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: foodColors.primary, borderRadius: ms(16),
    paddingVertical: ms(15), paddingHorizontal: ms(18),
    marginTop: ms(16),
    shadowColor: foodColors.primary, shadowOpacity: 0.25,
    shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 4,
  },
  payoutBtnText: { flex: 1, textAlign: 'center', fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },

  payoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: foodColors.primary, borderRadius: ms(16),
    paddingVertical: ms(15), paddingHorizontal: ms(18),
    marginTop: ms(16),
    shadowColor: foodColors.primary, shadowOpacity: 0.25,
    shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 4,
  },
  payoutBtnText: { flex: 1, textAlign: 'center', fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },

  bottomSpacer: { height: ms(20) },
});
