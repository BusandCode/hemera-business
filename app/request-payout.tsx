import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, TextInput,
  ActivityIndicator, Platform, KeyboardAvoidingView,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';
import { listMyBankAccounts, maskAccountNumber, type BankAccount } from '../src/lib/vendor';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

const MIN_PAYOUT_KOBO = 500_00; // ₦500
const QUICK_AMOUNTS = [5_000, 10_000, 20_000, 50_000];

function formatNaira(kobo: number) {
  return `₦${Math.round(kobo / 100).toLocaleString()}`;
}

function parseNaira(s: string) {
  const n = Number(s.replace(/[^0-9]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export default function RequestPayoutScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();

  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [banksLoading, setBanksLoading] = useState(true);
  const [earnedKobo, setEarnedKobo] = useState(0);
  const [paidOutKobo, setPaidOutKobo] = useState(0);
  const [pendingKobo, setPendingKobo] = useState(0);

  const [amount, setAmount] = useState('');
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const load = useCallback(async () => {
    if (!vendor) { setBanksLoading(false); return; }
    try {
      const rows = await listMyBankAccounts(vendor.id);
      setBanks(rows);
      const def = rows.find((b) => b.is_default) ?? rows[0];
      if (def) setSelectedBankId(def.id);

      const { data: orderRows } = await supabase
        .from('orders')
        .select('total_kobo, status')
        .eq('vendor_id', vendor.id);

      let earned = 0;
      for (const r of (orderRows ?? []) as any[]) {
        const s = String(r.status ?? '').toLowerCase();
        if (s === 'delivered' || s === 'completed') earned += Number(r.total_kobo ?? 0);
      }
      setEarnedKobo(earned);

      const { data: payoutRows } = await supabase
        .from('vendor_payouts')
        .select('amount_kobo, status')
        .eq('vendor_id', vendor.id);

      let paid = 0, pending = 0;
      for (const r of (payoutRows ?? []) as any[]) {
        const s = String(r.status ?? '').toLowerCase();
        if (s === 'paid') paid += Number(r.amount_kobo ?? 0);
        else if (s === 'pending' || s === 'processing') pending += Number(r.amount_kobo ?? 0);
      }
      setPaidOutKobo(paid);
      setPendingKobo(pending);
    } finally {
      setBanksLoading(false);
    }
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const availableKobo = useMemo(
    () => Math.max(0, earnedKobo - paidOutKobo - pendingKobo),
    [earnedKobo, paidOutKobo, pendingKobo]
  );

  const amountKobo = parseNaira(amount) * 100;
  const selectedBank = banks.find((b) => b.id === selectedBankId) ?? null;

  const validation = useMemo(() => {
    if (!selectedBank) return 'Select a bank account to receive the payout.';
    if (amountKobo < MIN_PAYOUT_KOBO) return `Minimum payout is ${formatNaira(MIN_PAYOUT_KOBO)}.`;
    if (amountKobo > availableKobo) return 'Amount exceeds your available balance.';
    return null;
  }, [selectedBank, amountKobo, availableKobo]);

  const canSubmit = !validation && !saving;

  const submit = async () => {
    if (!canSubmit || !vendor || !selectedBank) {
      if (validation) setDialog({ tone: 'error', title: 'Check your details', message: validation });
      return;
    }

    setSaving(true);
    console.log('[payout] create →', { vendor_id: vendor.id, amount_kobo: amountKobo, bank_account_id: selectedBank.id });
    try {
      const reference = `VPO-${Date.now().toString().slice(-8)}`;
      const { data, error } = await supabase
        .from('vendor_payouts')
        .insert({
          vendor_id: vendor.id,
          bank_account_id: selectedBank.id,
          amount_kobo: amountKobo,
          reference,
          status: 'pending',
        })
        .select('id, reference, amount_kobo, status')
        .single();

      console.log('[payout] create ←', { data, error: error?.message ?? null });

      if (error) {
        setDialog({ tone: 'error', title: "Couldn't create payout", message: error.message });
        return;
      }

      router.replace({
        pathname: '/payout-success',
        params: {
          reference: data?.reference ?? reference,
          amount: String(amountKobo),
          bank_name: selectedBank.bank_name,
          account_number: selectedBank.account_number,
        },
      } as any);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
        <StatusBar style="dark" />

        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
            <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Request payout</Text>
          <View style={styles.backBtn} />
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(120) }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.hero}>
            <View style={styles.heroGlow} />
            <Text style={styles.heroLabel}>AVAILABLE FOR PAYOUT</Text>
            <Text style={styles.heroValue}>{formatNaira(availableKobo)}</Text>

            <View style={styles.heroStats}>
              <View style={styles.heroStat}>
                <Text style={styles.heroStatLabel}>Earned</Text>
                <Text style={styles.heroStatValue}>{formatNaira(earnedKobo)}</Text>
              </View>
              <View style={styles.heroDivider} />
              <View style={styles.heroStat}>
                <Text style={styles.heroStatLabel}>Pending</Text>
                <Text style={styles.heroStatValue}>{formatNaira(pendingKobo)}</Text>
              </View>
              <View style={styles.heroDivider} />
              <View style={styles.heroStat}>
                <Text style={styles.heroStatLabel}>Paid out</Text>
                <Text style={styles.heroStatValue}>{formatNaira(paidOutKobo)}</Text>
              </View>
            </View>
          </View>

          <Text style={styles.sectionLabel}>AMOUNT TO WITHDRAW</Text>
          <View style={styles.card}>
            <View style={styles.amountRow}>
              <Text style={styles.currency}>₦</Text>
              <TextInput
                style={styles.amountInput}
                value={amount}
                onChangeText={(t) => setAmount(t.replace(/[^0-9]/g, ''))}
                placeholder="0"
                placeholderTextColor={foodColors.textMuted}
                keyboardType="number-pad"
                returnKeyType="done"
              />
            </View>
            <Text style={styles.amountHint}>
              Minimum {formatNaira(MIN_PAYOUT_KOBO)}
              {availableKobo > 0 ? ` · Available ${formatNaira(availableKobo)}` : ''}
            </Text>

            <View style={styles.quickRow}>
              {QUICK_AMOUNTS.map((q) => {
                const active = parseNaira(amount) === q;
                return (
                  <TouchableOpacity
                    key={q}
                    style={[styles.quickPill, active && styles.quickPillActive]}
                    onPress={() => setAmount(String(q))}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.quickPillText, active && styles.quickPillTextActive]}>
                      ₦{q.toLocaleString()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={[
                  styles.quickPill,
                  parseNaira(amount) * 100 === availableKobo && styles.quickPillActive,
                ]}
                onPress={() => setAmount(String(Math.floor(availableKobo / 100)))}
                activeOpacity={0.85}
              >
                <Text style={styles.quickPillText}>Max</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionLabel}>PAYOUT ACCOUNT</Text>
            <TouchableOpacity onPress={() => router.push('/add-bank-account' as any)} hitSlop={8}>
              <Text style={styles.sectionLink}>Manage</Text>
            </TouchableOpacity>
          </View>

          {banksLoading ? (
            <ActivityIndicator color={foodColors.primary} style={{ marginVertical: ms(20) }} />
          ) : banks.length === 0 ? (
            <TouchableOpacity
              style={styles.emptyBankCard}
              onPress={() => router.push('/add-bank-account' as any)}
              activeOpacity={0.85}
            >
              <View style={styles.emptyBankIcon}>
                <Feather name="plus" size={ms(18)} color={foodColors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.emptyBankTitle}>Add bank account</Text>
                <Text style={styles.emptyBankSub}>Required to receive your payout</Text>
              </View>
              <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
            </TouchableOpacity>
          ) : (
            banks.map((b) => {
              const active = b.id === selectedBankId;
              return (
                <TouchableOpacity
                  key={b.id}
                  style={[styles.bankCard, active && styles.bankCardActive]}
                  onPress={() => setSelectedBankId(b.id)}
                  activeOpacity={0.85}
                >
                  <View style={styles.bankIcon}>
                    <MaterialCommunityIcons name="bank-outline" size={ms(18)} color={foodColors.badgeBlue} />
                  </View>
                  <View style={styles.bankInfo}>
                    <Text style={styles.bankName} numberOfLines={1}>{b.bank_name}</Text>
                    <Text style={styles.bankSub} numberOfLines={1}>
                      {b.account_name} · {maskAccountNumber(b.account_number)}
                    </Text>
                  </View>
                  <View style={[styles.radio, active && styles.radioActive]}>
                    {active && <View style={styles.radioDot} />}
                  </View>
                </TouchableOpacity>
              );
            })
          )}

          {amountKobo > 0 && selectedBank && (
            <>
              <Text style={[styles.sectionLabel, styles.sectionSpacing]}>SUMMARY</Text>
              <View style={styles.card}>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Payout amount</Text>
                  <Text style={styles.summaryValue}>{formatNaira(amountKobo)}</Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Payout fee</Text>
                  <Text style={[styles.summaryValue, { color: foodColors.success }]}>Free</Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabelBold}>You'll receive</Text>
                  <Text style={styles.summaryValueBold}>{formatNaira(amountKobo)}</Text>
                </View>
              </View>
            </>
          )}

          <View style={styles.infoCard}>
            <Feather name="info" size={ms(16)} color={foodColors.badgeBlue} />
            <Text style={styles.infoText}>
              Payouts are reviewed and processed manually by Hemera within 24 hours on business days.
            </Text>
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + ms(14) }]}>
          <View style={styles.footerTotal}>
            <Text style={styles.footerLabel}>Withdrawing</Text>
            <Text style={styles.footerValue}>{formatNaira(amountKobo)}</Text>
          </View>
          <TouchableOpacity
            style={[styles.submitBtn, !canSubmit && styles.submitBtnDisabled]}
            onPress={submit}
            disabled={!canSubmit}
            activeOpacity={0.9}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text style={styles.submitBtnText}>Request payout</Text>
                <Feather name="arrow-right" size={ms(16)} color="#fff" />
              </>
            )}
          </TouchableOpacity>
        </View>

        <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
    padding: ms(20), overflow: 'hidden', marginBottom: ms(20),
  },
  heroGlow: {
    position: 'absolute', top: -ms(60), right: -ms(50),
    width: ms(200), height: ms(200), borderRadius: ms(100),
    backgroundColor: 'rgba(226,58,46,0.32)',
  },
  heroLabel: { fontSize: ms(10.5), letterSpacing: 0.8, fontFamily: fonts.poppins.bold, color: 'rgba(255,255,255,0.7)' },
  heroValue: { fontSize: ms(32), fontFamily: fonts.poppins.bold, color: '#fff', marginTop: ms(6), marginBottom: ms(14) },
  heroStats: { flexDirection: 'row', alignItems: 'center', gap: ms(8) },
  heroStat: { flex: 1 },
  heroStatLabel: { fontSize: ms(10), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.65)' },
  heroStatValue: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: '#fff', marginTop: ms(2) },
  heroDivider: { width: 1, height: ms(26), backgroundColor: 'rgba(255,255,255,0.16)' },

  sectionLabel: { fontSize: ms(10.5), letterSpacing: 0.6, fontFamily: fonts.poppins.bold, color: foodColors.textMuted, marginBottom: ms(8) },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: ms(22), marginBottom: ms(8) },
  sectionLink: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  sectionSpacing: { marginTop: ms(22) },

  card: {
    backgroundColor: foodColors.surface, borderRadius: ms(16),
    padding: ms(16), borderWidth: 1, borderColor: foodColors.border,
  },

  amountRow: {
    flexDirection: 'row', alignItems: 'baseline', gap: ms(6),
    borderBottomWidth: 1, borderBottomColor: foodColors.border,
    paddingBottom: ms(10),
  },
  currency: { fontSize: ms(22), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  amountInput: { flex: 1, fontSize: ms(30), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, padding: 0 },
  amountHint: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(8) },

  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: ms(8), marginTop: ms(14) },
  quickPill: {
    paddingHorizontal: ms(12), paddingVertical: ms(8),
    borderRadius: ms(12), borderWidth: 1.2, borderColor: foodColors.border,
  },
  quickPillActive: { borderColor: foodColors.primary, backgroundColor: foodColors.primaryLight },
  quickPillText: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  quickPillTextActive: { color: foodColors.primary },

  bankCard: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    padding: ms(14), borderWidth: 1.4, borderColor: foodColors.border,
    marginBottom: ms(8),
  },
  bankCardActive: { borderColor: foodColors.primary },
  bankIcon: {
    width: ms(36), height: ms(36), borderRadius: ms(10),
    backgroundColor: 'rgba(37,93,222,0.10)',
    alignItems: 'center', justifyContent: 'center',
  },
  bankInfo: { flex: 1, minWidth: 0 },
  bankName: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  bankSub: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  radio: {
    width: ms(22), height: ms(22), borderRadius: ms(11),
    borderWidth: 1.6, borderColor: foodColors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  radioActive: { borderColor: foodColors.primary },
  radioDot: { width: ms(12), height: ms(12), borderRadius: ms(6), backgroundColor: foodColors.primary },

  emptyBankCard: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    padding: ms(14), borderWidth: 1.4,
    borderStyle: 'dashed', borderColor: foodColors.primary,
  },
  emptyBankIcon: {
    width: ms(38), height: ms(38), borderRadius: ms(12),
    backgroundColor: foodColors.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },
  emptyBankTitle: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.primary },
  emptyBankSub: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(8) },
  summaryLabel: { fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  summaryValue: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  summaryLabelBold: { fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  summaryValueBold: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.primary },
  summaryDivider: { height: 1, backgroundColor: foodColors.border, marginVertical: ms(6) },

  infoCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: ms(10),
    backgroundColor: 'rgba(37,93,222,0.06)', borderRadius: ms(14),
    padding: ms(14), marginTop: ms(20),
  },
  infoText: { flex: 1, fontSize: ms(11.5), lineHeight: ms(16), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },

  footer: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    flexDirection: 'row', alignItems: 'center', gap: ms(14),
    backgroundColor: foodColors.surface, paddingHorizontal: ms(20), paddingTop: ms(14),
    borderTopWidth: 1, borderTopColor: foodColors.border,
  },
  footerTotal: { flexShrink: 0 },
  footerLabel: { fontSize: ms(10.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  footerValue: { fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(2) },
  submitBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8),
    backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26),
  },
  submitBtnDisabled: { opacity: 0.5 },
  submitBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
});
