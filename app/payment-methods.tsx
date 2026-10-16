import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import {
  listMyBankAccounts,
  deleteBankAccount,
  maskAccountNumber,
  type BankAccount,
} from '../src/lib/vendor';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

const CARD_RED = '#E4342D';

export default function PaymentMethodsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();

  const [account, setAccount] = useState<BankAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [removing, setRemoving] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    try {
      const rows = await listMyBankAccounts(vendor.id);
      const def = rows.find((b) => b.is_default) ?? rows[0] ?? null;
      setAccount(def);
    } finally {
      setLoading(false);
    }
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const confirmRemove = () => {
    if (!account) return;
    setDialog({
      tone: 'confirm',
      title: 'Remove bank account?',
      message: 'You will need to add a new bank account before you can receive payouts.',
      primaryLabel: 'Remove',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setRemoving(true);
        try {
          await deleteBankAccount(account.id);
          await load();
        } catch (e: any) {
          setDialog({ tone: 'error', title: "Couldn't remove", message: e?.message ?? 'Please try again.' });
        } finally {
          setRemoving(false);
        }
      },
    });
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <StatusBar style="dark" />

      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Payment methods</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(140) }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.hint}>
          One bank account on file. This is where your payouts are sent. Change it any time.
        </Text>

        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(30) }} />
        ) : account ? (
          <View style={styles.list}>
            <View style={[styles.cardTile, { backgroundColor: CARD_RED }]}>
              <View style={styles.cardTopRow}>
                <MaterialCommunityIcons name="bank-outline" size={ms(26)} color="rgba(255,255,255,0.9)" />
                <View style={styles.defaultPill}>
                  <Text style={styles.defaultPillText}>Default</Text>
                </View>
              </View>

              <Text style={styles.bankName}>{account.bank_name}</Text>

              <View style={styles.cardBottomRow}>
                <View style={styles.metaBlock}>
                  <Text style={styles.cardMetaLabel}>Account name</Text>
                  <Text style={styles.cardMetaValue} numberOfLines={1}>{account.account_name}</Text>
                </View>
                <View style={styles.metaBlockRight}>
                  <Text style={styles.cardMetaLabel}>Account number</Text>
                  <Text style={styles.cardMetaValue}>{account.account_number}</Text>
                </View>
              </View>
            </View>

            <View style={styles.actionsGroup}>
              <TouchableOpacity
                style={styles.actionsRow}
                onPress={() => router.push('/add-bank-account' as any)}
                activeOpacity={0.8}
              >
                <View style={styles.actionIcon}>
                  <Feather name="refresh-cw" size={ms(15)} color={foodColors.badgeBlue} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.actionTitle}>Change bank account</Text>
                  <Text style={styles.actionSub}>Use a different bank or account number</Text>
                </View>
                <Feather name="chevron-right" size={ms(16)} color={foodColors.textMuted} />
              </TouchableOpacity>

              <View style={styles.divider} />

              <TouchableOpacity
                style={styles.actionsRow}
                onPress={confirmRemove}
                activeOpacity={0.8}
                disabled={removing}
              >
                <View style={[styles.actionIcon, { backgroundColor: 'rgba(255,59,48,0.10)' }]}>
                  {removing ? (
                    <ActivityIndicator size="small" color="#FF3B30" />
                  ) : (
                    <Feather name="trash-2" size={ms(15)} color="#FF3B30" />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionTitle, { color: '#FF3B30' }]}>Remove bank account</Text>
                  <Text style={styles.actionSub}>You'll need to add another before your next payout</Text>
                </View>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <MaterialCommunityIcons name="bank-outline" size={ms(24)} color={foodColors.primary} />
            </View>
            <Text style={styles.emptyTitle}>No bank account yet</Text>
            <Text style={styles.emptySub}>
              Add the bank account where you want to receive payouts from Hemera.
            </Text>
            <TouchableOpacity
              style={styles.emptyBtn}
              onPress={() => router.push('/add-bank-account' as any)}
              activeOpacity={0.85}
            >
              <Feather name="plus" size={ms(15)} color="#fff" />
              <Text style={styles.emptyBtnText}>Add bank account</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {account && (
        <View style={[styles.footer, { paddingBottom: insets.bottom + ms(14) }]}>
          <TouchableOpacity
            style={styles.addButton}
            activeOpacity={0.85}
            onPress={() => router.push('/add-bank-account' as any)}
          >
            <Feather name="plus" size={ms(17)} color="#fff" />
            <Text style={styles.addButtonText}>Change bank account</Text>
          </TouchableOpacity>
        </View>
      )}

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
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

  hint: {
    fontSize: ms(12),
    fontFamily: fonts.poppins.regular,
    color: foodColors.textSecondary,
    lineHeight: ms(17),
    marginBottom: ms(18),
  },

  list: { gap: ms(14) },
  cardTile: {
    borderRadius: ms(18),
    padding: ms(18),
    minHeight: ms(150),
    justifyContent: 'space-between',
  },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  defaultPill: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: ms(10), paddingVertical: ms(4), borderRadius: ms(10),
  },
  defaultPillText: { fontSize: ms(10), fontFamily: fonts.poppins.bold, color: '#fff' },
  bankName: { fontSize: ms(18), fontFamily: fonts.poppins.bold, color: '#fff', marginTop: ms(18) },
  cardBottomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: ms(12), marginTop: ms(14) },
  metaBlock: { flex: 1 },
  metaBlockRight: { alignItems: 'flex-end' },
  cardMetaLabel: { fontSize: ms(9), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)', marginBottom: ms(2) },
  cardMetaValue: { fontSize: ms(12), fontFamily: fonts.poppins.bold, color: '#fff' },

  actionsGroup: { backgroundColor: foodColors.surface, borderRadius: ms(14), overflow: 'hidden' },
  actionsRow: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    paddingHorizontal: ms(14), paddingVertical: ms(14),
  },
  actionIcon: {
    width: ms(34), height: ms(34), borderRadius: ms(10),
    backgroundColor: 'rgba(37,93,222,0.10)',
    alignItems: 'center', justifyContent: 'center',
  },
  actionTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  actionSub: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  divider: { height: 1, backgroundColor: 'rgba(0,0,0,0.04)' },

  emptyCard: {
    alignItems: 'center',
    backgroundColor: foodColors.surface, borderRadius: ms(18),
    padding: ms(28), borderWidth: 1, borderColor: foodColors.border,
  },
  emptyIcon: {
    width: ms(56), height: ms(56), borderRadius: ms(18),
    backgroundColor: foodColors.primaryLight,
    alignItems: 'center', justifyContent: 'center', marginBottom: ms(14),
  },
  emptyTitle: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  emptySub: {
    fontSize: ms(12), lineHeight: ms(18), fontFamily: fonts.poppins.regular,
    color: foodColors.textSecondary, textAlign: 'center', marginTop: ms(6), marginBottom: ms(18),
  },
  emptyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: ms(8),
    backgroundColor: foodColors.primary, paddingHorizontal: ms(20), paddingVertical: ms(13),
    borderRadius: ms(24),
  },
  emptyBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: '#fff' },

  footer: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: foodColors.surface, paddingHorizontal: ms(20), paddingTop: ms(14),
    borderTopWidth: 1, borderTopColor: foodColors.border,
  },
  addButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8),
    backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26),
  },
  addButtonText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
});
