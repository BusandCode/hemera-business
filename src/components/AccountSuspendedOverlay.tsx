// Shown over everything when Hemera has deleted (suspended) this partner account.
// The account still exists, so Hemera can bring it back; until then the app can't be used.
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { useAuth } from '../context/AuthContext';
import { foodColors } from '../constants/foodColors';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';

const SUPPORT_EMAIL = 'hemerasupport@gmail.com';

export function AccountSuspendedOverlay() {
  const { session, accountSuspended, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (!session || !accountSuspended) return null;

  const leave = async () => {
    if (busy) return;
    setBusy(true);
    try { await signOut(); } catch {}
    try { router.replace('/(auth)/sign-in' as any); } catch {}
    setBusy(false);
  };

  return (
    <View style={[StyleSheet.absoluteFill, styles.root, { paddingTop: insets.top + ms(40), paddingBottom: insets.bottom + ms(24) }]}>
      <StatusBar style="dark" />
      <View style={styles.body}>
        <View style={styles.icon}>
          <Feather name="slash" size={ms(30)} color={foodColors.primary} />
        </View>
        <Text style={styles.title}>Account suspended</Text>
        <Text style={styles.text}>
          Your Hemera Business account has been suspended, so you can’t receive orders or use the app right now.
        </Text>
        <Text style={styles.text}>
          If you think this is a mistake, contact Hemera support. We can reactivate your account.
        </Text>
      </View>

      <TouchableOpacity
        style={styles.primary}
        activeOpacity={0.85}
        onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('My Hemera Business account is suspended')}`).catch(() => {})}
      >
        <Feather name="mail" size={ms(16)} color="#fff" />
        <Text style={styles.primaryText}>Contact support</Text>
      </TouchableOpacity>
      <Text style={styles.email}>{SUPPORT_EMAIL}</Text>
      <TouchableOpacity style={styles.secondary} onPress={leave} disabled={busy} activeOpacity={0.85}>
        <Text style={styles.secondaryText}>{busy ? 'Signing out…' : 'Sign out'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: foodColors.background, paddingHorizontal: ms(24), zIndex: 1000, elevation: 1000 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  icon: {
    width: ms(72), height: ms(72), borderRadius: ms(22), backgroundColor: 'rgba(226,58,46,0.10)',
    alignItems: 'center', justifyContent: 'center', marginBottom: ms(18),
  },
  title: { fontSize: ms(20), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginBottom: ms(10), textAlign: 'center' },
  text: {
    fontSize: ms(13.5), lineHeight: ms(20), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary,
    textAlign: 'center', marginBottom: ms(10), maxWidth: ms(320),
  },
  primary: {
    flexDirection: 'row', gap: ms(8), alignItems: 'center', justifyContent: 'center',
    backgroundColor: foodColors.primary, borderRadius: ms(14), paddingVertical: ms(14),
  },
  primaryText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  email: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, textAlign: 'center', marginTop: ms(8) },
  secondary: { alignItems: 'center', paddingVertical: ms(14), marginTop: ms(6) },
  secondaryText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
});
