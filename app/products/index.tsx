import { useCallback, useState } from 'react';
import { useLiveRefresh } from '../../src/hooks/useLiveRefresh';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator,
  RefreshControl, Image,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { useAuth } from '../../src/context/AuthContext';
import { supabase } from '../../src/lib/supabase';
import { formatNaira } from '../../src/lib/vendor';

type Product = {
  id: string;
  store_id: string;
  name: string;
  price_kobo: number;
  in_stock: boolean;
  category: string | null;
  image_url: string | null;
  eta_minutes: number | null;
  review_status?: 'pending' | 'approved' | 'rejected';
  review_note?: string | null;
};

export default function ProductsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const [storeId, setStoreId] = useState<string | null>(null);
  const [storeStatus, setStoreStatus] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    const { data: store } = await supabase
      .from('stores')
      .select('id, status')
      .eq('vendor_id', vendor.id)
      .is('deleted_at', null)
      .maybeSingle();
    if (!store) { setStoreId(null); setStoreStatus(null); setProducts([]); setLoading(false); setRefreshing(false); return; }
    setStoreId(store.id);
    setStoreStatus(store.status);
    const { data } = await supabase
      .from('products')
      .select('*')
      .eq('store_id', store.id)
      .order('created_at', { ascending: false });
    setProducts((data ?? []) as Product[]);
    setLoading(false);
    setRefreshing(false);
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useLiveRefresh(load, ['products', 'stores']);   // updates by itself
  const onRefresh = () => { setRefreshing(true); load(); };
  const canEdit = !!storeId && storeStatus === 'approved';

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Products</Text>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() => canEdit && router.push({ pathname: '/products/new', params: { storeId } } as any)}
          disabled={!canEdit}
        >
          <Feather name="plus" size={ms(18)} color={canEdit ? foodColors.primary : foodColors.textMuted} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(20) }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {!loading && storeId && !canEdit && (
          <View style={styles.lockCard}>
            <Feather name="lock" size={ms(15)} color="#B45309" />
            <Text style={styles.lockText}>
              {storeStatus === 'rejected'
                ? 'Your store was not approved. Fix it and resubmit before adding products.'
                : storeStatus === 'suspended'
                  ? 'Your store is suspended. Contact Hemera support.'
                  : 'Your store is awaiting approval. You can add products once Hemera approves it.'}
            </Text>
          </View>
        )}
        {!loading && canEdit && (
          <View style={styles.reviewInfo}>
            <Feather name="shield" size={ms(15)} color={foodColors.badgeBlue} />
            <Text style={styles.reviewInfoText}>
              Hemera reviews every new product, and changes to its name, photo, description or category,
              before customers can see it. You’ll get a notification once it’s approved.
            </Text>
          </View>
        )}
        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(30) }} />
        ) : !storeId ? (
          <View style={styles.emptyCard}>
            <Feather name="shopping-bag" size={ms(22)} color={foodColors.textMuted} />
            <Text style={styles.emptyTitle}>No store yet</Text>
            <Text style={styles.emptyText}>Create your store first, then add products.</Text>
            <TouchableOpacity style={styles.emptyBtn} onPress={() => router.push('/store' as any)} activeOpacity={0.85}>
              <Text style={styles.emptyBtnText}>Create store</Text>
            </TouchableOpacity>
          </View>
        ) : products.length === 0 ? (
          <View style={styles.emptyCard}>
            <Feather name="grid" size={ms(22)} color={foodColors.textMuted} />
            <Text style={styles.emptyTitle}>No products yet</Text>
            <Text style={styles.emptyText}>Add your first product so customers can order it.</Text>
            <TouchableOpacity
              style={[styles.emptyBtn, !canEdit && { opacity: 0.5 }]}
              onPress={() => canEdit && router.push({ pathname: '/products/new', params: { storeId } } as any)}
              disabled={!canEdit}
              activeOpacity={0.85}
            >
              <Text style={styles.emptyBtnText}>Add product</Text>
            </TouchableOpacity>
          </View>
        ) : (
          products.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={styles.row}
              activeOpacity={0.85}
              onPress={() => canEdit && router.push({ pathname: '/products/new', params: { storeId, productId: p.id } } as any)}
            >
              {p.image_url ? (
                <Image source={{ uri: p.image_url }} style={[styles.rowThumb, !p.in_stock && styles.rowThumbOut]} />
              ) : (
                <View style={[styles.rowIcon, p.in_stock ? styles.rowIconIn : styles.rowIconOut]}>
                  <Feather name={p.in_stock ? 'check' : 'x'} size={ms(14)} color={p.in_stock ? foodColors.success : foodColors.textMuted} />
                </View>
              )}
              <View style={styles.rowBody}>
                <Text style={styles.rowName} numberOfLines={1}>{p.name}</Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {p.category ?? 'Uncategorised'}{p.eta_minutes ? ` · ${p.eta_minutes} min` : ''} · {p.in_stock ? 'In stock' : 'Out of stock · hidden from customers'}
                </Text>
                {p.review_status === 'pending' ? (
                  <Text style={styles.reviewPending} numberOfLines={1}>In review · customers can’t see it yet</Text>
                ) : p.review_status === 'rejected' ? (
                  <Text style={styles.reviewRejected} numberOfLines={2}>
                    Not approved{p.review_note ? `: ${p.review_note}` : ''} · tap to fix
                  </Text>
                ) : null}
              </View>
              <Text style={styles.rowPrice}>{formatNaira(Math.round(p.price_kobo / 100))}</Text>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  reviewInfo: { flexDirection: 'row', gap: ms(8), alignItems: 'flex-start', backgroundColor: 'rgba(37,93,222,0.08)', borderRadius: ms(12), padding: ms(12), marginBottom: ms(12) },
  reviewInfoText: { flex: 1, fontSize: ms(11.5), lineHeight: ms(17), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  reviewPending: { fontSize: ms(11), fontFamily: fonts.poppins.semiBold, color: '#B45309', marginTop: ms(3) },
  reviewRejected: { fontSize: ms(11), fontFamily: fonts.poppins.semiBold, color: foodColors.primary, marginTop: ms(3) },
  lockCard: { flexDirection: 'row', gap: ms(8), alignItems: 'flex-start', backgroundColor: 'rgba(245,158,11,0.12)', borderRadius: ms(12), padding: ms(12), marginBottom: ms(12) },
  lockText: { flex: 1, fontSize: ms(11.5), lineHeight: ms(17), fontFamily: fonts.poppins.regular, color: '#B45309' },
  rowThumb: { width: ms(40), height: ms(40), borderRadius: ms(10), backgroundColor: foodColors.border },
  rowThumbOut: { opacity: 0.45 },
  container: { flex: 1, backgroundColor: foodColors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: ms(20), paddingBottom: ms(12),
  },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  addBtn: { width: ms(36), height: ms(36), alignItems: 'flex-end', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  emptyCard: { alignItems: 'center', backgroundColor: foodColors.surface, borderRadius: ms(18), padding: ms(28), borderWidth: 1, borderColor: foodColors.border },
  emptyTitle: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(12) },
  emptyText: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'center', marginTop: ms(6) },
  emptyBtn: { marginTop: ms(18), backgroundColor: foodColors.primary, paddingHorizontal: ms(20), paddingVertical: ms(11), borderRadius: ms(20) },
  emptyBtnText: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: '#fff' },

  row: { flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(10) },
  rowIcon: { width: ms(34), height: ms(34), borderRadius: ms(10), alignItems: 'center', justifyContent: 'center' },
  rowIconIn: { backgroundColor: 'rgba(52,199,89,0.12)' },
  rowIconOut: { backgroundColor: 'rgba(0,0,0,0.06)' },
  rowBody: { flex: 1, minWidth: 0 },
  rowName: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  rowMeta: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  rowPrice: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
});
