import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';

const SECTIONS = [
  {
    title: '1. Eligibility',
    body: 'You must be a registered business on Hemera and maintain an active Hemera Business account. You agree to keep your business details and service location accurate at all times.',
  },
  {
    title: '2. Service standards',
    body: 'Vendors must fulfil accepted orders to the standard described on Hemera, within the timelines displayed for each order type. Repeated failure to fulfil orders may result in suspension.',
  },
  {
    title: '3. Order handling',
    body: 'E-Chop orders are sent only to your published store. E-Wash orders are broadcast to eligible partners in the matching State and LGA — the first eligible partner to accept wins the order. Hemera enforces this rule on the server so only one partner can be assigned to any order.',
  },
  {
    title: '4. Earnings & payouts',
    body: 'Earnings are calculated from completed orders on the Hemera ledger. Withdrawals are reviewed and processed manually by authorised Hemera administrators within 24 hours on business days. Hemera does not process vendor payouts automatically through a payment API.',
  },
  {
    title: '5. Payout bank account',
    body: 'You are responsible for ensuring the payout bank account on file belongs to you or your registered business. Payouts sent to an incorrect account are not recoverable by Hemera.',
  },
  {
    title: '6. Account suspension',
    body: 'Hemera may suspend or terminate a business account for fraud, repeated failed fulfilment, breaches of these Terms, or misuse of the referral program.',
  },
  {
    title: '7. Changes',
    body: 'These Terms may be updated from time to time. Continued use of Hemera Business after the effective date constitutes acceptance of the updated Terms.',
  },
];

export default function TermsOfServiceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Terms & Conditions</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.introCard}>
          <Text style={styles.brand}>HEMERA BUSINESS — TERMS</Text>
          <Text style={styles.updated}>Last updated October 2026</Text>
          <Text style={styles.intro}>
            These Terms govern your use of Hemera Business. By using the app you agree to them.
          </Text>
        </View>

        {SECTIONS.map((s) => (
          <View key={s.title} style={styles.section}>
            <Text style={styles.sectionTitle}>{s.title}</Text>
            <Text style={styles.sectionBody}>{s.body}</Text>
          </View>
        ))}

        <View style={styles.closingCard}>
          <Text style={styles.closingText}>
            For questions about these Terms, contact Hemera Business support from the Profile tab.
          </Text>
        </View>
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
  section: {
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    padding: ms(16), marginBottom: ms(10),
    borderWidth: 1, borderColor: foodColors.border,
  },
  sectionTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginBottom: ms(6) },
  sectionBody: { fontSize: ms(12.5), lineHeight: ms(19), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  closingCard: { backgroundColor: foodColors.primaryLight, borderRadius: ms(14), padding: ms(16), marginTop: ms(4) },
  closingText: { fontSize: ms(12.5), lineHeight: ms(19), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
});
