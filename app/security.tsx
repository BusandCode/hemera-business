import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity,
  TextInput, ActivityIndicator, Platform, KeyboardAvoidingView,
} from 'react-native';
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

type PinStatus = { loaded: boolean; hasPin: boolean };

export default function SecurityScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, signOut } = useAuth();
  const email = session?.user.email ?? '';

  const [pin, setPin] = useState<PinStatus>({ loaded: false, hasPin: false });
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  // Read PIN status from the same RPC the customer app uses.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const { data, error } = await supabase.rpc('get_pin_status');
        if (!active) return;
        if (error) {
          console.log('[security] get_pin_status error', error.message);
          setPin({ loaded: true, hasPin: false });
          return;
        }
        const row = Array.isArray(data) ? data[0] : data;
        setPin({ loaded: true, hasPin: row?.has_pin === true });
      })();
      return () => { active = false; };
    }, [])
  );

  const canSave = current.length > 0 && next.length >= 8 && next === confirm && !saving;

  const changePassword = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({ email, password: current });
      if (verifyError) throw new Error('Current password is incorrect.');

      const { error: updateError } = await supabase.auth.updateUser({ password: next });
      if (updateError) throw updateError;

      setDialog({ tone: 'success', title: 'Password updated', message: 'Use your new password next time you sign in.' });
      setCurrent(''); setNext(''); setConfirm('');
    } catch (e: any) {
      setDialog({ tone: 'error', title: "Couldn't update", message: e?.message ?? 'Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const confirmSignOut = () => {
    setDialog({
      tone: 'confirm',
      title: 'Sign out?',
      message: 'You will need to sign in again to continue.',
      primaryLabel: 'Sign out',
      secondaryLabel: 'Cancel',
      onPrimary: () => { void signOut(); },
    });
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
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
          <Text style={styles.sectionLabel}>CHANGE PASSWORD</Text>

          <Text style={styles.label}>Current password</Text>
          <TextInput style={styles.input} value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" placeholder="Your current password" placeholderTextColor={foodColors.textMuted} />

          <Text style={styles.label}>New password</Text>
          <TextInput style={styles.input} value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" placeholder="At least 8 characters" placeholderTextColor={foodColors.textMuted} />

          <Text style={styles.label}>Confirm new password</Text>
          <TextInput style={styles.input} value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" placeholder="Re-enter new password" placeholderTextColor={foodColors.textMuted} />

          <TouchableOpacity style={[styles.primaryBtn, !canSave && styles.disabled]} onPress={changePassword} disabled={!canSave} activeOpacity={0.9}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Update password</Text>}
          </TouchableOpacity>

          <Text style={[styles.sectionLabel, { marginTop: ms(28) }]}>PIN</Text>

          <TouchableOpacity
            style={styles.rowCard}
            onPress={() => router.push('/change-pin' as any)}
            activeOpacity={0.85}
            disabled={!pin.loaded}
          >
            <View style={styles.rowIcon}>
              <Feather name="hash" size={ms(16)} color={foodColors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{pin.hasPin ? 'Change PIN' : 'Create PIN'}</Text>
              <Text style={styles.rowSub}>
                {pin.hasPin
                  ? 'Use your PIN to confirm payments'
                  : 'Set a 4-digit PIN for payments'}
              </Text>
            </View>
            <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
          </TouchableOpacity>

          <Text style={[styles.sectionLabel, { marginTop: ms(28) }]}>SESSION</Text>

          <TouchableOpacity style={styles.rowCard} onPress={confirmSignOut} activeOpacity={0.85}>
            <View style={styles.rowIcon}>
              <Feather name="log-out" size={ms(16)} color={foodColors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Sign out</Text>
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },
  sectionLabel: { fontSize: ms(10.5), letterSpacing: 0.6, fontFamily: fonts.poppins.bold, color: foodColors.textMuted, marginBottom: ms(8) },
  label: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary, marginBottom: ms(6), marginTop: ms(12) },
  input: {
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(14),
    paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(10),
    fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary,
    borderWidth: 1, borderColor: foodColors.border,
  },
  primaryBtn: { backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center', marginTop: ms(22) },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  disabled: { opacity: 0.5 },
  rowCard: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    padding: ms(14), borderWidth: 1, borderColor: foodColors.border,
  },
  rowIcon: { width: ms(36), height: ms(36), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.10)', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  rowSub: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
});
