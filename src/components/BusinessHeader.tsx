import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { foodColors } from '../constants/foodColors';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';
import { useAuth } from '../context/AuthContext';

type Props = {
  showBack?: boolean;
};

export function BusinessHeader({ showBack = false }: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();

  const status = vendor?.status ?? 'pending';
  const statusLabel =
    status === 'active' ? 'ACTIVE' :
    status === 'suspended' ? 'SUSPENDED' :
    status === 'rejected' ? 'REJECTED' : 'PENDING';

  const statusColor =
    status === 'active' ? foodColors.success :
    status === 'suspended' || status === 'rejected' ? foodColors.primary :
    '#F59E0B';

  const statusBg =
    status === 'active' ? 'rgba(52,199,89,0.12)' :
    status === 'suspended' || status === 'rejected' ? 'rgba(226,58,46,0.10)' :
    'rgba(245,158,11,0.12)';

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + ms(8) }]}>
      <View style={styles.topRow}>
        <View style={styles.brandBlock}>
          <View style={styles.logoMark}>
            <Text style={styles.logoMarkText}>H</Text>
          </View>
          <View>
            <Text style={styles.brandName}>Hemera</Text>
            <Text style={styles.brandSub}>Business</Text>
          </View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={styles.iconBtn} onPress={() => router.push('/notifications' as any)}>
            <Feather name="bell" size={ms(18)} color={foodColors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => router.push('/(tabs)/profile' as any)}>
            {vendor?.logo_url ? (
              <Image source={{ uri: vendor.logo_url }} style={styles.avatarImg} />
            ) : (
              <Feather name="user" size={ms(18)} color={foodColors.textPrimary} />
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* <View style={styles.businessRow}>
        <View style={styles.businessIcon}>
          <Feather
            name={vendor?.category === 'ewash' ? 'droplet' : 'coffee'}
            size={ms(14)}
            color={foodColors.primary}
          />
        </View>
        <View style={styles.businessInfo}>
          <Text style={styles.businessName} numberOfLines={1}>
            {vendor?.business_name ?? 'Your business'}
          </Text>
          <Text style={styles.businessLabel}>Business name</Text>
        </View>
        <View style={[styles.statusPill, { backgroundColor: statusBg }]}>
          <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
        </View>
      </View> */}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: foodColors.background,
    paddingHorizontal: ms(20),
    paddingBottom: ms(12),
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: ms(14),
  },
  brandBlock: { flexDirection: 'row', alignItems: 'center', gap: ms(10) },
  logoMark: {
    width: ms(34),
    height: ms(34),
    borderRadius: ms(10),
    backgroundColor: foodColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMarkText: { color: '#fff', fontFamily: fonts.poppins.bold, fontSize: ms(18) },
  brandName: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.primary, lineHeight: ms(16) },
  brandSub: { fontSize: ms(10), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, lineHeight: ms(12) },

  actions: { flexDirection: 'row', alignItems: 'center', gap: ms(8) },
  iconBtn: {
    width: ms(38),
    height: ms(38),
    borderRadius: ms(12),
    backgroundColor: foodColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  avatarImg: { width: ms(38), height: ms(38), borderRadius: ms(12) },

  businessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ms(10),
    backgroundColor: foodColors.surface,
    borderRadius: ms(14),
    paddingHorizontal: ms(12),
    paddingVertical: ms(10),
    borderWidth: 1,
    borderColor: foodColors.border,
  },
  businessIcon: {
    width: ms(30),
    height: ms(30),
    borderRadius: ms(8),
    backgroundColor: foodColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  businessInfo: { flex: 1, minWidth: 0 },
  businessName: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  businessLabel: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted },
  statusPill: { paddingHorizontal: ms(10), paddingVertical: ms(4), borderRadius: ms(10) },
  statusText: { fontSize: ms(10), fontFamily: fonts.poppins.bold, letterSpacing: 0.5 },
});
