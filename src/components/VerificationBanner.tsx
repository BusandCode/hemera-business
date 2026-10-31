// Home: reminds the partner to send their verification documents (or fix them).
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useVerification } from '../lib/verification';
import { foodColors } from '../constants/foodColors';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';

export function VerificationBanner() {
  const router = useRouter();
  const { data } = useVerification();
  if (!data || data.status === 'approved') return null;
  const copy =
    data.status === 'pending'
      ? { icon: 'clock' as const, title: 'Documents under review', text: 'Hemera is checking your documents.', color: '#B45309', bg: 'rgba(245,158,11,0.12)' }
      : data.status === 'rejected'
        ? { icon: 'alert-triangle' as const, title: 'Documents not approved', text: 'Tap to see why and send them again.', color: foodColors.primary, bg: 'rgba(226,58,46,0.08)' }
        : { icon: 'file-text' as const, title: 'Send your verification documents', text: 'Needed before Hemera can approve you.', color: foodColors.badgeBlue, bg: 'rgba(37,93,222,0.08)' };
  return (
    <TouchableOpacity style={[styles.card, { backgroundColor: copy.bg }]} onPress={() => router.push('/verification' as any)} activeOpacity={0.85}>
      <Feather name={copy.icon} size={ms(18)} color={copy.color} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: copy.color }]}>{copy.title}</Text>
        <Text style={styles.text}>{copy.text}</Text>
      </View>
      <Feather name="chevron-right" size={ms(18)} color={copy.color} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: ms(12), borderRadius: ms(14), padding: ms(14), marginTop: ms(14) },
  title: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold },
  text: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(1) },
});
