import { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform, Modal, FlatList,
} from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../src/components/KeyboardAwareScrollView';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';
import { addBankAccount } from '../src/lib/vendor';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

const ACCOUNT_NUMBER_LENGTH = 10;

type Bank = { name: string; code: string };

export default function AddBankAccountScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();

  const [banks, setBanks] = useState<Bank[]>([]);
  const [banksLoading, setBanksLoading] = useState(true);
  const [banksError, setBanksError] = useState<string | null>(null);

  const [bank, setBank] = useState<Bank | null>(null);
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [nameVerified, setNameVerified] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const resolveRequestId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setBanksLoading(true);
      setBanksError(null);
      const { data, error } = await supabase
        .from('banks')
        .select('code, name')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true });

      if (cancelled) return;
      if (error) setBanksError(error.message);
      else if (data) setBanks(data as Bank[]);
      setBanksLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  const filteredBanks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? banks.filter((b) => b.name.toLowerCase().includes(q)) : banks;
  }, [search, banks]);

  // Optional auto-resolve of account name via edge function.
  useEffect(() => {
    const requestId = ++resolveRequestId.current;

    if (!bank || accountNumber.length !== ACCOUNT_NUMBER_LENGTH) {
      if (nameVerified) { setAccountName(''); setNameVerified(false); }
      setResolving(false);
      return;
    }

    setResolving(true);

    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('resolve-bank-account', {
          body: { account_number: accountNumber, bank_code: bank.code },
        });
        if (requestId !== resolveRequestId.current) return;
        if (!error && data?.account_name) {
          setAccountName(String(data.account_name));
          setNameVerified(true);
        } else {
          setNameVerified(false);
        }
      } catch {
        if (requestId === resolveRequestId.current) setNameVerified(false);
      } finally {
        if (requestId === resolveRequestId.current) setResolving(false);
      }
    })();
  }, [bank, accountNumber]);

  const canSave =
    !!vendor &&
    !!bank &&
    accountNumber.length === ACCOUNT_NUMBER_LENGTH &&
    accountName.trim().length >= 3 &&
    !resolving &&
    !saving;

  const handleSave = async () => {
    if (!vendor || !bank || !canSave) return;
    setSaving(true);
    console.log('[bank] add →', { vendor_id: vendor.id, bank_code: bank.code });
    try {
      await addBankAccount({
        vendorId: vendor.id,
        bankName: bank.name,
        bankCode: bank.code,
        accountName: accountName.trim(),
        accountNumber,
      });
      console.log('[bank] add ← success');
      router.back();
    } catch (e: any) {
      console.log('[bank] add ← error', e?.message);
      setDialog({ tone: 'error', title: "Couldn't save account", message: e?.message ?? 'Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
        <StatusBar style="dark" />

        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
            <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Add bank account</Text>
          <View style={styles.backBtn} />
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(120) }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.fieldLabel}>Bank</Text>
          <TouchableOpacity
            style={styles.selectRow}
            activeOpacity={0.85}
            onPress={() => setPickerOpen(true)}
          >
            <Text style={[styles.selectText, !bank && styles.placeholder]}>
              {bank ? bank.name : 'Select your bank'}
            </Text>
            <Feather name="chevron-down" size={ms(18)} color={foodColors.textMuted} />
          </TouchableOpacity>

          <Text style={[styles.fieldLabel, styles.fieldSpacing]}>Account number</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={accountNumber}
              onChangeText={(t) => setAccountNumber(t.replace(/[^0-9]/g, '').slice(0, ACCOUNT_NUMBER_LENGTH))}
              keyboardType="number-pad"
              placeholder="0123456789"
              placeholderTextColor={foodColors.textMuted}
              maxLength={ACCOUNT_NUMBER_LENGTH}
            />
            {resolving ? <ActivityIndicator size="small" color={foodColors.primary} /> : null}
          </View>
          <Text style={styles.hint}>
            {accountNumber.length}/{ACCOUNT_NUMBER_LENGTH} digits
          </Text>

          <Text style={[styles.fieldLabel, styles.fieldSpacing]}>Account name</Text>
          <View style={[styles.inputRow, nameVerified && styles.inputRowVerified]}>
            <TextInput
              style={styles.input}
              value={accountName}
              onChangeText={setAccountName}
              editable={!nameVerified && !resolving}
              autoCapitalize="characters"
              placeholder={resolving ? 'Looking up account name…' : 'Name on the account'}
              placeholderTextColor={foodColors.textMuted}
            />
            {nameVerified ? <Feather name="check-circle" size={ms(18)} color={foodColors.success} /> : null}
          </View>

          <View style={styles.infoCard}>
            <Feather name="info" size={ms(16)} color={foodColors.badgeBlue} />
            <Text style={styles.infoText}>
              The account name should match the name on your business profile, otherwise payouts may be delayed or rejected.
            </Text>
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + ms(14) }]}>
          <TouchableOpacity
            style={[styles.continueBtn, !canSave && styles.continueBtnDisabled]}
            onPress={handleSave}
            disabled={!canSave}
            activeOpacity={0.9}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text style={styles.continueBtnText}>Save bank account</Text>
                <Feather name="check" size={ms(16)} color="#fff" />
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <Modal visible={pickerOpen} animationType="slide" transparent onRequestClose={() => setPickerOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 12 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select bank</Text>
              <TouchableOpacity onPress={() => setPickerOpen(false)} hitSlop={10}>
                <Feather name="x" size={ms(20)} color={foodColors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={styles.searchRow}>
              <Feather name="search" size={ms(16)} color={foodColors.textMuted} />
              <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder="Search banks"
                placeholderTextColor={foodColors.textMuted}
                autoCorrect={false}
              />
            </View>

            {banksLoading ? (
              <ActivityIndicator style={{ paddingVertical: 24 }} color={foodColors.primary} />
            ) : banksError ? (
              <Text style={styles.emptyText}>Couldn't load banks. Please try again.</Text>
            ) : (
              <FlatList
                data={filteredBanks}
                keyExtractor={(item) => item.code}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={<Text style={styles.emptyText}>No banks match your search.</Text>}
                renderItem={({ item }) => {
                  const selected = bank?.code === item.code;
                  return (
                    <TouchableOpacity
                      style={styles.bankOption}
                      activeOpacity={0.8}
                      onPress={() => {
                        setBank(item);
                        setPickerOpen(false);
                        setSearch('');
                      }}
                    >
                      <Text style={[styles.bankOptionText, selected && styles.bankOptionSelected]}>
                        {item.name}
                      </Text>
                      {selected ? <Feather name="check" size={ms(18)} color={foodColors.primary} /> : null}
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </View>
        </View>
      </Modal>

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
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

  fieldLabel: { fontSize: ms(12.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginBottom: ms(8) },
  fieldSpacing: { marginTop: ms(20) },

  selectRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: foodColors.surface, borderWidth: 1.4, borderColor: foodColors.border,
    borderRadius: ms(14), paddingHorizontal: ms(14), paddingVertical: ms(14),
  },
  selectText: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  placeholder: { color: foodColors.textMuted, fontFamily: fonts.poppins.regular },

  inputRow: {
    flexDirection: 'row', alignItems: 'center', gap: ms(8),
    backgroundColor: foodColors.surface, borderWidth: 1.4, borderColor: foodColors.border,
    borderRadius: ms(14), paddingHorizontal: ms(14), paddingVertical: ms(12),
  },
  inputRowVerified: { borderColor: foodColors.success },
  input: { flex: 1, fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, padding: 0 },
  hint: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: ms(6) },

  infoCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: ms(10),
    backgroundColor: 'rgba(37,93,222,0.06)', borderRadius: ms(14),
    padding: ms(14), marginTop: ms(24),
  },
  infoText: { flex: 1, fontSize: ms(11.5), lineHeight: ms(16), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },

  footer: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: foodColors.surface, paddingHorizontal: ms(20), paddingTop: ms(14),
    borderTopWidth: 1, borderTopColor: foodColors.border,
  },
  continueBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8),
    backgroundColor: foodColors.primary, paddingVertical: ms(16), borderRadius: ms(26),
  },
  continueBtnDisabled: { opacity: 0.5 },
  continueBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: foodColors.background, borderTopLeftRadius: ms(24), borderTopRightRadius: ms(24),
    paddingHorizontal: ms(20), paddingTop: ms(18), maxHeight: '80%',
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(14) },
  modalTitle: { fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: ms(8),
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(12), paddingVertical: ms(10), marginBottom: ms(8),
  },
  searchInput: { flex: 1, fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, padding: 0 },
  bankOption: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: ms(14), borderBottomWidth: 1, borderBottomColor: foodColors.border,
  },
  bankOptionText: { fontSize: ms(14), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary },
  bankOptionSelected: { fontFamily: fonts.poppins.bold, color: foodColors.primary },
  emptyText: { textAlign: 'center', paddingVertical: ms(24), fontSize: ms(13), fontFamily: fonts.poppins.regular, color: foodColors.textMuted },
});
