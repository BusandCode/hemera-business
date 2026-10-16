import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';

const SECTIONS = [
  { title: '1. Information we collect', body: 'Business name, contact details, service location, verification documents, order activity, and payout bank account details.' },
  { title: '2. How we use it', body: 'To verify your business, route orders to you, calculate earnings, process payouts, provide support, and comply with applicable law.' },
  { title: '3. Sharing', body: 'We share relevant order details with assigned delivery partners and payment providers as needed to fulfil services. We never sell your data.' },
  { title: '4. Storage & security', body: 'Your data is stored securely with industry-standard safeguards. You are responsible for keeping your login credentials safe.' },
  { title: '5. Your rights', body: 'You may request access, correction, or deletion of your data. Contact support to make a request.' },
  { title: '6. Contact', body: 'For any privacy question, reach the Hemera team through the support section of this app.' },
];

export default function PrivacyPolicyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Privacy policy</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.introCard}>
          <Text style={styles.brand}>HEMERA BUSINESS — PRIVACY POLICY</Text>
          <Text style={styles.updated}>Last updated October 2026</Text>
          <Text style={styles.intro}>
            This policy explains how Hemera collects, uses, and protects the information you provide as a business account holder.
          </Text>
        </View>

        {SECTIONS.map((s) => (
          <View key={s.title} style={styles.section}>
            <Text style={styles.sectionTitle}>{s.title}</Text>
            <Text style={styles.sectionBody}>{s.body}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },
  introCard: {
    backgroundColor: foodColors.surface, borderRadius: ms(16),
    padding: ms(16), marginBottom: ms(20),
    borderWidth: 1, borderColor: foodColors.border,
  },
  brand: { fontSize: ms(11), fontFamily: fonts.poppins.bold, color: foodColors.primary, letterSpacing: 0.5 },
  updated: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: ms(4), marginBottom: ms(10) },
  intro: { fontSize: ms(13), lineHeight: ms(19), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  section: { backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(16), marginBottom: ms(10), borderWidth: 1, borderColor: foodColors.border },
  sectionTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginBottom: ms(6) },
  sectionBody: { fontSize: ms(12.5), lineHeight: ms(19), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
});
