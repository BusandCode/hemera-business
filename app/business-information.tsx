import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';

export default function BusinessInformationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();

  const initial = (vendor?.business_name ?? 'H').trim().charAt(0).toUpperCase();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Business information</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        {/* Logo */}
        <View style={styles.photoBlock}>
          {vendor?.logo_url ? (
            <Image source={{ uri: vendor.logo_url }} style={styles.photo} />
          ) : (
            <View style={[styles.photo, styles.photoFallback]}>
              <Text style={styles.photoInitial}>{initial}</Text>
            </View>
          )}
          <Text style={styles.businessName}>{vendor?.business_name ?? 'Your business'}</Text>
          <Text style={styles.category}>
            {vendor?.category === 'ewash' ? 'E-Wash · Laundry' : 'E-Chop · Food'}
          </Text>
        </View>

        <View style={styles.group}>
          <Row icon="briefcase" label="Business name" value={vendor?.business_name ?? '—'} />
          <Row icon="tag" label="Category" value={vendor?.category === 'ewash' ? 'E-Wash (Laundry)' : 'E-Chop (Food)'} />
          <Row icon="phone" label="Business phone" value={vendor?.business_phone?.trim() || 'Not set'} />
          <Row icon="mail" label="Business email" value={vendor?.business_email?.trim() || 'Not set'} />
          <Row icon="map-pin" label="Street address" value={vendor?.address?.trim() || 'Not set'} />
          <Row icon="map" label="State" value={vendor?.state?.trim() || 'Not set'} />
          <Row icon="navigation" label="LGA" value={vendor?.lga?.trim() || 'Not set'} last />
        </View>

        <TouchableOpacity
          style={styles.editBtn}
          onPress={() => router.push('/edit-business' as any)}
          activeOpacity={0.85}
        >
          <Feather name="edit-2" size={ms(15)} color={foodColors.primary} />
          <Text style={styles.editBtnText}>Edit business information</Text>
        </TouchableOpacity>

        <View style={styles.infoCard}>
          <Feather name="info" size={ms(16)} color={foodColors.badgeBlue} />
          <Text style={styles.infoText}>
            Your business name, category and service location are locked after approval. Contact
            support to change them. You can still update your phone, email, address and photo.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

function Row({ icon, label, value, last }: { icon: keyof typeof Feather.glyphMap; label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      <View style={styles.rowIcon}>
        <Feather name={icon} size={ms(14)} color={foodColors.primary} />
      </View>
      <View style={styles.rowInfo}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowValue} numberOfLines={2}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  photoBlock: { alignItems: 'center', marginBottom: ms(22) },
  photo: { width: ms(96), height: ms(96), borderRadius: ms(48), backgroundColor: foodColors.border },
  photoFallback: { backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center' },
  photoInitial: { fontSize: ms(36), fontFamily: fonts.poppins.bold, color: '#fff' },
  businessName: { fontSize: ms(17), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(12) },
  category: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  group: { backgroundColor: foodColors.surface, borderRadius: ms(16), paddingHorizontal: ms(14), borderWidth: 1, borderColor: foodColors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: ms(12), paddingVertical: ms(12), borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)' },
  rowLast: { borderBottomWidth: 0 },
  rowIcon: { width: ms(32), height: ms(32), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.08)', alignItems: 'center', justifyContent: 'center' },
  rowInfo: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted },
  rowValue: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, marginTop: ms(2) },
  editBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8),
    marginTop: ms(20), paddingVertical: ms(14),
    borderRadius: ms(24), backgroundColor: foodColors.primaryLight,
  },
  editBtnText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  infoCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: ms(10),
    backgroundColor: 'rgba(37,93,222,0.06)', borderRadius: ms(14),
    padding: ms(14), marginTop: ms(16),
  },
  infoText: { flex: 1, fontSize: ms(11.5), lineHeight: ms(16), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
});
