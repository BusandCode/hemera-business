import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput, TouchableOpacity,
  ActivityIndicator, Platform, Switch, KeyboardAvoidingView, Modal, Pressable, FlatList, Image,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { supabase } from '../../src/lib/supabase';
import { useAuth } from '../../src/context/AuthContext';
import { FOOD_CATEGORIES } from '../../src/constants/productCategories';
import { friendlyError } from '../../src/lib/store';
import { VendorDialog, type VendorDialogConfig } from '../../src/components/VendorDialog';

const IMAGE_BUCKET = 'product-images';
// Preparation time choices (minutes). Shown to customers as the delivery estimate for this dish.
const PREP_TIMES = [10, 15, 20, 30, 45, 60, 90];
const formatMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
const isLocalUri = (uri: string) => /^(file|content|ph|assets-library|data):/i.test(uri);

// Uploads a picked photo to Storage under the partner's folder and returns its public URL.
async function uploadProductImage(vendorId: string, localUri: string): Promise<string> {
  const res = await fetch(localUri);
  const body = await res.arrayBuffer();
  if (!body.byteLength) throw new Error('Could not read the selected image.');

  const rawExt = localUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'jpg';
  const ext = ['png', 'webp', 'heic'].includes(rawExt) ? rawExt : 'jpg';
  const contentType =
    ext === 'png' ? 'image/png' :
    ext === 'webp' ? 'image/webp' :
    ext === 'heic' ? 'image/heic' : 'image/jpeg';

  const path = `${vendorId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage
    .from(IMAGE_BUCKET)
    .upload(path, body, { contentType, upsert: false, cacheControl: '3600' });
  if (error) throw error;

  return supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

export default function ProductFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const { storeId, productId } = useLocalSearchParams<{ storeId: string; productId?: string }>();
  const editing = !!productId;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [priceNaira, setPriceNaira] = useState('');
  const [inStock, setInStock] = useState(true);
  const [prepMinutes, setPrepMinutes] = useState<number | null>(20);
  const [imageUri, setImageUri] = useState<string | null>(null); // local file or saved URL

  const [storeCategories, setStoreCategories] = useState<string[]>([]);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [newCategory, setNewCategory] = useState('');

  const load = useCallback(async () => {
    // Categories this store already uses, so the dropdown matches the menu.
    if (storeId) {
      const { data: rows } = await supabase
        .from('products')
        .select('category')
        .eq('store_id', storeId);
      const used = Array.from(
        new Set((rows ?? []).map((r: any) => (r.category ?? '').trim()).filter(Boolean)),
      ) as string[];
      setStoreCategories(used);
    }

    if (productId) {
      const { data } = await supabase
        .from('products')
        .select('name, description, category, price_kobo, in_stock, image_url, eta_minutes')
        .eq('id', productId)
        .maybeSingle();
      if (data) {
        setName(data.name ?? '');
        setDescription(data.description ?? '');
        setCategory(data.category ?? '');
        setPriceNaira(String(Math.round((data.price_kobo ?? 0) / 100)));
        setInStock(!!data.in_stock);
        setImageUri(data.image_url ?? null);
        setPrepMinutes(data.eta_minutes ?? null);
      }
    }
    setLoading(false);
  }, [productId, storeId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Store's own categories first, then the standard list, no duplicates.
  const categoryOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of [...storeCategories, ...FOOD_CATEGORIES, ...(category ? [category] : [])]) {
      const key = c.toLowerCase();
      if (!seen.has(key)) { seen.add(key); out.push(c); }
    }
    return out;
  }, [storeCategories, category]);

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setDialog({
        tone: 'error',
        title: 'Photos permission needed',
        message: 'Allow access to your photos to add a product image.',
      });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!result.canceled && result.assets?.[0]?.uri) setImageUri(result.assets[0].uri);
  };

  const addNewCategory = () => {
    const c = newCategory.trim();
    if (!c) return;
    setCategory(c);
    setNewCategory('');
    setCategoryOpen(false);
  };

  const save = async () => {
    if (saving) return;
    if (!name.trim()) { setDialog({ tone: 'error', title: 'Name required', message: 'Enter a product name.' }); return; }
    if (!category.trim()) { setDialog({ tone: 'error', title: 'Category required', message: 'Choose a category.' }); return; }
    const naira = Number(priceNaira);
    if (!Number.isFinite(naira) || naira <= 0) { setDialog({ tone: 'error', title: 'Invalid price', message: 'Enter a price greater than zero.' }); return; }
    if (!prepMinutes) { setDialog({ tone: 'error', title: 'Preparation time required', message: 'Choose how long this dish takes to prepare.' }); return; }
    if (!storeId || !vendor) return;

    setSaving(true);
    try {
      let image_url: string | null = imageUri;
      if (imageUri && isLocalUri(imageUri)) {
        try {
          image_url = await uploadProductImage(vendor.id, imageUri);
        } catch (e: any) {
          setDialog({ tone: 'error', title: "Couldn't upload image", message: e?.message ?? 'Please try again.' });
          return;
        }
      }

      const payload = {
        store_id: storeId,
        name: name.trim(),
        description: description.trim() || null,
        category: category.trim(),
        price_kobo: Math.round(naira * 100),
        in_stock: inStock,
        image_url,
        eta_minutes: prepMinutes,
      };
      const { error } = editing
        ? await supabase.from('products').update(payload).eq('id', productId)
        : await supabase.from('products').insert(payload);
      if (error) {
        setDialog({ tone: 'error', title: "Couldn't save", message: friendlyError(error.message) });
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
          if (error) { setDialog({ tone: 'error', title: "Couldn't delete", message: friendlyError(error.message) }); return; }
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
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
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
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.label}>Photo</Text>
        <TouchableOpacity style={styles.imageBox} onPress={pickImage} activeOpacity={0.85}>
          {imageUri ? (
            <>
              <Image source={{ uri: imageUri }} style={styles.image} />
              <View style={styles.imageEdit}>
                <Feather name="camera" size={ms(13)} color="#fff" />
                <Text style={styles.imageEditText}>Change</Text>
              </View>
            </>
          ) : (
            <View style={styles.imageEmpty}>
              <Feather name="image" size={ms(26)} color={foodColors.textMuted} />
              <Text style={styles.imageEmptyTitle}>Add a photo</Text>
              <Text style={styles.imageEmptySub}>Square photos look best</Text>
            </View>
          )}
        </TouchableOpacity>
        {imageUri && (
          <TouchableOpacity onPress={() => setImageUri(null)} style={styles.removeImage}>
            <Text style={styles.removeImageText}>Remove photo</Text>
          </TouchableOpacity>
        )}

        <Text style={styles.label}>Name</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="e.g. Jollof Rice & Chicken" placeholderTextColor={foodColors.textMuted} />

        <Text style={styles.label}>Category</Text>
        <TouchableOpacity style={styles.select} onPress={() => setCategoryOpen(true)} activeOpacity={0.85}>
          <Text style={[styles.selectText, !category && styles.placeholderText]} numberOfLines={1}>
            {category || 'Choose a category'}
          </Text>
          <Feather name="chevron-down" size={ms(16)} color={foodColors.textMuted} />
        </TouchableOpacity>

        <Text style={styles.label}>Price (₦)</Text>
        <TextInput
          style={styles.input}
          value={priceNaira}
          onChangeText={(t) => setPriceNaira(t.replace(/[^0-9.]/g, ''))}
          keyboardType="numeric"
          placeholder="e.g. 3500"
          placeholderTextColor={foodColors.textMuted}
        />

        <Text style={styles.label}>Preparation time</Text>
        <View style={styles.chips}>
          {PREP_TIMES.map((m) => {
            const on = prepMinutes === m;
            return (
              <TouchableOpacity key={m} style={[styles.chip, on && styles.chipOn]} onPress={() => setPrepMinutes(m)} activeOpacity={0.8}>
                <Feather name="clock" size={ms(12)} color={on ? '#fff' : foodColors.textMuted} />
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{formatMinutes(m)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={styles.hint}>How long it takes to have this dish ready. Customers see it as the estimated time.</Text>

        <Text style={styles.label}>Description</Text>
        <TextInput style={[styles.input, styles.textarea]} value={description} onChangeText={setDescription} placeholder="Describe this product" placeholderTextColor={foodColors.textMuted} multiline />

        <View style={styles.switchRow}>
          <View style={styles.switchBody}>
            <Text style={styles.switchTitle}>In stock</Text>
            <Text style={styles.switchSub}>
              {inStock ? 'Customers can see and order this product' : 'Hidden from customers until you turn it back on'}
            </Text>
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

      <Modal visible={categoryOpen} transparent animationType="fade" onRequestClose={() => setCategoryOpen(false)}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.sheetRoot} onPress={() => setCategoryOpen(false)}>
            <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + ms(16) }]} onPress={() => {}}>
              <View style={styles.sheetHandle} />
              <Text style={styles.sheetTitle}>Choose a category</Text>
              <FlatList
                data={categoryOptions}
                keyExtractor={(o) => o}
                keyboardShouldPersistTaps="handled"
                style={styles.sheetList}
                renderItem={({ item }) => {
                  const active = item === category;
                  return (
                    <TouchableOpacity
                      style={styles.sheetRow}
                      onPress={() => { setCategory(item); setCategoryOpen(false); }}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.sheetRowText, active && styles.sheetRowTextActive]}>{item}</Text>
                      {active && <Feather name="check" size={ms(16)} color={foodColors.primary} />}
                    </TouchableOpacity>
                  );
                }}
              />
              <View style={styles.newCatRow}>
                <TextInput
                  style={[styles.input, styles.newCatInput]}
                  value={newCategory}
                  onChangeText={setNewCategory}
                  placeholder="Or type a new category"
                  placeholderTextColor={foodColors.textMuted}
                  returnKeyType="done"
                  onSubmitEditing={addNewCategory}
                />
                <TouchableOpacity
                  style={[styles.newCatBtn, !newCategory.trim() && styles.btnDisabled]}
                  onPress={addNewCategory}
                  disabled={!newCategory.trim()}
                >
                  <Text style={styles.newCatBtnText}>Add</Text>
                </TouchableOpacity>
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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

  select: {
    flexDirection: 'row', alignItems: 'center', gap: ms(8),
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(14), paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(12),
    borderWidth: 1, borderColor: foodColors.border,
  },
  selectText: { flex: 1, fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary },
  placeholderText: { color: foodColors.textMuted },

  imageBox: {
    height: ms(170), borderRadius: ms(16), overflow: 'hidden',
    backgroundColor: foodColors.surface, borderWidth: 1, borderColor: foodColors.border,
  },
  image: { width: '100%', height: '100%' },
  imageEdit: {
    position: 'absolute', right: ms(10), bottom: ms(10),
    flexDirection: 'row', alignItems: 'center', gap: ms(5),
    backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: ms(10), paddingVertical: ms(6), borderRadius: ms(14),
  },
  imageEditText: { fontSize: ms(11.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  imageEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: ms(4) },
  imageEmptyTitle: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, marginTop: ms(4) },
  imageEmptySub: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  removeImage: { alignSelf: 'flex-end', paddingVertical: ms(6) },
  removeImageText: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: ms(8) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: ms(5), paddingHorizontal: ms(12), paddingVertical: ms(8), borderRadius: ms(20), backgroundColor: foodColors.surface, borderWidth: 1, borderColor: foodColors.border },
  chipOn: { backgroundColor: foodColors.primary, borderColor: foodColors.primary },
  chipText: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  chipTextOn: { color: '#fff' },
  hint: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: ms(6) },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginTop: ms(18) },
  switchBody: { flex: 1, minWidth: 0 },
  switchTitle: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  switchSub: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  primaryBtn: { backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center', marginTop: ms(24) },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  dangerBtn: { flexDirection: 'row', gap: ms(6), justifyContent: 'center', alignItems: 'center', paddingVertical: ms(14), marginTop: ms(10) },
  dangerBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  btnDisabled: { opacity: 0.6 },

  sheetRoot: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: foodColors.surface,
    borderTopLeftRadius: ms(22), borderTopRightRadius: ms(22),
    paddingTop: ms(10), maxHeight: '75%',
  },
  sheetHandle: { alignSelf: 'center', width: ms(40), height: 4, borderRadius: ms(2), backgroundColor: foodColors.border, marginBottom: ms(10) },
  sheetTitle: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, paddingHorizontal: ms(20), marginBottom: ms(6) },
  sheetList: { flexGrow: 0 },
  sheetRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: ms(20), paddingVertical: ms(14),
    borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)',
  },
  sheetRowText: { fontSize: ms(14), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary },
  sheetRowTextActive: { fontFamily: fonts.poppins.bold, color: foodColors.primary },
  newCatRow: { flexDirection: 'row', alignItems: 'center', gap: ms(8), paddingHorizontal: ms(20), paddingTop: ms(12) },
  newCatInput: { flex: 1 },
  newCatBtn: { backgroundColor: foodColors.primary, paddingHorizontal: ms(18), paddingVertical: ms(12), borderRadius: ms(12) },
  newCatBtnText: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: '#fff' },
});
