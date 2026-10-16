import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';

export default function PersonalInformationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, vendor } = useAuth();

  const meta = (session?.user.user_metadata ?? {}) as Record<string, any>;
  const fullName = String(meta.full_name ?? '').trim() || '—';
  const email = session?.user.email ?? '—';
  // Prefer the account phone; fall back to the business phone.
  const phone = String(meta.phone ?? '').trim() || vendor?.business_phone?.trim() || '—';

  const initial = (fullName === '—' ? 'U' : fullName.charAt(0)).toUpperCase();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Personal information</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.avatarBlock}>
          <View style={styles.avatar}>
            <Text style={styles.avatarInitial}>{initial}</Text>
          </View>
          <Text style={styles.avatarName}>{fullName}</Text>
          <Text style={styles.avatarRole}>
            {vendor?.category === 'ewash' ? 'E-Wash partner' : 'E-Chop partner'}
          </Text>
        </View>

        <Text style={styles.sectionLabel}>ACCOUNT HOLDER</Text>
        <View style={styles.group}>
          <Row icon="user" label="Full name" value={fullName} />
          <Row icon="mail" label="Email address" value={email} />
          <Row icon="phone" label="Phone number" value={phone} last />
        </View>

        <View style={styles.infoCard}>
          <Feather name="info" size={ms(16)} color={foodColors.badgeBlue} />
          <Text style={styles.infoText}>
            To update your name or phone number, contact Hemera support — this is verified against
            your business registration.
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
  avatarBlock: { alignItems: 'center', marginBottom: ms(22) },
  avatar: {
    width: ms(84), height: ms(84), borderRadius: ms(42),
    backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center',
  },
  avatarInitial: { fontSize: ms(34), fontFamily: fonts.poppins.bold, color: '#fff' },
  avatarName: { fontSize: ms(17), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(12) },
  avatarRole: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  sectionLabel: { fontSize: ms(10.5), letterSpacing: 0.6, fontFamily: fonts.poppins.bold, color: foodColors.textMuted, marginBottom: ms(8) },
  group: { backgroundColor: foodColors.surface, borderRadius: ms(16), paddingHorizontal: ms(14), borderWidth: 1, borderColor: foodColors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: ms(12), paddingVertical: ms(12), borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)' },
  rowLast: { borderBottomWidth: 0 },
  rowIcon: { width: ms(32), height: ms(32), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.08)', alignItems: 'center', justifyContent: 'center' },
  rowInfo: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted },
  rowValue: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, marginTop: ms(2) },
  infoCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: ms(10),
    backgroundColor: 'rgba(37,93,222,0.06)', borderRadius: ms(14),
    padding: ms(14), marginTop: ms(20),
  },
  infoText: { flex: 1, fontSize: ms(11.5), lineHeight: ms(16), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
});
