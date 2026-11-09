// "Set a PIN": shown on Home to partners who have no PIN yet. With a PIN (and "Login with PIN" on),
// opening the app asks for the 4-digit PIN instead of the password — like the customer app.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLock } from '../context/LockContext';
import { useAuth } from '../context/AuthContext';
import { foodColors } from '../constants/foodColors';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';

const HIDE_KEY = (uid: string) => `hemera.vendor.pinBannerHidden.${uid}`;

export function PinSetupBanner() {
  const router = useRouter();
  const { session } = useAuth();
  const { hasPin, pinLoginActive, pinStatusReady } = useLock();
  const uid = session?.user.id ?? null;
  const [hidden, setHidden] = useState<boolean | null>(null);

  useEffect(() => {
    if (!uid) return;
    AsyncStorage.getItem(HIDE_KEY(uid)).then((v) => setHidden(v === '1')).catch(() => setHidden(false));
  }, [uid]);

  if (!uid || !pinStatusReady || hidden !== false || pinLoginActive) return null;
  const needsPin = hasPin !== true;   // no PIN yet, or a PIN with "Login with PIN" off

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.85}
      onPress={() => router.push((needsPin ? '/change-pin' : '/security') as any)}
    >
      <View style={styles.icon}><Feather name="lock" size={ms(16)} color="#fff" /></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{needsPin ? 'Set a 4-digit PIN' : 'Turn on Login with PIN'}</Text>
        <Text style={styles.text}>
          {needsPin
            ? 'Open the app with your PIN instead of typing your password every time.'
            : 'You have a PIN — switch on “Login with PIN” in Security to use it when the app opens.'}
        </Text>
      </View>
      <TouchableOpacity
        hitSlop={10}
        onPress={() => { setHidden(true); AsyncStorage.setItem(HIDE_KEY(uid), '1').catch(() => {}); }}
        accessibilityLabel="Not now"
      >
        <Feather name="x" size={ms(15)} color={foodColors.textMuted} />
      </TouchableOpacity>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: ms(10), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(12), marginTop: ms(12), borderWidth: 1, borderColor: foodColors.border },
  icon: { width: ms(34), height: ms(34), borderRadius: ms(17), backgroundColor: foodColors.badgeBlue, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  text: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: 1 },
});
