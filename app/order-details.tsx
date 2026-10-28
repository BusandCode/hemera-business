import { useCallback, useMemo, useState } from 'react';
import { useLiveRefresh } from '../src/hooks/useLiveRefresh';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, Alert,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { supabase } from '../src/lib/supabase';
import { formatNaira } from '../src/lib/vendor';
import { useAuth } from '../src/context/AuthContext';
import { useVendorAccess } from '../src/hooks/useVendorAccess';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';
import { StatusTimeline } from '../src/components/orders/StatusTimeline';
import { OrderTimer } from '../src/components/orders/OrderTimer';
import {
  toStage, nextStageOf, advanceLabelFor, metaFor, isWithHemera, type VendorStage,
} from '../src/components/orders/statusFlow';

type OrderRow = {
  id: string;
  order_type: string;
  status: string;
  total_kobo: number;
  metadata: Record<string, any> | null;
  created_at: string;
  vendor_id: string | null;
  accepted_at: string | null;
  preparing_at?: string | null;
};

export default function OrderDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { vendor } = useAuth();
  const access = useVendorAccess();

  const [order, setOrder] = useState<OrderRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const load = useCallback(async () => {
    if (!id) { setLoading(false); return; }
    const { data, error } = await supabase
      .from('orders')
      .select('id, order_type, status, total_kobo, metadata, created_at, vendor_id, accepted_at, preparing_at')
      .eq('id', String(id))
      .maybeSingle();
    if (error) console.warn('[order-details] load failed', error);
    setOrder(data as OrderRow | null);
    setLoading(false);
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useLiveRefresh(load, ['orders']);   // updates by itself

  const stage: VendorStage = useMemo(() => toStage(order?.status), [order?.status]);
  // E-Chop: New → Accepted → Preparing → Ready, then Hemera takes over. E-Wash: full flow.
  const next = nextStageOf(stage, order?.order_type);

  const ref = order?.metadata?.ref
    ? String(order.metadata.ref).toUpperCase()
    : order?.id.replace(/-/g, '').slice(0, 8).toUpperCase();

  const title = String(order?.metadata?.title ?? 'Order');
  const lines: any[] = Array.isArray(order?.metadata?.lines) ? order!.metadata!.lines : [];
  const itemsCount = Number(order?.metadata?.items ?? order?.metadata?.itemCount ?? lines.reduce((s, l) => s + (Number(l.qty) || 0), 0));
  const amount = formatNaira(Math.round(Number(order?.total_kobo ?? 0) / 100));
  // Customer address is private: Hemera's riders handle pickup and delivery.
  const address = '';
  const slot = String(order?.metadata?.slot ?? order?.metadata?.pickupTime ?? '');
  const isEwash = order?.order_type === 'ewash';
  const isMine = order?.vendor_id && vendor?.id && order.vendor_id === vendor.id;

  const showAccept  = stage === 'new' && isEwash && !order?.vendor_id;
  // E-Wash: hide a request from you. E-Chop: reject your order (the customer is refunded).
  const showReject  = stage === 'new' && (isEwash ? !order?.vendor_id : !!isMine);
  const showRelease = stage === 'accepted' && isEwash && isMine;
  const showAdvance = !!next && isMine;

  const accept = async () => {
    if (!access.approved) return;
    if (!order || busy) return;
    setBusy(true);
    console.log('[order-details] accept →', order.id);
    try {
      const { error } = await supabase.rpc('accept_ewash_order', { p_order_id: order.id });
      console.log('[order-details] accept ←', { error: error?.message ?? null });
      if (error) {
        setDialog({ tone: 'error', title: "Couldn't accept", message: error.message });
        return;
      }
      await load();
      setDialog({ tone: 'success', title: 'Order accepted', message: 'You can now progress the order through the timeline.' });
    } finally {
      setBusy(false);
    }
  };

  const advance = async () => {
    if (!access.approved) return;
    if (!order || !next || busy) return;
    setBusy(true);
    console.log('[order-details] advance →', { from: order.status, to: next });
    try {
      const { error } = await supabase
        .from('orders')
        .update({ status: next, status_updated_at: new Date().toISOString() })
        .eq('id', order.id)
        .eq('vendor_id', vendor?.id);
      console.log('[order-details] advance ←', { error: error?.message ?? null });
      if (error) { setDialog({ tone: 'error', title: "Couldn't update", message: error.message.replace(/^[a-z_]+: /, '') }); return; }
      await load();
    } finally {
      setBusy(false);
    }
  };

  const release = () => {
    if (!access.approved) return;
    if (!order) return;
    setDialog({
      tone: 'confirm',
      title: 'Release order?',
      message: 'This returns the order to the broadcast pool so another partner can pick it up.',
      primaryLabel: 'Release',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setBusy(true);
        try {
          const { error } = await supabase.rpc('release_ewash_order', {
            p_order_id: order.id, p_reason: 'Vendor released',
          });
          if (error) { setDialog({ tone: 'error', title: "Couldn't release", message: error.message }); return; }
          await load();
        } finally { setBusy(false); }
      },
    });
  };

  const dismiss = () => {
    if (!access.approved) return;
    if (!order || !vendor) return;
    if (!isEwash) {
      setDialog({
        tone: 'confirm',
        title: 'Reject this order?',
        message: "The customer will be refunded to their Hemera wallet and told the item isn't available.",
        primaryLabel: 'Reject',
        secondaryLabel: 'Cancel',
        onPrimary: async () => {
          setBusy(true);
          try {
            const { error } = await supabase
              .from('orders')
              .update({ status: 'rejected', status_updated_at: new Date().toISOString() })
              .eq('id', order.id)
              .eq('vendor_id', vendor.id);
            if (error) {
              setDialog({ tone: 'error', title: "Couldn't reject", message: error.message.replace(/^[a-z_]+: /, '') });
              return;
            }
            await load();
          } finally { setBusy(false); }
        },
      });
      return;
    }
    setDialog({
      tone: 'confirm',
      title: 'Reject this order?',
      message: 'It will be hidden for you. Other partners in your area will still see it.',
      primaryLabel: 'Reject',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setBusy(true);
        try {
          const { error } = await supabase
            .from('vendor_order_dismissals')
            .insert({ vendor_id: vendor.id, order_id: order.id });
          if (error && !error.message.includes('duplicate')) {
            setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
            return;
          }
          router.back();
        } finally { setBusy(false); }
      },
    });
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={foodColors.primary} />
      </View>
    );
  }

  if (!order) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <Text style={styles.errorText}>Order not found.</Text>
        <TouchableOpacity style={styles.backLink} onPress={() => router.back()}>
          <Text style={styles.backLinkText}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const tone = metaFor(stage, order?.order_type);

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Order details</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(110) }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero summary */}
        <View style={styles.hero}>
          <View style={styles.heroGlow} />
          <View style={styles.heroTop}>
            <View style={[styles.heroIcon, { backgroundColor: foodColors.primary }]}>
              <Feather name={isEwash ? 'droplet' : 'coffee'} size={ms(18)} color="#fff" />
            </View>
            <View style={styles.heroPill}>
              <View style={styles.heroDot} />
              <Text style={styles.heroPillText}>{tone.label}</Text>
            </View>
          </View>
          <Text style={styles.heroRef}>Order #{ref}</Text>
          <Text style={styles.heroTitle}>{title}</Text>
          <View style={styles.heroMetaRow}>
            <Text style={styles.heroMeta}>
              {new Date(order.created_at).toLocaleString('en-GB', {
                day: 'numeric', month: 'short', year: 'numeric',
                hour: '2-digit', minute: '2-digit',
              })}
            </Text>
            <View style={styles.heroAmountPill}>
              <Text style={styles.heroAmountText}>{amount}</Text>
            </View>
          </View>
        </View>

        {!access.approved && (
          <View style={styles.pendingBanner}>
            <Feather name="clock" size={ms(16)} color="#B45309" />
            <Text style={styles.pendingBannerText}>
              Pending approval — you can view this order but can't act on it yet.
            </Text>
          </View>
        )}

        <OrderTimer
          orderType={order?.order_type}
          status={order?.status}
          createdAt={order?.created_at}
          acceptedAt={order?.accepted_at}
          preparingAt={order?.preparing_at}
        />
        <Text style={styles.sectionTitle}>Status</Text>
        <View style={styles.card}>
          <StatusTimeline currentStage={stage} orderType={order?.order_type} />
          {isWithHemera(stage, order?.order_type) && stage !== 'delivered' && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: ms(8),
                marginTop: ms(12),
                padding: ms(12),
                borderRadius: ms(12),
                backgroundColor: 'rgba(52,199,89,0.10)',
              }}
            >
              <Feather name="info" size={ms(14)} color={foodColors.success} />
              <Text style={{ flex: 1, fontSize: ms(12), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary }}>
                {isEwash
                  ? 'Hemera delivers it back to the customer and updates the order until it is delivered.'
                  : "Hemera's rider takes it from here. Hemera updates the order until it is delivered."}
              </Text>
            </View>
          )}
        </View>

        {(address || slot) && (
          <>
            <Text style={styles.sectionTitle}>Pickup time</Text>
            <View style={styles.card}>
              {address ? (
                <View style={styles.infoRow}>
                  <View style={styles.infoIcon}>
                    <Feather name="map-pin" size={ms(16)} color={foodColors.primary} />
                  </View>
                  <View style={styles.infoBody}>
                    <Text style={styles.infoLabel}>Address</Text>
                    <Text style={styles.infoValue}>{address}</Text>
                  </View>
                </View>
              ) : null}
              {address && slot ? <View style={styles.divider} /> : null}
              {slot ? (
                <View style={styles.infoRow}>
                  <View style={styles.infoIcon}>
                    <Feather name="clock" size={ms(16)} color={foodColors.primary} />
                  </View>
                  <View style={styles.infoBody}>
                    <Text style={styles.infoLabel}>Time slot</Text>
                    <Text style={styles.infoValue}>{slot}</Text>
                  </View>
                </View>
              ) : null}
            </View>
          </>
        )}

        <Text style={styles.sectionTitle}>Items ({itemsCount})</Text>
        <View style={styles.card}>
          {lines.length === 0 ? (
            <View style={styles.infoRow}>
              <View style={styles.infoIcon}>
                <MaterialCommunityIcons name={isEwash ? 'hanger' : 'food'} size={ms(16)} color={foodColors.primary} />
              </View>
              <View style={styles.infoBody}>
                <Text style={styles.infoValue}>{title}</Text>
                <Text style={styles.infoLabel}>{itemsCount} item{itemsCount === 1 ? '' : 's'}</Text>
              </View>
            </View>
          ) : (
            lines.map((l: any, i: number) => (
              <View key={`${l.id ?? l.name}-${i}`}>
                {i > 0 ? <View style={styles.divider} /> : null}
                <View style={styles.infoRow}>
                  <View style={styles.infoIcon}>
                    <MaterialCommunityIcons name={isEwash ? 'hanger' : 'food'} size={ms(16)} color={foodColors.primary} />
                  </View>
                  <View style={styles.infoBody}>
                    <Text style={styles.infoValue}>{String(l.name ?? 'Item')}</Text>
                    <Text style={styles.infoLabel}>
                      × {Number(l.qty ?? 1)}
                      {l.price != null ? ` · ${formatNaira(Number(l.price))}` : ''}
                    </Text>
                  </View>
                </View>
              </View>
            ))
          )}
        </View>

        <Text style={styles.sectionTitle}>Payment</Text>
        <View style={styles.card}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>{amount}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={styles.totalSub}>Payment method</Text>
            <Text style={styles.totalSubValue}>
              {String(order.metadata?.payment_method ?? 'transfer')}
            </Text>
          </View>
        </View>
      </ScrollView>

      {/* Sticky action bar */}
      {(showAccept || showRelease || showAdvance) && (
        <View style={[styles.actionBar, { paddingBottom: insets.bottom + ms(12) }]}>
          {showReject && (
            <TouchableOpacity
              style={[styles.actionBtn, styles.actionGhost, busy && styles.disabled]}
              onPress={dismiss}
              disabled={busy}
              activeOpacity={0.85}
            >
              <Feather name="x" size={ms(16)} color={foodColors.primary} />
            </TouchableOpacity>
          )}

          {showRelease && (
            <TouchableOpacity
              style={[styles.actionBtn, styles.actionSecondary, busy && styles.disabled]}
              onPress={release}
              disabled={busy}
              activeOpacity={0.85}
            >
              <Feather name="corner-up-left" size={ms(14)} color={foodColors.textSecondary} />
              <Text style={styles.actionSecondaryText}>Release</Text>
            </TouchableOpacity>
          )}

          {showAccept && (
            <TouchableOpacity
              style={[styles.actionBtn, styles.actionPrimary, busy && styles.disabled]}
              onPress={accept}
              disabled={busy}
              activeOpacity={0.85}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : (
                <>
                  <Feather name="check" size={ms(16)} color="#fff" />
                  <Text style={styles.actionPrimaryText}>Accept order</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {showAdvance && (
            <TouchableOpacity
              style={[styles.actionBtn, styles.actionPrimary, busy && styles.disabled]}
              onPress={advance}
              disabled={busy}
              activeOpacity={0.85}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : (
                <>
                  <Text style={styles.actionPrimaryText}>{advanceLabelFor(stage, order?.order_type)}</Text>
                  <Feather name="arrow-right" size={ms(16)} color="#fff" />
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      )}

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  centered: { alignItems: 'center', justifyContent: 'center', gap: ms(12) },
  errorText: { fontSize: ms(14), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary },
  backLink: { paddingVertical: ms(8) },
  backLinkText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ms(20),
    paddingBottom: ms(12),
  },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },

  scroll: { flex: 1 },
  content: { paddingHorizontal: ms(20) },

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
    right: -ms(40),
    width: ms(180),
    height: ms(180),
    borderRadius: ms(90),
    backgroundColor: 'rgba(226,58,46,0.32)',
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(14) },
  heroIcon: { width: ms(38), height: ms(38), borderRadius: ms(12), alignItems: 'center', justifyContent: 'center' },
  heroPill: { flexDirection: 'row', alignItems: 'center', gap: ms(6), paddingHorizontal: ms(10), paddingVertical: ms(5), borderRadius: ms(999), backgroundColor: 'rgba(255,255,255,0.14)' },
  heroDot: { width: ms(6), height: ms(6), borderRadius: ms(3), backgroundColor: foodColors.success },
  heroPillText: { fontSize: ms(10.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  heroRef: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: 'rgba(255,255,255,0.65)', letterSpacing: 0.4 },
  heroTitle: { fontSize: ms(19), fontFamily: fonts.poppins.bold, color: '#fff', marginTop: ms(2) },
  heroMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ms(12), marginTop: ms(14) },
  heroMeta: { flexShrink: 1, fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)' },
  heroAmountPill: { paddingHorizontal: ms(12), paddingVertical: ms(6), borderRadius: ms(12), backgroundColor: 'rgba(255,255,255,0.14)' },
  heroAmountText: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: '#fff' },

  sectionTitle: { fontSize: ms(12), fontFamily: fonts.poppins.bold, letterSpacing: 0.6, color: foodColors.textMuted, marginBottom: ms(8), marginTop: ms(6) },
  card: { backgroundColor: foodColors.surface, borderRadius: ms(18), padding: ms(16), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(18) },

  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: ms(12), paddingVertical: ms(4) },
  infoIcon: { width: ms(32), height: ms(32), borderRadius: ms(10), backgroundColor: foodColors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  infoBody: { flex: 1, minWidth: 0 },
  infoLabel: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted },
  infoValue: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, marginTop: ms(2) },
  divider: { height: 1, backgroundColor: foodColors.border, marginVertical: ms(10) },

  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(8) },
  totalLabel: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  totalValue: { fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.primary },
  totalSub: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  totalSubValue: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, textTransform: 'capitalize' },

  actionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: ms(10),
    paddingHorizontal: ms(20),
    paddingTop: ms(14),
    backgroundColor: foodColors.surface,
    borderTopWidth: 1,
    borderTopColor: foodColors.border,
  },
  actionBtn: { height: ms(50), borderRadius: ms(25), alignItems: 'center', justifyContent: 'center' },
  actionPrimary: { flex: 1, flexDirection: 'row', gap: ms(8), backgroundColor: foodColors.primary },
  actionPrimaryText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  actionSecondary: { flexDirection: 'row', gap: ms(6), paddingHorizontal: ms(16), borderWidth: 1, borderColor: foodColors.border },
  actionSecondaryText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  actionGhost: { width: ms(50), borderWidth: 1, borderColor: foodColors.primary },
  disabled: { opacity: 0.6 },
});
