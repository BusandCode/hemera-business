import { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Switch, TextInput, ActivityIndicator, Platform, KeyboardAvoidingView,
} from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../src/components/KeyboardAwareScrollView';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

type PinStatus = { loaded: boolean; hasPin: boolean; loginEnabled: boolean };

export default function SecurityScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, signOut } = useAuth();
  const email = session?.user.email ?? '';

  const [pin, setPin] = useState<PinStatus>({ loaded: false, hasPin: false, loginEnabled: false });
  const [pinBusy, setPinBusy] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const loadPin = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_pin_status');
    if (error) {
      setPin({ loaded: true, hasPin: false, loginEnabled: false });
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    const hasPin = row?.has_pin === true;
    setPin({ loaded: true, hasPin, loginEnabled: hasPin && row?.pin_login_enabled === true });
  }, []);

  useFocusEffect(useCallback(() => { loadPin(); }, [loadPin]));

  const canSavePassword =
    current.length > 0 && next.length >= 8 && next === confirm && !saving;

  const changePassword = async () => {
    if (!canSavePassword) return;
    setSaving(true);
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({ email, password: current });
      if (verifyError) {
        setDialog({
          tone: 'error',
          title: 'Unable to Change Password',
          message: "We couldn't change your password. Check your current password and try again.",
          primaryLabel: 'Okay',
        });
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({ password: next });
      if (updateError) {
        setDialog({
          tone: 'error',
          title: 'Unable to Change Password',
          message: "We couldn't change your password. Check your current password and try again.",
          primaryLabel: 'Okay',
        });
        return;
      }

      setCurrent(''); setNext(''); setConfirm('');
      setDialog({
        tone: 'success',
        title: 'Password Changed Successfully',
        message: 'Your password has been changed. Use your new password the next time you sign in.',
        primaryLabel: 'Okay',
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePinToggle = async (value: boolean) => {
    if (!pin.loaded || pinBusy) return;

    if (value && !pin.hasPin) {
      setDialog({
        tone: 'info',
        title: 'Create a PIN First',
        message: 'You need to create your 4-digit PIN before you can enable Login with PIN.',
        primaryLabel: 'Create PIN',
        onPrimary: () => router.push('/change-pin' as any),
        secondaryLabel: 'Not Now',
      });
      return;
    }

    const previous = pin.loginEnabled;
    setPinBusy(true);
    setPin((p) => ({ ...p, loginEnabled: value }));
    try {
      const { data, error } = await supabase.rpc('set_pin_login', { p_enabled: value });
      if (error) throw error;
      const status = Array.isArray(data) ? data[0] : data;
      if (status === 'pin_required') {
        setPin((p) => ({ ...p, loginEnabled: false, hasPin: false }));
      }
    } catch (e: any) {
      setPin((p) => ({ ...p, loginEnabled: previous }));
      setDialog({
        tone: 'error',
        title: 'Unable to update',
        message: e?.message ?? 'Please try again.',
        primaryLabel: 'Okay',
      });
    } finally {
      setPinBusy(false);
    }
  };

  const handleBiometric = (value: boolean) => {
    if (!value) return;
    setDialog({
      tone: 'info',
      title: 'Fingerprint & Face ID',
      message: 'Fingerprint and Face ID login are not available yet. You can continue to access your Hemera account with your PIN or password.',
      primaryLabel: 'Okay',
    });
  };

  const handleExtraSecurity = (value: boolean) => {
    if (!value) return;
    setDialog({
      tone: 'info',
      title: 'Extra Login Security',
      message: "This feature is not available yet. We'll let you know when you can enable it.",
      primaryLabel: 'Okay',
    });
  };

  const confirmSignOut = () => {
    setDialog({
      tone: 'confirm',
      title: 'Log Out?',
      message: "You'll need to sign in again to access your Hemera account on this device.",
      primaryLabel: 'Log Out',
      secondaryLabel: 'Cancel',
      onPrimary: () => { void signOut(); },
    });
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
        <StatusBar style="dark" />

        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
            <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Security</Text>
          <View style={styles.backBtn} />
        </View>

        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(40) }]} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionLabel}>LOGIN & PAYMENT ACCESS</Text>

          <View style={styles.group}>
            {/* Change password */}
            <View style={styles.formRow}>
              <View style={styles.formHeader}>
                <View style={styles.rowIcon}>
                  <Feather name="lock" size={ms(16)} color={foodColors.primary} />
                </View>
                <Text style={styles.formTitle}>Change password</Text>
              </View>

              <TextInput style={styles.input} value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" placeholder="Current password" placeholderTextColor={foodColors.textMuted} />
              <TextInput style={styles.input} value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" placeholder="New password (at least 8 chars)" placeholderTextColor={foodColors.textMuted} />
              <TextInput style={styles.input} value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" placeholder="Confirm new password" placeholderTextColor={foodColors.textMuted} />

              <TouchableOpacity style={[styles.primaryBtn, !canSavePassword && styles.disabled]} onPress={changePassword} disabled={!canSavePassword}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Update password</Text>}
              </TouchableOpacity>
            </View>

            <ActionRow
              icon="hash"
              title={pin.hasPin ? 'Change PIN' : 'Create PIN'}
              subtitle={pin.hasPin ? 'Change your 4-digit PIN' : 'Set a 4-digit PIN'}
              onPress={() => router.push('/change-pin' as any)}
              disabled={!pin.loaded}
            />

            <ToggleRow
              icon="key"
              title="Login with PIN"
              subtitle={
                !pin.loaded ? 'Checking…'
                : !pin.hasPin ? 'Create a PIN first to turn this on'
                : 'Use your PIN instead of your password to log in'
              }
              value={pin.loginEnabled}
              onValueChange={handlePinToggle}
              disabled={!pin.loaded || pinBusy}
            />

            <ToggleRow
              icon="smartphone"
              title="Fingerprint & Face ID"
              subtitle="Not available yet"
              value={false}
              onValueChange={handleBiometric}
            />

            <ToggleRow
              icon="shield"
              title="Extra Login Security"
              subtitle="Not available yet"
              value={false}
              onValueChange={handleExtraSecurity}
              last
            />
          </View>

          <Text style={[styles.sectionLabel, { marginTop: ms(28) }]}>SESSION</Text>
          <TouchableOpacity style={styles.actionRow} onPress={confirmSignOut} activeOpacity={0.8}>
            <View style={styles.rowIcon}>
              <Feather name="log-out" size={ms(16)} color={foodColors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Log out</Text>
              <Text style={styles.rowSub}>End this session on this device</Text>
            </View>
            <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
          </TouchableOpacity>
        </ScrollView>

        <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
      </View>
    </KeyboardAvoidingView>
  );
}

