// Forgot password (Hemera Business). Two steps, all inside the app:
//   1) enter the email → Hemera emails a 6-digit code
//   2) enter the code + a new password → password changed, back to Sign In.
// The code comes from the "Reset password" email ({{ .Token }} in Supabase → Auth → Email Templates).
import { useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, ActivityIndicator,
} from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../../src/components/KeyboardAwareScrollView';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { supabase } from '../../src/lib/supabase';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD = 8;

async function emailKind(email: string): Promise<string | null | undefined> {
  try {
    const { data, error } = await supabase.rpc('hemera_email_kind', { p_email: email.trim().toLowerCase() });
    if (error) return undefined;
    return typeof data === 'string' ? data : null;
  } catch {
    return undefined;
  }
}

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ email?: string }>();

  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [done, setDone] = useState(false);

  const cleanEmail = email.trim().toLowerCase();

  const sendCode = async () => {
    if (busy) return;
    if (!EMAIL_RE.test(cleanEmail)) { setError('Enter a valid email address.'); return; }
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const kind = await emailKind(cleanEmail);
      if (kind === null) { setError('No Hemera Business account uses this email.'); return; }
      if (kind === 'customer') { setError('This email is used on the Hemera customer app, not Hemera Business.'); return; }
      const { error: err } = await supabase.auth.resetPasswordForEmail(cleanEmail);
      if (err) {
        const m = (err.message ?? '').toLowerCase();
        setError(m.includes('rate') || m.includes('seconds')
          ? 'Please wait a minute before asking for another code.'
          : err.message || 'Could not send the code. Try again.');
        return;
      }
      setStep('code');
      setInfo(`We sent a 6-digit code to ${cleanEmail}. Check your inbox (and spam).`);
    } catch {
      setError('No internet connection. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    if (busy) return;
    const token = code.replace(/\D/g, '');
    if (token.length < 6) { setError('Enter the 6-digit code from the email.'); return; }
    if (password.length < MIN_PASSWORD) { setError(`Your new password must be at least ${MIN_PASSWORD} characters.`); return; }
    if (password !== confirm) { setError('The passwords do not match.'); return; }
    setBusy(true);
    setError('');
    try {
      const { error: vErr } = await supabase.auth.verifyOtp({ email: cleanEmail, token, type: 'recovery' });
      if (vErr) {
        const m = (vErr.message ?? '').toLowerCase();
        setError(m.includes('expired') || m.includes('invalid')
          ? 'This code is wrong or has expired. Check the email or send a new code.'
          : vErr.message || 'Could not check the code. Try again.');
        return;
      }
      const { error: uErr } = await supabase.auth.updateUser({ password });
      if (uErr) {
        const m = (uErr.message ?? '').toLowerCase();
        setError((uErr as any).code === 'same_password' || m.includes('different')
          ? 'Your new password must be different from your old one.'
          : uErr.message || 'Could not change the password. Try again.');
        return;
      }
      // Sign in again with the new password.
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      setDone(true);
    } catch {
      setError('No internet connection. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <View style={[styles.container, styles.doneWrap, { paddingTop: insets.top + ms(80) }]}>
        <StatusBar style="dark" />
        <View style={styles.doneIcon}><Feather name="check" size={ms(30)} color="#fff" /></View>
        <Text style={styles.title}>Password changed</Text>
        <Text style={[styles.subtitle, { textAlign: 'center' }]}>Sign in with your new password.</Text>
        <TouchableOpacity style={[styles.submit, { alignSelf: 'stretch' }]} activeOpacity={0.85}
          onPress={() => router.replace('/(auth)/sign-in' as any)}>
          <Text style={styles.submitText}>Back to Sign In</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior="padding">
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + ms(24), paddingBottom: insets.bottom + ms(40) }]}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity style={styles.back} onPress={() => (step === 'code' ? (setStep('email'), setError(''), setInfo('')) : router.replace('/(auth)/sign-in' as any))}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Feather name="arrow-left" size={ms(20)} color={foodColors.textPrimary} />
        </TouchableOpacity>

        <Text style={styles.title}>Forgot password</Text>
        <Text style={styles.subtitle}>
          {step === 'email'
            ? 'Enter the email of your Hemera Business account. We’ll send you a code to set a new password.'
            : 'Enter the code from the email and choose a new password.'}
        </Text>

        <Text style={styles.label}>Email Address</Text>
        <View style={[styles.inputWrap, step === 'code' && { opacity: 0.6 }]}>
          <Feather name="mail" size={ms(16)} color={foodColors.textMuted} />
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="you@business.com"
            placeholderTextColor={foodColors.textMuted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={step === 'email' && !busy}
          />
        </View>

        {step === 'code' && (
          <>
            <Text style={styles.label}>6-digit code</Text>
            <View style={styles.inputWrap}>
              <Feather name="hash" size={ms(16)} color={foodColors.textMuted} />
              <TextInput
                style={[styles.input, styles.codeInput]}
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                placeholderTextColor={foodColors.textMuted}
                keyboardType="number-pad"
                maxLength={6}
                editable={!busy}
              />
            </View>

            <Text style={styles.label}>New password</Text>
            <View style={styles.inputWrap}>
              <Feather name="lock" size={ms(16)} color={foodColors.textMuted} />
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder={`At least ${MIN_PASSWORD} characters`}
                placeholderTextColor={foodColors.textMuted}
                secureTextEntry={!showPass}
                autoCapitalize="none"
                editable={!busy}
              />
              <TouchableOpacity onPress={() => setShowPass((s) => !s)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Feather name={showPass ? 'eye-off' : 'eye'} size={ms(16)} color={foodColors.textMuted} />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Confirm new password</Text>
            <View style={styles.inputWrap}>
              <Feather name="lock" size={ms(16)} color={foodColors.textMuted} />
              <TextInput
                style={styles.input}
                value={confirm}
                onChangeText={setConfirm}
                placeholder="Type it again"
                placeholderTextColor={foodColors.textMuted}
                secureTextEntry={!showPass}
                autoCapitalize="none"
                editable={!busy}
              />
            </View>
          </>
        )}

        {info && !error ? (
          <View style={styles.infoBox}>
            <Feather name="mail" size={ms(14)} color={foodColors.primary} />
            <Text style={styles.infoText}>{info}</Text>
          </View>
        ) : null}
        {error ? (
          <View style={styles.errorBox}>
            <Feather name="alert-circle" size={ms(14)} color="#FF3B30" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={[styles.submit, busy && styles.submitDisabled]}
          onPress={step === 'email' ? sendCode : resetPassword}
          disabled={busy}
          activeOpacity={0.85}
        >
          {busy ? <ActivityIndicator color="#fff" /> : (
            <Text style={styles.submitText}>{step === 'email' ? 'Send code' : 'Change password'}</Text>
          )}
        </TouchableOpacity>

        {step === 'code' && (
          <TouchableOpacity style={styles.resend} onPress={sendCode} disabled={busy}>
            <Feather name="refresh-cw" size={ms(12)} color={foodColors.textMuted} />
            <Text style={styles.resendText}>Send a new code</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  content: { paddingHorizontal: ms(24) },
  back: { width: ms(36), height: ms(36), justifyContent: 'center', marginBottom: ms(18) },

  title: { fontSize: ms(26), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, lineHeight: ms(32), marginBottom: ms(6) },
  subtitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, lineHeight: ms(19), marginBottom: ms(18) },

  label: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary, marginBottom: ms(6), marginTop: ms(14) },
  inputWrap: {
    flexDirection: 'row', alignItems: 'center', gap: ms(10),
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(14), paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(6),
    borderWidth: 1, borderColor: foodColors.border,
  },
  input: { flex: 1, fontSize: ms(14), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, padding: 0, minWidth: 0 },
  codeInput: { letterSpacing: 6, fontFamily: fonts.poppins.semiBold },

  infoBox: {
    flexDirection: 'row', alignItems: 'center', gap: ms(6),
    backgroundColor: 'rgba(226,58,46,0.06)', borderRadius: ms(10),
    paddingVertical: ms(10), paddingHorizontal: ms(12), marginTop: ms(14),
  },
  infoText: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary, flexShrink: 1 },
  errorBox: {
    flexDirection: 'row', alignItems: 'center', gap: ms(6),
    backgroundColor: 'rgba(255,59,48,0.08)', borderRadius: ms(10),
    paddingVertical: ms(10), paddingHorizontal: ms(12), marginTop: ms(14),
  },
  errorText: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: '#FF3B30', flexShrink: 1 },

  submit: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: foodColors.primary, paddingVertical: ms(16),
    borderRadius: ms(26), marginTop: ms(24),
  },
  submitDisabled: { opacity: 0.6 },
  submitText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },

  resend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(6), paddingVertical: ms(16) },
  resendText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted },

  doneWrap: { alignItems: 'center', paddingHorizontal: ms(24) },
  doneIcon: { width: ms(64), height: ms(64), borderRadius: ms(32), backgroundColor: '#22C55E', alignItems: 'center', justifyContent: 'center', marginBottom: ms(18) },
});
