import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';

const WHATSAPP = 'https://wa.me/2348000000000';
const EMAIL = 'mailto:hemerasupport@gmail.com';

export default function ContactSupportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <StatusBar style="dark" />

      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Contact support</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <Feather name="headphones" size={ms(26)} color="#fff" />
          </View>
          <Text style={styles.heroTitle}>We're here to help</Text>
          <Text style={styles.heroSub}>
            Reach the Hemera Business team any time. Average response under 30 minutes.
          </Text>
        </View>

        <TouchableOpacity
          style={styles.option}
          onPress={() => Linking.openURL(WHATSAPP).catch(() => {})}
          activeOpacity={0.85}
        >
          <View style={[styles.optionIcon, { backgroundColor: 'rgba(37,222,126,0.14)' }]}>
            <MaterialCommunityIcons name="whatsapp" size={ms(20)} color="#1E9E55" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>WhatsApp</Text>
            <Text style={styles.optionSub}>Fastest — chat with an agent</Text>
          </View>
          <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.option}
          onPress={() => Linking.openURL(EMAIL).catch(() => {})}
          activeOpacity={0.85}
        >
          <View style={[styles.optionIcon, { backgroundColor: 'rgba(37,93,222,0.10)' }]}>
            <Feather name="mail" size={ms(18)} color={foodColors.badgeBlue} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Email</Text>
            <Text style={styles.optionSub}>hemerasupport@gmail.com</Text>
          </View>
          <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.option}
          onPress={() => Linking.openURL('tel:+2348000000000').catch(() => {})}
          activeOpacity={0.85}
        >
          <View style={[styles.optionIcon, { backgroundColor: 'rgba(226,58,46,0.08)' }]}>
            <Feather name="phone" size={ms(18)} color={foodColors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Call us</Text>
            <Text style={styles.optionSub}>Mon–Sun, 8am – 9pm</Text>
          </View>
          <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: ms(20), paddingBottom: ms(12),
  },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  hero: {
    backgroundColor: foodColors.primaryDark, borderRadius: ms(22),
    padding: ms(22), alignItems: 'center', marginBottom: ms(20),
  },
  heroIcon: {
    width: ms(60), height: ms(60), borderRadius: ms(20),
    backgroundColor: foodColors.primary,
    alignItems: 'center', justifyContent: 'center', marginBottom: ms(14),
  },
  heroTitle: { fontSize: ms(18), fontFamily: fonts.poppins.bold, color: '#fff' },
  heroSub: {
    fontSize: ms(12.5), lineHeight: ms(18), fontFamily: fonts.poppins.regular,
    color: 'rgba(255,255,255,0.7)', textAlign: 'center', marginTop: ms(6),
  },

  option: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(16),
    padding: ms(14), borderWidth: 1, borderColor: foodColors.border,
    marginBottom: ms(10),
  },
  optionIcon: {
    width: ms(42), height: ms(42), borderRadius: ms(12),
    alignItems: 'center', justifyContent: 'center',
  },
  optionTitle: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  optionSub: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
});