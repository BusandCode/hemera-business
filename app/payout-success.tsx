import { useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Animated,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { maskAccountNumber } from '../src/lib/vendor';

function formatNaira(kobo: number) {
  return `₦${Math.round(kobo / 100).toLocaleString()}`;
}

export default function PayoutSuccessScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    reference?: string; amount?: string; bank_name?: string; account_number?: string;
  }>();

  const amountKobo = Number(params.amount ?? 0);
  const reference = String(params.reference ?? '');
  const bankName = String(params.bank_name ?? '');
  const accountNumber = String(params.account_number ?? '');

  const scale = useRef(new Animated.Value(0.8)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 6, tension: 90, useNativeDriver: true }),
    ]).start();
  }, []);

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom + 20 }]}>
      <StatusBar style="dark" />

      <View style={styles.body}>
        <Animated.View style={[styles.iconRing, { opacity, transform: [{ scale }] }]}>
          <View style={styles.iconCircle}>
            <Feather name="check" size={ms(38)} color="#fff" />
          </View>
        </Animated.View>

        <Text style={styles.title}>Payout requested</Text>
        <Text style={styles.subtitle}>
          Your request is in. Hemera will review and process it within 24 hours on business days.
        </Text>

        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Amount</Text>
            <Text style={styles.rowValue}>{formatNaira(amountKobo)}</Text>
          </View>
          {!!bankName && (
            <>
              <View style={styles.divider} />
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Bank</Text>
                <Text style={styles.rowValue}>{bankName}</Text>
              </View>
            </>
          )}
          {!!accountNumber && (
            <>
              <View style={styles.divider} />
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Account</Text>
                <Text style={styles.rowValue}>{maskAccountNumber(accountNumber)}</Text>
              </View>
            </>
          )}
          {!!reference && (
            <>
              <View style={styles.divider} />
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Reference</Text>
                <Text style={styles.rowValue}>{reference}</Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.statusPill}>
          <View style={styles.statusDot} />
          <Text style={styles.statusText}>Status: Pending review</Text>
        </View>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => router.replace('/(tabs)/earnings' as any)}
          activeOpacity={0.9}
        >
          <Text style={styles.primaryBtnText}>Back to Earnings</Text>
          <Feather name="arrow-right" size={ms(16)} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={() => router.replace('/(tabs)' as any)}
          activeOpacity={0.85}
        >
          <Text style={styles.secondaryBtnText}>Go to Home</Text>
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
    backgroundColor: 'rgba(52,199,89,0.12)',
    alignItems: 'center', justifyContent: 'center', marginBottom: ms(22),
  },
  iconCircle: {
    width: ms(74), height: ms(74), borderRadius: ms(37),
    backgroundColor: foodColors.success,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: foodColors.success, shadowOpacity: 0.4,
    shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  title: { fontSize: ms(22), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, textAlign: 'center' },
  subtitle: {
    fontSize: ms(13), lineHeight: ms(19),
    fontFamily: fonts.poppins.regular, color: foodColors.textSecondary,
    textAlign: 'center', marginTop: ms(8), marginBottom: ms(26), maxWidth: ms(300),
  },
  card: {
    width: '100%', backgroundColor: foodColors.surface,
    borderRadius: ms(18), paddingHorizontal: ms(16), paddingVertical: ms(4),
    borderWidth: 1, borderColor: foodColors.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: ms(14) },
  rowLabel: { fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  rowValue: { flexShrink: 1, fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, textAlign: 'right' },
  divider: { height: 1, backgroundColor: foodColors.border },
  statusPill: {
    flexDirection: 'row', alignItems: 'center', gap: ms(6),
    backgroundColor: 'rgba(245,158,11,0.14)',
    paddingHorizontal: ms(12), paddingVertical: ms(7),
    borderRadius: ms(14), marginTop: ms(20),
  },
  statusDot: { width: ms(7), height: ms(7), borderRadius: ms(4), backgroundColor: '#F59E0B' },
  statusText: { fontSize: ms(11.5), fontFamily: fonts.poppins.bold, color: '#B45309' },
  actions: { gap: ms(10) },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8),
    backgroundColor: foodColors.primary, paddingVertical: ms(16), borderRadius: ms(26),
  },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  secondaryBtn: { alignItems: 'center', justifyContent: 'center', paddingVertical: ms(14) },
  secondaryBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
});