function ActionRow({
  icon, title, subtitle, onPress, disabled,
}: {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  subtitle?: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.actionRow, disabled && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
    >
      <View style={styles.rowIcon}>
        <Feather name={icon} size={ms(16)} color={foodColors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {!!subtitle && <Text style={styles.rowSub}>{subtitle}</Text>}
      </View>
      <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
    </TouchableOpacity>
  );
}

function ToggleRow({
  icon, title, subtitle, value, onValueChange, disabled, last,
}: {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  last?: boolean;
}) {
  return (
    <View style={[styles.toggleRow, last && { borderBottomWidth: 0 }]}>
      <View style={styles.rowIcon}>
        <Feather name={icon} size={ms(16)} color={foodColors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {!!subtitle && <Text style={styles.rowSub}>{subtitle}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: foodColors.border, true: foodColors.primary }}
        thumbColor="#fff"
      />
    </View>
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

  sectionLabel: { fontSize: ms(10.5), letterSpacing: 0.6, fontFamily: fonts.poppins.bold, color: foodColors.textMuted, marginBottom: ms(8) },
  group: { backgroundColor: foodColors.surface, borderRadius: ms(16), borderWidth: 1, borderColor: foodColors.border, paddingHorizontal: ms(14) },

  formRow: { paddingVertical: ms(14), borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)' },
  formHeader: { flexDirection: 'row', alignItems: 'center', gap: ms(12), marginBottom: ms(10) },
  formTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  input: {
    backgroundColor: foodColors.background, borderRadius: ms(12),
    paddingHorizontal: ms(14),
    paddingVertical: Platform.OS === 'ios' ? ms(12) : ms(9),
    fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary,
    marginBottom: ms(8),
  },
  primaryBtn: { backgroundColor: foodColors.primary, paddingVertical: ms(13), borderRadius: ms(22), alignItems: 'center', marginTop: ms(4) },
  primaryBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: '#fff' },
  disabled: { opacity: 0.5 },

  actionRow: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    paddingVertical: ms(13),
    borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)',
  },
  toggleRow: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    paddingVertical: ms(13),
    borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)',
  },
  rowIcon: { width: ms(34), height: ms(34), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.08)', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  rowSub: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
});
