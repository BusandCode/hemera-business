import { useCallback, useMemo, useState } from 'react';
import { useLiveRefresh } from '../../src/hooks/useLiveRefresh';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { BusinessHeader } from '../../src/components/BusinessHeader';
import { useAuth } from '../../src/context/AuthContext';
import { useVendorAccess } from '../../src/hooks/useVendorAccess';
import { supabase } from '../../src/lib/supabase';
import { formatNaira } from '../../src/lib/vendor';
import { VendorDialog, type VendorDialogConfig } from '../../src/components/VendorDialog';
import { toStage, FLOW_META, type VendorStage } from '../../src/components/orders/statusFlow';

type Order = {
  id: string;
  order_type: string;
  status: string;
  total_kobo: number;
  metadata: Record<string, any> | null;
  created_at: string;
  vendor_id: string | null;
};

export default function OrdersScreen() {
  const router = useRouter();
  const { vendor } = useAuth();
  const access = useVendorAccess();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const isEwash = vendor?.category === 'ewash';
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    try {
      const [{ data, error }, { data: dismissedRows }] = await Promise.all([
        supabase
          .from('orders')
          .select('id, order_type, status, total_kobo, metadata, created_at, vendor_id')
          .eq('order_type', isEwash ? 'ewash' : 'echop')
          .order('created_at', { ascending: false })
          .limit(200),
        supabase.from('vendor_order_dismissals').select('order_id').eq('vendor_id', vendor.id),
      ]);
      if (error) { console.warn('[orders] load failed', error); return; }
      const dismissed = new Set((dismissedRows ?? []).map((r: any) => r.order_id));
      setOrders((data ?? []).filter((o: any) => !dismissed.has(o.id)) as Order[]);
      console.log('[orders] load ok', { count: data?.length ?? 0 });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [vendor?.id, isEwash]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useLiveRefresh(load, ['orders']);   // updates by itself
  const onRefresh = () => { setRefreshing(true); load(); };

  // E-Wash: requests nobody has accepted yet (first laundry to accept gets it).
  const requests = useMemo(
    () =>
      isEwash
        ? orders
            .filter((o) => !o.vendor_id && toStage(o.status) === 'new')
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        : [],
    [orders, isEwash]
  );
  // Orders that are yours (E-Wash: accepted by you; E-Chop: your store's orders).
  const mine = useMemo(
    () => (isEwash ? orders.filter((o) => o.vendor_id === vendor?.id) : orders),
    [orders, isEwash, vendor?.id]
  );
  const otherActive = useMemo(
    () =>
      mine
        .filter((o) => { const s = toStage(o.status); return s !== 'delivered' && s !== 'cancelled'; })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(1),
    [mine]
  );

  const acceptRequest = async (o: Order) => {
    if (!access.approved) {
      setDialog({ tone: 'error', title: 'Not approved yet', message: 'You can accept orders once Hemera approves your account.' });
      return;
    }
    if (acceptingId) return;
    setAcceptingId(o.id);
    try {
      const { error } = await supabase.rpc('accept_ewash_order', { p_order_id: o.id });
      if (error) {
        const m = error.message ?? '';
        setDialog({ tone: 'error', title: "Couldn't accept", message: m.includes(':') ? m.split(':').slice(1).join(':').trim() : m || 'Another laundry may have accepted it first.' });
        await load();
        return;
      }
      await load();
      setDialog({ tone: 'success', title: 'Order accepted', message: 'It is now yours. Hemera will pick up the laundry and bring it to you.' });
    } finally {
      setAcceptingId(null);
    }
  };

  const activeOrder = useMemo(() => {
    // Most recent order that isn't finished.
    const inflight = mine
      .filter((o) => {
        const s = toStage(o.status);
        return s !== 'delivered' && s !== 'cancelled';
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return inflight[0] ?? null;
  }, [mine]);

  const history = useMemo(
    () =>
      mine
        .filter((o) => {
          const s = toStage(o.status);
          return s === 'delivered' || s === 'cancelled';
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [mine]
  );

  const openOrder = (id: string) =>
    router.push({ pathname: '/order-details', params: { id } } as any);

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <BusinessHeader />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.title}>Orders</Text>
        <Text style={styles.subtitle}>Your active order and recent history.</Text>

        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(40) }} />
        ) : (
          <>
            {/* E-Wash: new requests, each with its own Accept button */}
            {isEwash && (
              <>
                <Text style={styles.sectionLabel}>NEW REQUESTS{requests.length ? ` (${requests.length})` : ''}</Text>
                {requests.length === 0 ? (
                  <View style={[styles.emptyCard, { marginBottom: ms(22) }]}>
                    <Feather name="inbox" size={ms(18)} color={foodColors.textMuted} />
                    <Text style={styles.emptyText}>No new requests right now</Text>
                  </View>
                ) : (
                  <View style={{ marginBottom: ms(22) }}>
                    {requests.map((o) => (
                      <RequestCard
                        key={o.id}
                        order={o}
                        busy={acceptingId === o.id}
                        disabled={!!acceptingId}
                        onAccept={() => acceptRequest(o)}
                        onOpen={() => openOrder(o.id)}
                      />
                    ))}
                  </View>
                )}
              </>
            )}

            {/* Active order hero */}
            <Text style={styles.sectionLabel}>{isEwash ? 'YOUR ACTIVE ORDER' : 'ACTIVE ORDER'}</Text>

            {activeOrder ? (
              <ActiveOrderHero
                order={activeOrder}
                onPress={() => openOrder(activeOrder.id)}
              />
            ) : (
              <View style={styles.noActive}>
                <View style={styles.noActiveIcon}>
                  <MaterialCommunityIcons
                    name={isEwash ? 'washing-machine' : 'silverware-fork-knife'}
                    size={ms(22)}
                    color={foodColors.textMuted}
                  />
                </View>
                <Text style={styles.noActiveTitle}>No active order</Text>
                <Text style={styles.noActiveText}>
                  {isEwash
                    ? 'New laundry offers and accepted pickups will appear here.'
                    : 'Orders assigned to your store will appear here.'}
                </Text>
              </View>
            )}

            {otherActive.length > 0 && (
              <View style={{ marginTop: -ms(10), marginBottom: ms(18) }}>
                <Text style={styles.sectionLabel}>MORE ACTIVE ORDERS ({otherActive.length})</Text>
                {otherActive.map((o) => (
                  <HistoryRow key={o.id} order={o} onPress={() => openOrder(o.id)} />
                ))}
              </View>
            )}

            {/* History */}
            <View style={styles.historyHeader}>
              <Text style={styles.sectionLabel}>RECENT HISTORY</Text>
              {history.length > 0 && (
                <TouchableOpacity
                  onPress={() => router.push('/order-history' as any)}
                  hitSlop={8}
                >
                  <Text style={styles.seeAll}>See all</Text>
                </TouchableOpacity>
              )}
            </View>

            {history.length === 0 ? (
              <View style={styles.emptyCard}>
                <Feather name="inbox" size={ms(18)} color={foodColors.textMuted} />
                <Text style={styles.emptyText}>No past orders yet</Text>
              </View>
            ) : (
              history.slice(0, 3).map((o) => (
                <HistoryRow key={o.id} order={o} onPress={() => openOrder(o.id)} />
              ))
            )}
          </>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>
      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

function RequestCard({
  order, busy, disabled, onAccept, onOpen,
}: { order: Order; busy: boolean; disabled: boolean; onAccept: () => void; onOpen: () => void }) {
  const ref = order.metadata?.ref
    ? String(order.metadata.ref).toUpperCase()
    : order.id.replace(/-/g, '').slice(0, 8).toUpperCase();
  const m = order.metadata ?? {};
  const lines: any[] = Array.isArray(m.lines) ? m.lines : [];
  const items = Number(m.items ?? lines.reduce((s, l) => s + (Number(l?.qty) || 0), 0)) || 0;
  const when = new Date(order.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
  const pickup = [m.pickup_date, m.slot].filter(Boolean).join(' · ');
  return (
    <View style={styles.reqCard}>
      <TouchableOpacity onPress={onOpen} activeOpacity={0.8}>
        <View style={styles.reqTop}>
          <Text style={styles.rowRef} numberOfLines={1}>Request #{ref}</Text>
          {m.express ? <View style={styles.reqExpress}><Text style={styles.reqExpressText}>EXPRESS</Text></View> : null}
        </View>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {items ? `${items} item${items === 1 ? '' : 's'}` : 'Laundry pickup'}{m.covered_by_plan ? ' · Plan pickup' : ''} · {when}
        </Text>
        {!!pickup && <Text style={styles.rowMeta} numberOfLines={1}>Pickup: {pickup}</Text>}
      </TouchableOpacity>
      <View style={styles.reqActions}>
        <TouchableOpacity style={styles.reqView} onPress={onOpen} activeOpacity={0.85}>
          <Text style={styles.reqViewText}>View</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.reqAccept, disabled && !busy && { opacity: 0.5 }]} onPress={onAccept} disabled={disabled} activeOpacity={0.85}>
          {busy ? <ActivityIndicator color="#fff" size="small" /> : (
            <>
              <Feather name="check" size={ms(14)} color="#fff" />
              <Text style={styles.reqAcceptText}>Accept</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function ActiveOrderHero({ order, onPress }: { order: Order; onPress: () => void }) {
  const stage = toStage(order.status);
  const meta = FLOW_META[stage];
  const ref = order.metadata?.ref
    ? String(order.metadata.ref).toUpperCase()
    : order.id.replace(/-/g, '').slice(0, 8).toUpperCase();
  const title = String(order.metadata?.title ?? 'Order');
  const amount = formatNaira(Math.round(Number(order.total_kobo ?? 0) / 100));
  const date = new Date(order.created_at).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short',
  });

  return (
    <TouchableOpacity style={styles.hero} onPress={onPress} activeOpacity={0.9}>
      <View style={styles.heroGlow} />

      <View style={styles.heroTop}>
        <View style={styles.heroIcon}>
          <Feather name="package" size={ms(18)} color="#fff" />
        </View>
        <View style={styles.heroPill}>
          <View style={styles.heroDot} />
          <Text style={styles.heroPillText}>{meta.label}</Text>
        </View>
      </View>

      <Text style={styles.heroRef}>Order #{ref}</Text>
      <Text style={styles.heroTitle} numberOfLines={1}>{title}</Text>

      <View style={styles.heroDivider} />

      <View style={styles.heroMetaRow}>
        <Text style={styles.heroMeta}>{date}</Text>
        <View style={styles.heroAmountPill}>
          <Text style={styles.heroAmountText}>{amount}</Text>
        </View>
      </View>

      <View style={styles.heroCta}>
        <Text style={styles.heroCtaText}>Manage order</Text>
        <Feather name="arrow-right" size={ms(14)} color="#fff" />
      </View>
    </TouchableOpacity>
  );
}

function HistoryRow({ order, onPress }: { order: Order; onPress: () => void }) {
  const stage = toStage(order.status);
  const meta = FLOW_META[stage];
  const ref = order.metadata?.ref
    ? String(order.metadata.ref).toUpperCase()
    : order.id.replace(/-/g, '').slice(0, 8).toUpperCase();
  const amount = formatNaira(Math.round(Number(order.total_kobo ?? 0) / 100));
  const date = new Date(order.created_at).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short',
  });
  const tone = stage === 'cancelled'
    ? { bg: 'rgba(255,59,48,0.10)', color: '#FF3B30' }
    : { bg: 'rgba(52,199,89,0.14)', color: foodColors.success };

  return (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.85}>
      <View style={[styles.rowIcon, { backgroundColor: tone.bg }]}>
        <Feather name="check" size={ms(15)} color={tone.color} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowRef} numberOfLines={1}>Order #{ref}</Text>
        <Text style={styles.rowMeta} numberOfLines={1}>{meta.shortLabel} · {date}</Text>
      </View>
      <Text style={styles.rowAmount}>{amount}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  content: { paddingHorizontal: ms(20), paddingBottom: ms(24) },
  title: { fontSize: ms(22), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  subtitle: { fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2), marginBottom: ms(18) },

  reqCard: { backgroundColor: foodColors.surface, borderRadius: ms(16), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(10) },
  reqTop: { flexDirection: 'row', alignItems: 'center', gap: ms(8) },
  reqExpress: { backgroundColor: 'rgba(226,58,46,0.10)', borderRadius: ms(6), paddingHorizontal: ms(6), paddingVertical: ms(2) },
  reqExpressText: { fontSize: ms(9.5), fontFamily: fonts.poppins.bold, color: foodColors.primary },
  reqActions: { flexDirection: 'row', gap: ms(10), marginTop: ms(12) },
  reqView: { flex: 1, borderRadius: ms(12), borderWidth: 1, borderColor: foodColors.border, paddingVertical: ms(11), alignItems: 'center' },
  reqViewText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  reqAccept: { flex: 2, flexDirection: 'row', gap: ms(6), borderRadius: ms(12), backgroundColor: foodColors.primary, paddingVertical: ms(11), alignItems: 'center', justifyContent: 'center' },
  reqAcceptText: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: '#fff' },
  sectionLabel: { fontSize: ms(10.5), fontFamily: fonts.poppins.bold, letterSpacing: 0.8, color: foodColors.textMuted, marginBottom: ms(10) },

  // Active order hero
  hero: {
    backgroundColor: foodColors.primaryDark,
    borderRadius: ms(22),
    padding: ms(18),
    overflow: 'hidden',
    marginBottom: ms(22),
  },
  heroGlow: {
    position: 'absolute',
    top: -ms(60),
    right: -ms(50),
    width: ms(200),
    height: ms(200),
    borderRadius: ms(100),
    backgroundColor: 'rgba(226,58,46,0.35)',
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(14) },
  heroIcon: { width: ms(38), height: ms(38), borderRadius: ms(12), backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center' },
  heroPill: { flexDirection: 'row', alignItems: 'center', gap: ms(6), paddingHorizontal: ms(10), paddingVertical: ms(5), borderRadius: ms(999), backgroundColor: 'rgba(255,255,255,0.14)' },
  heroDot: { width: ms(6), height: ms(6), borderRadius: ms(3), backgroundColor: foodColors.success },
  heroPillText: { fontSize: ms(10.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  heroRef: { fontSize: ms(12.5), fontFamily: fonts.poppins.bold, letterSpacing: 0.4, color: 'rgba(255,255,255,0.65)' },
  heroTitle: { fontSize: ms(18), fontFamily: fonts.poppins.bold, color: '#fff', marginTop: ms(2) },
  heroDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.14)', marginVertical: ms(14) },
  heroMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ms(10) },
  heroMeta: { flexShrink: 1, fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)' },
  heroAmountPill: { paddingHorizontal: ms(12), paddingVertical: ms(6), borderRadius: ms(12), backgroundColor: 'rgba(255,255,255,0.14)' },
  heroAmountText: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: '#fff' },
  heroCta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8), marginTop: ms(16), paddingVertical: ms(12), borderRadius: ms(14), backgroundColor: foodColors.primary },
  heroCtaText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: '#fff' },

  // No active order
  noActive: {
    alignItems: 'center',
    backgroundColor: foodColors.surface,
    borderRadius: ms(22),
    padding: ms(28),
    borderWidth: 1,
    borderColor: foodColors.border,
    marginBottom: ms(22),
  },
  noActiveIcon: {
    width: ms(56), height: ms(56), borderRadius: ms(18),
    backgroundColor: foodColors.background,
    alignItems: 'center', justifyContent: 'center', marginBottom: ms(14),
  },
  noActiveTitle: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  noActiveText: {
    fontSize: ms(12), lineHeight: ms(18),
    fontFamily: fonts.poppins.regular,
    color: foodColors.textSecondary,
    textAlign: 'center', marginTop: ms(6),
  },

  historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(10) },
  seeAll: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },

  emptyCard: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: ms(10), backgroundColor: foodColors.surface, borderRadius: ms(16),
    padding: ms(20), borderWidth: 1, borderColor: foodColors.border,
  },
  emptyText: { fontSize: ms(13), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    padding: ms(14), borderWidth: 1, borderColor: foodColors.border,
    marginBottom: ms(8),
  },
  rowIcon: { width: ms(38), height: ms(38), borderRadius: ms(12), alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, minWidth: 0 },
  rowRef: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  rowMeta: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  rowAmount: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },

  pendingBanner: {
    flexDirection: 'row', alignItems: 'center', gap: ms(10),
    backgroundColor: 'rgba(245,158,11,0.12)',
    borderWidth: 1, borderColor: 'rgba(245,158,11,0.25)',
    borderRadius: ms(12), padding: ms(12), marginBottom: ms(14),
  },
  pendingBannerText: {
    flex: 1, fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: '#B45309', lineHeight: ms(16),
  },

  bottomSpacer: { height: ms(20) },
});
