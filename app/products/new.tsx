import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput, TouchableOpacity,
  ActivityIndicator, Platform, Switch,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { supabase } from '../../src/lib/supabase';
import { VendorDialog, type VendorDialogConfig } from '../../src/components/VendorDialog';

export default function ProductFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { storeId, productId } = useLocalSearchParams<{ storeId: string; productId?: string }>();
  const editing = !!productId;

  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [priceNaira, setPriceNaira] = useState('');
  const [inStock, setInStock] = useState(true);

  const load = useCallback(async () => {
    if (!productId) return;
    const { data } = await supabase
      .from('products')
      .select('name, description, category, price_kobo, in_stock')
      .eq('id', productId)
      .maybeSingle();
    if (data) {
      setName(data.name ?? '');
      setDescription(data.description ?? '');
      setCategory(data.category ?? '');
      setPriceNaira(String(Math.round((data.price_kobo ?? 0) / 100)));
      setInStock(!!data.in_stock);
    }
    setLoading(false);
  }, [productId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const save = async () => {
    if (saving) return;
    if (!name.trim()) { setDialog({ tone: 'error', title: 'Name required', message: 'Enter a product name.' }); return; }
    const naira = Number(priceNaira);
    if (!Number.isFinite(naira) || naira <= 0) { setDialog({ tone: 'error', title: 'Invalid price', message: 'Enter a price greater than zero.' }); return; }
    if (!storeId) return;

    setSaving(true);
    console.log('[product] save →', { id: productId, name, price_kobo: Math.round(naira * 100) });
    try {
      const payload = {
        store_id: storeId,
        name: name.trim(),
        description: description.trim() || null,
        category: category.trim() || null,
        price_kobo: Math.round(naira * 100),
        in_stock: inStock,
      };
      const { error } = editing
        ? await supabase.from('products').update(payload).eq('id', productId)
        : await supabase.from('products').insert(payload);
      console.log('[product] save ←', { error: error?.message ?? null });
      if (error) {
        setDialog({ tone: 'error', title: "Couldn't save", message: error.message });
        return;
      }
      router.back();
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!productId) return;
    setDialog({
      tone: 'confirm',
      title: 'Delete this product?',
      message: 'This cannot be undone.',
      primaryLabel: 'Delete',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setSaving(true);
        try {
          const { error } = await supabase.from('products').delete().eq('id', productId);
          if (error) { setDialog({ tone: 'error', title: "Couldn't delete", message: error.message }); return; }
          router.back();
        } finally {
          setSaving(false);
        }
      },
    });
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <ActivityIndicator color={foodColors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{editing ? 'Edit product' : 'New product'}</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(28) }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.label}>Name</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="e.g. Jollof Rice & Chicken" placeholderTextColor={foodColors.textMuted} />

        <Text style={styles.label}>Description</Text>
        <TextInput style={[styles.input, styles.textarea]} value={description} onChangeText={setDescription} placeholder="Describe this product" placeholderTextColor={foodColors.textMuted} multiline />

        <Text style={styles.label}>Category</Text>
        <TextInput style={styles.input} value={category} onChangeText={setCategory} placeholder="e.g. Rice Dishes" placeholderTextColor={foodColors.textMuted} />

        <Text style={styles.label}>Price (₦)</Text>
        <TextInput
          style={styles.input}
          value={priceNaira}
          onChangeText={(t) => setPriceNaira(t.replace(/[^0-9.]/g, ''))}
          keyboardType="numeric"
          placeholder="e.g. 3500"
          placeholderTextColor={foodColors.textMuted}
        />

        <View style={styles.switchRow}>
          <View style={styles.switchBody}>
            <Text style={styles.switchTitle}>In stock</Text>
            <Text style={styles.switchSub}>Customers can order this product</Text>
          </View>
          <Switch
            value={inStock}
            onValueChange={setInStock}
            trackColor={{ false: foodColors.border, true: foodColors.primary }}
            thumbColor="#fff"
          />
        </View>

        <TouchableOpacity style={[styles.primaryBtn, saving && styles.btnDisabled]} onPress={save} disabled={saving} activeOpacity={0.85}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>{editing ? 'Save changes' : 'Add product'}</Text>}
        </TouchableOpacity>

        {editing && (
          <TouchableOpacity style={styles.dangerBtn} onPress={remove} disabled={saving} activeOpacity={0.85}>
            <Feather name="trash-2" size={ms(14)} color={foodColors.primary} />
            <Text style={styles.dangerBtnText}>Delete product</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  centered: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: ms(20), paddingBottom: ms(12),
  },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  label: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary, marginTop: ms(14), marginBottom: ms(6) },
  input: {
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(14),
    paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(10),
    fontSize: ms(13.5), fontFamily: fonts.poppins.regular,
    color: foodColors.textPrimary, borderWidth: 1, borderColor: foodColors.border,
  },
  textarea: { minHeight: ms(84), textAlignVertical: 'top' },

  switchRow: { flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginTop: ms(18) },
  switchBody: { flex: 1, minWidth: 0 },
  switchTitle: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  switchSub: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  primaryBtn: { backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center', marginTop: ms(24) },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  dangerBtn: { flexDirection: 'row', gap: ms(6), justifyContent: 'center', alignItems: 'center', paddingVertical: ms(14), marginTop: ms(10) },
  dangerBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  btnDisabled: { opacity: 0.6 },
});
