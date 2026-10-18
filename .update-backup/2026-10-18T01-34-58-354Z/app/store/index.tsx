import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput, TouchableOpacity,
  ActivityIndicator, Platform, RefreshControl,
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
import { VendorDialog, type VendorDialogConfig } from '../../src/components/VendorDialog';

type Store = {
  id: string;
  vendor_id: string;
  name: string;
  description: string | null;
  address: string | null;
  hours: string | null;
  status: 'draft' | 'pending' | 'published' | 'suspended';
  logo_url: string | null;
};

export default function StoreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();

  const [store, setStore] = useState<Store | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [hours, setHours] = useState('');

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    const { data } = await supabase
      .from('stores')
      .select('id, vendor_id, name, description, address, hours, status, logo_url')
      .eq('vendor_id', vendor.id)
      .maybeSingle();
    if (data) {
      setStore(data as Store);
      setName(data.name ?? '');
      setDescription(data.description ?? '');
      setAddress(data.address ?? '');
      setHours(data.hours ?? '');
    } else {
      setStore(null);
      setName(vendor.business_name ?? '');
      setAddress(vendor.address ?? '');
    }
    setLoading(false);
    setRefreshing(false);
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = () => { setRefreshing(true); load(); };

  const save = async () => {
    if (!vendor || saving) return;
    if (!name.trim()) {
      setDialog({ tone: 'error', title: 'Store name required', message: 'Enter a name for your store.' });
      return;
    }
    setSaving(true);
    console.log('[store] save →', { id: store?.id, name });
    try {
      const payload = {
        vendor_id: vendor.id,
        name: name.trim(),
        description: description.trim() || null,
        address: address.trim() || null,
        hours: hours.trim() || null,
      };
      const { error } = store
        ? await supabase.from('stores').update(payload).eq('id', store.id)
        : await supabase.from('stores').insert({ ...payload, status: 'draft' });
      console.log('[store] save ←', { error: error?.message ?? null });
      if (error) {
        setDialog({ tone: 'error', title: "Couldn't save store", message: error.message });
        return;
      }
      await load();
      setDialog({ tone: 'success', title: store ? 'Store updated' : 'Store created', message: 'Publish it from the store list when you are ready.' });
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async () => {
    if (!vendor || !store || saving) return;
    setSaving(true);
    try {
      const next = store.status === 'published' ? 'draft' : 'pending';
      const { error } = await supabase.from('stores').update({ status: next }).eq('id', store.id);
      if (error) {
        setDialog({ tone: 'error', title: "Couldn't update status", message: error.message });
        return;
      }
      await load();
      setDialog({
        tone: 'info',
        title: store.status === 'published' ? 'Store unpublished' : 'Store submitted',
        message: store.status === 'published'
          ? 'Your store is now hidden from customers.'
          : 'Hemera will review your store before it goes live.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={foodColors.primary} />
      </View>
    );
  }

  const statusTone = (() => {
    if (!store) return { bg: 'rgba(245,158,11,0.14)', color: '#B45309', label: 'Not created' };
    if (store.status === 'published') return { bg: 'rgba(52,199,89,0.14)', color: foodColors.success, label: 'Published' };
    if (store.status === 'pending')   return { bg: 'rgba(245,158,11,0.14)', color: '#B45309', label: 'Pending approval' };
    return { bg: 'rgba(0,0,0,0.06)', color: foodColors.textSecondary, label: 'Draft' };
  })();

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Store management</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(28) }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.statusCard}>
          <View style={[styles.statusPill, { backgroundColor: statusTone.bg }]}>
            <View style={[styles.statusDot, { backgroundColor: statusTone.color }]} />
            <Text style={[styles.statusText, { color: statusTone.color }]}>{statusTone.label}</Text>
          </View>
          <Text style={styles.statusHint}>
            {store
              ? 'Edit your store details below and publish when ready.'
              : 'Create your store to list products and receive customer orders.'}
          </Text>
        </View>

        <Text style={styles.label}>Store name</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="e.g. Mama's Kitchen"
          placeholderTextColor={foodColors.textMuted}
        />

        <Text style={styles.label}>Description</Text>
        <TextInput
          style={[styles.input, styles.textarea]}
          value={description}
          onChangeText={setDescription}
          placeholder="Short description for customers"
          placeholderTextColor={foodColors.textMuted}
          multiline
        />

        <Text style={styles.label}>Address</Text>
        <TextInput
          style={styles.input}
          value={address}
          onChangeText={setAddress}
          placeholder="Street address"
          placeholderTextColor={foodColors.textMuted}
        />

        <Text style={styles.label}>Opening hours</Text>
        <TextInput
          style={styles.input}
          value={hours}
          onChangeText={setHours}
          placeholder="e.g. Mon–Sat, 8am – 9pm"
          placeholderTextColor={foodColors.textMuted}
        />

        <TouchableOpacity
          style={[styles.primaryBtn, saving && styles.btnDisabled]}
          onPress={save}
          disabled={saving}
          activeOpacity={0.85}
        >
          {saving ? <ActivityIndicator color="#fff" /> : (
            <Text style={styles.primaryBtnText}>{store ? 'Save changes' : 'Create store'}</Text>
          )}
        </TouchableOpacity>

        {store && (
          <TouchableOpacity
            style={[styles.secondaryBtn, saving && styles.btnDisabled]}
            onPress={togglePublish}
            disabled={saving}
            activeOpacity={0.85}
          >
            <Text style={styles.secondaryBtnText}>
              {store.status === 'published' ? 'Unpublish store' : 'Submit for publishing'}
            </Text>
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

  statusCard: {
    backgroundColor: foodColors.surface, borderRadius: ms(16), padding: ms(14),
    borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(20),
  },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: ms(6), alignSelf: 'flex-start', paddingHorizontal: ms(10), paddingVertical: ms(5), borderRadius: ms(12) },
  statusDot: { width: ms(6), height: ms(6), borderRadius: ms(3) },
  statusText: { fontSize: ms(11), fontFamily: fonts.poppins.bold, letterSpacing: 0.4 },
  statusHint: { fontSize: ms(11.5), lineHeight: ms(16), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(8) },

  label: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary, marginTop: ms(14), marginBottom: ms(6) },
  input: {
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(14),
    paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(10),
    fontSize: ms(13.5), fontFamily: fonts.poppins.regular,
    color: foodColors.textPrimary, borderWidth: 1, borderColor: foodColors.border,
  },
  textarea: { minHeight: ms(84), textAlignVertical: 'top' },

  primaryBtn: { backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center', marginTop: ms(24) },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  secondaryBtn: { paddingVertical: ms(14), borderRadius: ms(26), alignItems: 'center', marginTop: ms(10), borderWidth: 1, borderColor: foodColors.primary },
  secondaryBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  btnDisabled: { opacity: 0.6 },
});
