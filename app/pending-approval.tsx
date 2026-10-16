import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';

export default function PendingApprovalScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor, refreshVendor, signOut, vendorLoading } = useAuth();

  const refreshing = vendorLoading;

  return (
    <View style={[styles.container, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20 }]}>
      <StatusBar style="dark" />

      <View style={styles.body}>
        <View style={styles.iconRing}>
          <View style={styles.iconCircle}>
            <Feather name="clock" size={ms(32)} color="#fff" />
          </View>
        </View>

        <Text style={styles.title}>Waiting for approval</Text>
        <Text style={styles.subtitle}>
          Thanks for registering {vendor?.business_name ?? 'your business'} on Hemera Business.
          Our team will review your application and approve you within 24 hours.
        </Text>

        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Business</Text>
            <Text style={styles.rowValue}>{vendor?.business_name ?? '—'}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Category</Text>
            <Text style={styles.rowValue}>
              {vendor?.category === 'ewash' ? 'E-Wash (Laundry)' : 'E-Chop (Food)'}
            </Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Status</Text>
            <View style={styles.statusPill}>
              <View style={styles.statusDot} />
              <Text style={styles.statusText}>Pending review</Text>
            </View>
          </View>
        </View>

        <Text style={styles.hint}>
          We'll notify you once your account is approved. You'll be able to receive orders and
          manage your business immediately after.
        </Text>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => refreshVendor()}
          disabled={refreshing}
          activeOpacity={0.85}
        >
          {refreshing ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Feather name="refresh-cw" size={ms(16)} color="#fff" />
              <Text style={styles.primaryBtnText}>Check again</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.secondaryBtn} onPress={() => { void signOut(); }} activeOpacity={0.85}>
          <Text style={styles.secondaryBtnText}>Sign out</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background, paddingHorizontal: ms(24) },
  body: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  iconRing: {
    width: ms(112), height: ms(112), borderRadius: ms(56),
    backgroundColor: 'rgba(245,158,11,0.12)',
    alignItems: 'center', justifyContent: 'center', marginBottom: ms(22),
  },
  iconCircle: {
    width: ms(74), height: ms(74), borderRadius: ms(37),
    backgroundColor: '#F59E0B',
    alignItems: 'center', justifyContent: 'center',
  },
  title: { fontSize: ms(22), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, textAlign: 'center' },
  subtitle: {
    fontSize: ms(13), lineHeight: ms(19), fontFamily: fonts.poppins.regular,
    color: foodColors.textSecondary, textAlign: 'center', marginTop: ms(8),
    marginBottom: ms(24), maxWidth: ms(320),
  },
  card: {
    width: '100%', backgroundColor: foodColors.surface, borderRadius: ms(18),
    paddingHorizontal: ms(16), borderWidth: 1, borderColor: foodColors.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: ms(14) },
  rowLabel: { fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  rowValue: { flexShrink: 1, fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, textAlign: 'right' },
  divider: { height: 1, backgroundColor: foodColors.border },
  statusPill: {
    flexDirection: 'row', alignItems: 'center', gap: ms(6),
    backgroundColor: 'rgba(245,158,11,0.14)',
    paddingHorizontal: ms(12), paddingVertical: ms(6),
    borderRadius: ms(14),
  },
  statusDot: { width: ms(7), height: ms(7), borderRadius: ms(4), backgroundColor: '#F59E0B' },
  statusText: { fontSize: ms(11.5), fontFamily: fonts.poppins.bold, color: '#B45309' },
  hint: {
    fontSize: ms(11.5), lineHeight: ms(16), fontFamily: fonts.poppins.regular,
    color: foodColors.textMuted, textAlign: 'center', marginTop: ms(20), maxWidth: ms(320),
  },
  actions: { gap: ms(10) },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8),
    backgroundColor: foodColors.primary, paddingVertical: ms(16), borderRadius: ms(26),
  },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  secondaryBtn: { alignItems: 'center', justifyContent: 'center', paddingVertical: ms(14) },
  secondaryBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
});
