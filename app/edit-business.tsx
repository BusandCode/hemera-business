import { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput, TouchableOpacity,
  ActivityIndicator, Platform, KeyboardAvoidingView,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { updateVendor } from '../src/lib/vendor';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

export default function EditBusinessScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor, refreshVendor } = useAuth();

  const [phone, setPhone] = useState(vendor?.business_phone ?? '');
  const [email, setEmail] = useState(vendor?.business_email ?? '');
  const [address, setAddress] = useState(vendor?.address ?? '');
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const save = async () => {
    if (!vendor || saving) return;
    setSaving(true);
    try {
      await updateVendor(vendor.id, {
        business_phone: phone.trim(),
        business_email: email.trim().toLowerCase(),
        address: address.trim(),
      });
      await refreshVendor();
      router.back();
    } catch (e: any) {
      setDialog({ tone: 'error', title: "Couldn't save", message: e?.message ?? 'Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
        <StatusBar style="dark" />
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
            <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Edit business</Text>
          <View style={styles.backBtn} />
        </View>

        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(120) }]} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>Business phone</Text>
          <TextInput
            style={styles.input}
            value={phone}
            onChangeText={(t) => setPhone(t.replace(/[^0-9]/g, '').slice(0, 11))}
            keyboardType="number-pad"
            maxLength={11}
            placeholder="08031234567"
            placeholderTextColor={foodColors.textMuted}
          />

          <Text style={styles.label}>Business email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="you@business.com"
            placeholderTextColor={foodColors.textMuted}
          />

          <Text style={styles.label}>Street address</Text>
          <TextInput
            style={[styles.input, styles.textarea]}
            value={address}
            onChangeText={setAddress}
            placeholder="Street address"
            placeholderTextColor={foodColors.textMuted}
            multiline
          />
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + ms(14) }]}>
          <TouchableOpacity style={[styles.saveBtn, saving && styles.disabled]} onPress={save} disabled={saving} activeOpacity={0.9}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>Save changes</Text>}
          </TouchableOpacity>
        </View>

        <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },
  label: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary, marginBottom: ms(6), marginTop: ms(14) },
  input: {
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(14),
    paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(10),
    fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary,
    borderWidth: 1, borderColor: foodColors.border,
  },
  textarea: { minHeight: ms(84), textAlignVertical: 'top' },
  footer: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    paddingHorizontal: ms(20), paddingTop: ms(14),
    backgroundColor: foodColors.surface, borderTopWidth: 1, borderTopColor: foodColors.border,
  },
  saveBtn: { backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center' },
  disabled: { opacity: 0.6 },
  saveBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
});
