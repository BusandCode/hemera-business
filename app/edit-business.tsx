import { useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator, Platform, KeyboardAvoidingView, Image, Modal, Pressable,
} from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../src/components/KeyboardAwareScrollView';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { updateVendor, setVendorLogo, clearVendorLogo } from '../src/lib/vendor';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

export default function EditBusinessScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor, refreshVendor } = useAuth();

  const [phone, setPhone] = useState(vendor?.business_phone ?? '');
  const [email, setEmail] = useState(vendor?.business_email ?? '');
  const [address, setAddress] = useState(vendor?.address ?? '');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const initial = (vendor?.business_name ?? 'H').trim().charAt(0).toUpperCase();

  const uploadPicked = async (uri: string) => {
    if (!vendor) return;
    setUploading(true);
    try {
      await setVendorLogo(vendor.id, uri);
      await refreshVendor();
    } catch (e: any) {
      setDialog({ tone: 'error', title: "Couldn't upload", message: e?.message ?? 'Please try again.' });
    } finally {
      setUploading(false);
    }
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      setDialog({ tone: 'error', title: 'Camera permission needed', message: 'Allow camera access in Settings.' });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (!result.canceled && result.assets[0]?.uri) await uploadPicked(result.assets[0].uri);
  };

  const chooseFromLibrary = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      setDialog({ tone: 'error', title: 'Photo permission needed', message: 'Allow photo access in Settings.' });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (!result.canceled && result.assets[0]?.uri) await uploadPicked(result.assets[0].uri);
  };

  const removeLogo = () => {
    if (!vendor) return;
    setDialog({
      tone: 'confirm',
      title: 'Remove logo?',
      message: 'Your business will show the initial again.',
      primaryLabel: 'Remove',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setUploading(true);
        try {
          await clearVendorLogo(vendor.id);
          await refreshVendor();
        } catch (e: any) {
          setDialog({ tone: 'error', title: "Couldn't remove", message: e?.message ?? 'Please try again.' });
        } finally {
          setUploading(false);
        }
      },
    });
  };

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
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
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
          {/* Photo */}
          <View style={styles.photoBlock}>
            <TouchableOpacity
              style={styles.photoWrap}
              onPress={() => setSheetOpen(true)}
              activeOpacity={0.85}
              disabled={uploading}
            >
              {vendor?.logo_url ? (
                <Image source={{ uri: vendor.logo_url }} style={styles.photo} />
              ) : (
                <View style={[styles.photo, styles.photoFallback]}>
                  <Text style={styles.photoInitial}>{initial}</Text>
                </View>
              )}
              {uploading && (
                <View style={styles.photoBusy}>
                  <ActivityIndicator color="#fff" />
                </View>
              )}
              <View style={styles.cameraBadge}>
                <Feather name="camera" size={ms(14)} color="#fff" />
              </View>
            </TouchableOpacity>
            <Text style={styles.photoHint}>Tap to change business photo</Text>
          </View>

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

        <PhotoSheet
          visible={sheetOpen}
          hasPhoto={!!vendor?.logo_url}
          onClose={() => setSheetOpen(false)}
          onCamera={() => { setSheetOpen(false); setTimeout(takePhoto, 250); }}
          onLibrary={() => { setSheetOpen(false); setTimeout(chooseFromLibrary, 250); }}
          onRemove={() => { setSheetOpen(false); setTimeout(removeLogo, 250); }}
        />

        <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
      </View>
    </KeyboardAvoidingView>
  );
}

function PhotoSheet({
  visible, hasPhoto, onClose, onCamera, onLibrary, onRemove,
}: {
  visible: boolean;
  hasPhoto: boolean;
  onClose: () => void;
  onCamera: () => void;
  onLibrary: () => void;
  onRemove: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={sheetStyles.backdrop} onPress={onClose}>
        <Pressable style={[sheetStyles.sheet, { paddingBottom: insets.bottom + ms(16) }]} onPress={() => {}}>
          <View style={sheetStyles.handle} />
          <Text style={sheetStyles.title}>Change business photo</Text>
          <Text style={sheetStyles.subtitle}>Choose where to get your new photo from.</Text>

          <View style={sheetStyles.group}>
            <SheetOption icon="camera" label="Take Photo" onPress={onCamera} />
            <SheetOption icon="image" label="Choose from Library" onPress={onLibrary} />
            {hasPhoto ? <SheetOption icon="trash-2" label="Remove Photo" onPress={onRemove} danger /> : null}
          </View>

          <TouchableOpacity style={sheetStyles.cancel} onPress={onClose} activeOpacity={0.8}>
            <Text style={sheetStyles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function SheetOption({ icon, label, onPress, danger }: { icon: keyof typeof Feather.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <TouchableOpacity style={sheetStyles.option} onPress={onPress} activeOpacity={0.7}>
      <View style={[sheetStyles.optionIcon, danger && { backgroundColor: 'rgba(255,59,48,0.10)' }]}>
        <Feather name={icon} size={ms(18)} color={danger ? '#FF3B30' : foodColors.primary} />
      </View>
      <Text style={[sheetStyles.optionLabel, danger && { color: '#FF3B30' }]}>{label}</Text>
      <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
    </TouchableOpacity>
  );
}

const sheetStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(11,16,32,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: foodColors.background, borderTopLeftRadius: ms(26), borderTopRightRadius: ms(26), paddingHorizontal: ms(20), paddingTop: ms(10) },
  handle: { alignSelf: 'center', width: ms(40), height: ms(4), borderRadius: ms(2), backgroundColor: foodColors.border, marginBottom: ms(16) },
  title: { fontSize: ms(17), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  subtitle: { fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2), marginBottom: ms(16) },
  group: { backgroundColor: foodColors.surface, borderRadius: ms(16), overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: ms(12), paddingHorizontal: ms(14), paddingVertical: ms(14), borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)' },
  optionIcon: { width: ms(36), height: ms(36), borderRadius: ms(10), backgroundColor: foodColors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  optionLabel: { flex: 1, fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  cancel: { marginTop: ms(12), paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center', backgroundColor: foodColors.surface },
  cancelText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.textSecondary },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  photoBlock: { alignItems: 'center', marginBottom: ms(24) },
  photoWrap: { position: 'relative' },
  photo: { width: ms(110), height: ms(110), borderRadius: ms(55), backgroundColor: foodColors.border },
  photoFallback: { backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center' },
  photoInitial: { fontSize: ms(40), fontFamily: fonts.poppins.bold, color: '#fff' },
  photoBusy: {
    ...StyleSheet.absoluteFillObject, borderRadius: ms(55),
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center', justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute', right: ms(2), bottom: ms(2),
    width: ms(32), height: ms(32), borderRadius: ms(16),
    backgroundColor: foodColors.primary, borderWidth: 3, borderColor: foodColors.background,
    alignItems: 'center', justifyContent: 'center',
  },
  photoHint: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: foodColors.textMuted, marginTop: ms(10) },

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
