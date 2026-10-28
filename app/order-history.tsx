import { useCallback, useMemo, useState } from 'react';
import { useLiveRefresh } from '../src/hooks/useLiveRefresh';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, RefreshControl,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { supabase } from '../src/lib/supabase';
import { useAuth } from '../src/context/AuthContext';
import { formatNaira } from '../src/lib/vendor';
import { toStage, FLOW_META } from '../src/components/orders/statusFlow';

type Order = {
  id: string;
  order_type: string;
  status: string;
  total_kobo: number;
  metadata: Record<string, any> | null;
  created_at: string;
};

export default function OrderHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'all' | 'delivered' | 'cancelled'>('all');

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    const { data, error } = await supabase
      .from('orders')
      .select('id, order_type, status, total_kobo, metadata, created_at')
      .eq('vendor_id', vendor.id)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) console.warn('[order-history] load failed', error);
    setOrders((data ?? []) as Order[]);
    setLoading(false);
    setRefreshing(false);
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useLiveRefresh(load, ['orders']);   // updates by itself
  const onRefresh = () => { setRefreshing(true); load(); };

  const history = useMemo(() => {
    return orders.filter((o) => {
      const s = toStage(o.status);
      if (s !== 'delivered' && s !== 'cancelled') return false;
      if (filter === 'all') return true;
      return s === filter;
    });
  }, [orders, filter]);

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Order history</Text>
        <View style={styles.backBtn} />
      </View>

      <View style={styles.filters}>
        {(['all', 'delivered', 'cancelled'] as const).map((f) => {
          const active = f === filter;
          return (
            <TouchableOpacity
              key={f}
              onPress={() => setFilter(f)}
              style={[styles.pill, active && styles.pillActive]}
              activeOpacity={0.85}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(20) }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(30) }} />
        ) : history.length === 0 ? (
          <View style={styles.emptyCard}>
            <Feather name="archive" size={ms(20)} color={foodColors.textMuted} />
            <Text style={styles.emptyText}>No completed orders yet</Text>
          </View>
        ) : (
          history.map((o) => {
            const stage = toStage(o.status);
            const meta = FLOW_META[stage];
            const ref = o.metadata?.ref
              ? String(o.metadata.ref).toUpperCase()
              : o.id.replace(/-/g, '').slice(0, 8).toUpperCase();
            const tone = stage === 'cancelled'
              ? { bg: 'rgba(255,59,48,0.10)', color: '#FF3B30' }
              : { bg: 'rgba(52,199,89,0.14)', color: foodColors.success };
            return (
              <TouchableOpacity
                key={o.id}
                style={styles.row}
                activeOpacity={0.85}
                onPress={() => router.push({ pathname: '/order-details', params: { id: o.id } } as any)}
              >
                <View style={[styles.rowIcon, { backgroundColor: tone.bg }]}>
                  <Feather name="package" size={ms(16)} color={tone.color} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.rowRef} numberOfLines={1}>Order #{ref}</Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {meta.shortLabel} · {new Date(o.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </Text>
                </View>
                <Text style={styles.rowAmount}>{formatNaira(Math.round(Number(o.total_kobo ?? 0) / 100))}</Text>
              </TouchableOpacity>
            );
          })
        )}
        <View style={{ height: ms(20) }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: ms(20), paddingBottom: ms(12),
  },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },

  filters: { flexDirection: 'row', gap: ms(8), paddingHorizontal: ms(20), marginBottom: ms(14) },
  pill: { paddingHorizontal: ms(14), paddingVertical: ms(8), borderRadius: ms(20), backgroundColor: foodColors.surface, borderWidth: 1, borderColor: foodColors.border },
  pillActive: { backgroundColor: foodColors.primaryDark, borderColor: foodColors.primaryDark },
  pillText: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  pillTextActive: { color: '#fff' },

  content: { paddingHorizontal: ms(20) },
  emptyCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(10), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(24), borderWidth: 1, borderColor: foodColors.border },
  emptyText: { fontSize: ms(13), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },

  row: { flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(10) },
  rowIcon: { width: ms(40), height: ms(40), borderRadius: ms(12), alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, minWidth: 0 },
  rowRef: { fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  rowMeta: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  rowAmount: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
});
