import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator,
  Modal, Pressable, Image,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { BusinessHeader } from '../../src/components/BusinessHeader';
import { VendorDialog, type VendorDialogConfig } from '../../src/components/VendorDialog';
import { useAuth } from '../../src/context/AuthContext';
import { supabase } from '../../src/lib/supabase';
import { STATUS_LABEL, useVerification } from '../../src/lib/verification';
import {
  listMyBankAccounts,
  maskAccountNumber,
  deleteBankAccount,
  type BankAccount,
} from '../../src/lib/vendor';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor, signOut } = useAuth();
  const { data: verification } = useVerification();

  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);
  const [followers, setFollowers] = useState<number | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    try {
      // Customers who added the restaurant to their favourites (a number only).
      if (vendor.category !== 'ewash') {
        supabase.rpc('hemera_my_store_followers').then(({ data, error }: { data: unknown; error: unknown }) => {
          if (!error && typeof data === 'number') setFollowers(data);
        });
      }
      const rows = await listMyBankAccounts(vendor.id);
      setBanks(rows);
    } finally {
      setLoading(false);
    }
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const initial = (vendor?.business_name ?? 'H').trim().charAt(0).toUpperCase();

  const statusTone = (() => {
    const st = vendor?.status ?? 'pending';
    if (st === 'active') return { bg: 'rgba(52,199,89,0.14)', color: foodColors.success, label: 'ACTIVE' };
    if (st === 'suspended') return { bg: 'rgba(226,58,46,0.10)', color: foodColors.primary, label: 'SUSPENDED' };
    if (st === 'rejected') return { bg: 'rgba(226,58,46,0.10)', color: foodColors.primary, label: 'REJECTED' };
    return { bg: 'rgba(245,158,11,0.14)', color: '#B45309', label: 'PENDING' };
  })();

  const confirmRemove = (bank: BankAccount) => {
    setDialog({
      tone: 'confirm',
      title: 'Remove bank account?',
      message: `Remove ${bank.bank_name} ${maskAccountNumber(bank.account_number)}? You'll need to add another before you can receive payouts.`,
      primaryLabel: 'Remove',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        try {
          await deleteBankAccount(bank.id);
          await load();
        } catch (e: any) {
          setDialog({ tone: 'error', title: "Couldn't remove", message: e?.message ?? 'Please try again.' });
        }
      },
    });
  };

  const confirmSignOut = () => {
  setDialog({
    tone: 'confirm',
    message: 'Are you sure you want to log out of Hemera?',
    primaryLabel: 'Yes',
    secondaryLabel: 'No',
    hideIcon: true,
    onPrimary: async () => {
      setDialog(null);
      setLoggingOut(true);
      try { await signOut(); } finally { setLoggingOut(false); }
    },
  });
};

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      {/* Logging out: spinner over the screen until it's done */}
      <Modal visible={loggingOut} transparent animationType="fade" statusBarTranslucent>
        <View style={styles.signingOutBg}>
          <View style={styles.signingOutBox}>
            <ActivityIndicator size="large" color={foodColors.primary} />
            <Text style={styles.signingOutText}>Logging out…</Text>
          </View>
        </View>
      </Modal>
      <BusinessHeader />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(24) }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Logo + identity — the logo only appears above the card if it exists */}
        <View style={styles.identityCard}>
          <TouchableOpacity
            style={styles.logoWrap}
            onPress={() => vendor?.logo_url ? setViewerOpen(true) : null}
            activeOpacity={vendor?.logo_url ? 0.85 : 1}
          >
            {vendor?.logo_url ? (
              <Image source={{ uri: vendor.logo_url }} style={styles.logoImage} />
            ) : (
              <Text style={styles.logoInitial}>{initial}</Text>
            )}
          </TouchableOpacity>

          <View style={styles.identityInfo}>
            <Text style={styles.businessName} numberOfLines={1}>
              {vendor?.business_name ?? 'Your business'}
            </Text>
            <Text style={styles.businessCategory}>
              {vendor?.category === 'ewash' ? 'E-Wash · Laundry' : 'E-Chop · Food'}
            </Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: statusTone.bg }]}>
            <Text style={[styles.statusText, { color: statusTone.color }]}>{statusTone.label}</Text>
          </View>
        </View>

        {vendor && vendor.status !== 'active' && (
          <View style={styles.pendingApprovalCard}>
            <View style={styles.pendingApprovalIcon}>
              <Feather name="clock" size={ms(16)} color="#B45309" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.pendingApprovalTitle}>Waiting for approval</Text>
              <Text style={styles.pendingApprovalSub}>
                Hemera is reviewing your business. You'll be able to accept orders once you're approved.
              </Text>
            </View>
          </View>
        )}

        {/* Business details */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionLabel}>BUSINESS DETAILS</Text>
          {/* <TouchableOpacity onPress={() => router.push('/business-information' as any)} hitSlop={8}>
            <Text style={styles.sectionLink}>View all</Text>
          </TouchableOpacity> */}
        </View>
        <View style={styles.group}>
          <Row icon="briefcase" label="Business name" value={vendor?.business_name ?? '—'} />
          <Row icon="tag" label="Category" value={vendor?.category === 'ewash' ? 'E-Wash (Laundry)' : 'E-Chop (Food)'} />
          {vendor?.category !== 'ewash' && followers !== null && (
            <Row icon="heart" label="Followers" value={`${followers.toLocaleString()} customer${followers === 1 ? '' : 's'} added you to favourites`} />
          )}
          <Row icon="phone" label="Business phone" value={vendor?.business_phone?.trim() || 'Not set'} />
          <Row icon="mail" label="Business email" value={vendor?.business_email?.trim() || 'Not set'} />
          <Row icon="map-pin" label="Service address" value={vendor?.address?.trim() || 'Not set'} last />
        </View>

        {/* Location */}
        <Text style={styles.sectionLabel}>SERVICE LOCATION</Text>
        <View style={styles.group}>
          <Row icon="map" label="State" value={vendor?.state?.trim() || 'Not set'} />
          <Row icon="navigation" label="LGA" value={vendor?.lga?.trim() || 'Not set'} last />
        </View>

        {/* Payout bank account */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionLabel}>PAYOUT BANK ACCOUNT</Text>
          {banks.length > 0 && (
            <TouchableOpacity onPress={() => router.push('/add-bank-account' as any)} hitSlop={8}>
              <Text style={styles.sectionLink}>Change</Text>
            </TouchableOpacity>
          )}
        </View>

        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginVertical: ms(20) }} />
        ) : banks.length === 0 ? (
          <TouchableOpacity
            style={styles.addBankCard}
            onPress={() => router.push('/add-bank-account' as any)}
            activeOpacity={0.85}
          >
            <View style={styles.addBankIcon}>
              <Feather name="plus" size={ms(18)} color={foodColors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.addBankTitle}>Add bank account</Text>
              <Text style={styles.addBankSub}>Required for withdrawals</Text>
            </View>
            <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
          </TouchableOpacity>
        ) : (
          banks.map((b) => (
            <View key={b.id} style={styles.bankCard}>
              <View style={styles.bankIcon}>
                <MaterialCommunityIcons name="bank-outline" size={ms(18)} color={foodColors.badgeBlue} />
              </View>
              <View style={styles.bankInfo}>
                <Text style={styles.bankName} numberOfLines={1}>{b.bank_name}</Text>
                <Text style={styles.bankSub} numberOfLines={1}>
                  {b.account_name} · {maskAccountNumber(b.account_number)}
                </Text>
              </View>
              {b.is_default && (
                <View style={styles.defaultPill}>
                  <Text style={styles.defaultPillText}>DEFAULT</Text>
                </View>
              )}
              <TouchableOpacity onPress={() => confirmRemove(b)} hitSlop={10}>
                <Feather name="trash-2" size={ms(16)} color={foodColors.textMuted} />
              </TouchableOpacity>
            </View>
          ))
        )}

        {/* Thrud videos (E-Chop only) */}
        {vendor?.category !== 'ewash' && (
          <>
            <Text style={styles.sectionLabel}>THRUD</Text>
            <View style={styles.group}>
              <LinkRow icon="film" label="Thrud videos" onPress={() => router.push('/thrud-videos' as any)} last />
            </View>
          </>
        )}

        {/* E-Wash: customer reviews (E-Chop has them on the Store screen) */}
        {vendor?.category === 'ewash' && (
          <>
            <Text style={styles.sectionLabel}>REVIEWS</Text>
            <View style={styles.group}>
              <LinkRow icon="star" label="Customer reviews" onPress={() => router.push('/reviews' as any)} last />
            </View>
          </>
        )}

        {/* Verify Business */}
        <Text style={styles.sectionLabel}>VERIFY BUSINESS</Text>
        <View style={styles.group}>
          <LinkRow
            icon="shield"
            label="Verify Business"
            value={verification ? STATUS_LABEL[verification.status] : undefined}
            valueColor={
              verification?.status === 'approved' ? foodColors.success
                : verification?.status === 'rejected' ? foodColors.primary
                  : verification?.status === 'pending' ? '#B45309' : foodColors.textMuted
            }
            onPress={() => router.push('/verification' as any)}
            last
          />
        </View>

        {/* Account */}
        <Text style={styles.sectionLabel}>ACCOUNT</Text>
        <View style={styles.group}>
          <LinkRow icon="user" label="Personal information" onPress={() => router.push('/personal-information' as any)} />
          <LinkRow icon="lock" label="Security" onPress={() => router.push('/security' as any)} />
          <LinkRow icon="briefcase" label="Business information" onPress={() => router.push('/business-information' as any)} />
          <LinkRow icon="credit-card" label="Payment methods" onPress={() => router.push('/payment-methods' as any)} last />
        </View>

        {/* Support & legal */}
        <Text style={styles.sectionLabel}>SUPPORT & LEGAL</Text>
        <View style={styles.group}>
          <LinkRow icon="message-square" label="Live chat" onPress={() => router.push('/live-chat' as any)} />
          <LinkRow icon="message-circle" label="Contact support" onPress={() => router.push('/contact-support' as any)} />
          <LinkRow icon="file-text" label="Terms & Conditions" onPress={() => router.push('/terms-of-service' as any)} />
          <LinkRow icon="shield" label="Privacy Policy" onPress={() => router.push('/privacy-policy' as any)} />
          <LinkRow icon="bell" label="Notifications" onPress={() => router.push('/notification-settings' as any)} last />
        </View>

        <TouchableOpacity style={styles.signOut} onPress={confirmSignOut} activeOpacity={0.85}>
          <Feather name="log-out" size={ms(16)} color={foodColors.primary} />
          <Text style={styles.signOutText}>Sign out</Text>
        </TouchableOpacity>

        <Text style={styles.footerVersion}>Hemera Business · v1.0.0</Text>
      </ScrollView>

      <ImageViewer
        visible={viewerOpen}
        uri={vendor?.logo_url ?? null}
        onClose={() => setViewerOpen(false)}
      />

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

function Row({
  icon, label, value, last,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      <View style={styles.rowIcon}>
        <Feather name={icon} size={ms(14)} color={foodColors.primary} />
      </View>
      <View style={styles.rowInfo}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowValue} numberOfLines={2}>{value}</Text>
      </View>
    </View>
  );
}

function LinkRow({
  icon, label, onPress, last, value, valueColor,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  onPress: () => void;
  last?: boolean;
  value?: string;
  valueColor?: string;
}) {
  return (
    <TouchableOpacity
      style={[styles.row, last && styles.rowLast]}
      onPress={onPress}
      activeOpacity={0.75}
    >
      <View style={styles.rowIcon}>
        <Feather name={icon} size={ms(14)} color={foodColors.primary} />
      </View>
      <Text style={styles.linkLabel}>{label}</Text>
      {!!value && (
        <Text style={{ fontSize: ms(11.5), fontFamily: fonts.poppins.semiBold, color: valueColor ?? foodColors.textMuted, marginRight: ms(6) }}>
          {value}
        </Text>
      )}
      <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
    </TouchableOpacity>
  );
}

function ImageViewer({
  visible, uri, onClose,
}: { visible: boolean; uri: string | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.viewerBackdrop}>
        <TouchableOpacity
          style={[styles.viewerClose, { top: insets.top + ms(10) }]}
          onPress={onClose}
          hitSlop={12}
        >
          <Feather name="x" size={ms(22)} color="#fff" />
        </TouchableOpacity>

        {uri ? <Image source={{ uri }} style={styles.viewerImage} resizeMode="contain" /> : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  signingOutBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  signingOutBox: { backgroundColor: '#fff', borderRadius: 16, paddingVertical: 22, paddingHorizontal: 30, alignItems: 'center', gap: 12 },
  signingOutText: { fontFamily: fonts.poppins.semiBold, fontSize: 14, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  // Identity
  identityCard: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(18),
    padding: ms(14), borderWidth: 1, borderColor: foodColors.border,
  },
  logoWrap: {
    width: ms(52), height: ms(52), borderRadius: ms(16),
    backgroundColor: foodColors.primary,
    alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImage: { width: '100%', height: '100%' },
  logoInitial: { fontSize: ms(24), fontFamily: fonts.poppins.bold, color: '#fff' },
  identityInfo: { flex: 1, minWidth: 0 },
  businessName: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  businessCategory: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  statusPill: { paddingHorizontal: ms(10), paddingVertical: ms(5), borderRadius: ms(10) },
  statusText: { fontSize: ms(9.5), fontFamily: fonts.poppins.bold, letterSpacing: 0.5 },

  pendingApprovalCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: ms(12),
    backgroundColor: 'rgba(245,158,11,0.10)',
    borderRadius: ms(14), padding: ms(14),
    marginTop: ms(12),
    borderWidth: 1, borderColor: 'rgba(245,158,11,0.25)',
  },
  pendingApprovalIcon: {
    width: ms(32), height: ms(32), borderRadius: ms(10),
    backgroundColor: 'rgba(245,158,11,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  pendingApprovalTitle: {
    fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: '#B45309',
  },
  pendingApprovalSub: {
    fontSize: ms(11.5), lineHeight: ms(16),
    fontFamily: fonts.poppins.regular, color: '#8A5A00',
    marginTop: ms(2),
  },

  sectionLabel: {
    fontSize: ms(10.5), letterSpacing: 0.6,
    fontFamily: fonts.poppins.bold, color: foodColors.textMuted,
    marginTop: ms(22), marginBottom: ms(8),
  },
  sectionHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: ms(22), marginBottom: ms(8),
  },
  sectionLink: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },

  group: {
    backgroundColor: foodColors.surface, borderRadius: ms(16),
    paddingHorizontal: ms(14), borderWidth: 1, borderColor: foodColors.border,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    paddingVertical: ms(12),
    borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)',
  },
  rowLast: { borderBottomWidth: 0 },
  rowIcon: {
    width: ms(32), height: ms(32), borderRadius: ms(10),
    backgroundColor: 'rgba(226,58,46,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },
  rowInfo: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted },
  rowValue: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, marginTop: ms(2) },
  linkLabel: { flex: 1, fontSize: ms(13.5), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary },

  // Bank
  addBankCard: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    padding: ms(14), borderWidth: 1.4,
    borderStyle: 'dashed', borderColor: foodColors.primary,
  },
  addBankIcon: {
    width: ms(38), height: ms(38), borderRadius: ms(12),
    backgroundColor: foodColors.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },
  addBankTitle: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.primary },
  addBankSub: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  bankCard: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    padding: ms(14), borderWidth: 1, borderColor: foodColors.border,
    marginBottom: ms(8),
  },
  bankIcon: {
    width: ms(36), height: ms(36), borderRadius: ms(10),
    backgroundColor: 'rgba(37,93,222,0.10)',
    alignItems: 'center', justifyContent: 'center',
  },
  bankInfo: { flex: 1, minWidth: 0 },
  bankName: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  bankSub: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  defaultPill: { backgroundColor: 'rgba(52,199,89,0.14)', paddingHorizontal: ms(8), paddingVertical: ms(3), borderRadius: ms(8) },
  defaultPillText: { fontSize: ms(9), fontFamily: fonts.poppins.bold, color: foodColors.success, letterSpacing: 0.4 },

  // Sign out
  signOut: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8),
    paddingVertical: ms(16), marginTop: ms(24),
  },
  signOutText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.primary },
  footerVersion: {
    textAlign: 'center', fontSize: ms(11),
    fontFamily: fonts.poppins.regular, color: foodColors.textMuted,
    marginTop: ms(6),
  },

  // Image viewer
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerImage: { width: '100%', height: '100%' },
  viewerClose: {
    position: 'absolute',
    right: ms(20),
    width: ms(40),
    height: ms(40),
    borderRadius: ms(20),
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
});
