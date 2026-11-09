import { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, ActivityIndicator, Keyboard,
} from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../../src/components/KeyboardAwareScrollView';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { useAuth } from '../../src/context/AuthContext';
import { supabase } from '../../src/lib/supabase';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PINNED_FOOTER_SPACE = ms(64);

/** 'partner', 'customer', null (no account) — or undefined when it can't be checked. */
async function emailKind(email: string): Promise<string | null | undefined> {
  try {
    const { data, error } = await supabase.rpc('hemera_email_kind', { p_email: email.trim().toLowerCase() });
    if (error) return undefined;
    return typeof data === 'string' ? data : null;
  } catch {
    return undefined;
  }
}

export default function SignInScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signIn } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const handleSubmit = async () => {
    if (busy) return;
    if (!EMAIL_RE.test(email.trim())) { setError('Enter a valid email address.'); return; }
    if (!password.trim()) { setError('Enter your password.'); return; }

    setBusy(true);
    setError('');
    try {
      await signIn(email.trim(), password);
      router.replace('/(tabs)' as any);
    } catch (e: any) {
      const msg = (e?.message ?? '').toLowerCase();
      if (msg.includes('invalid login')) {
        const kind = await emailKind(email);
        if (kind === null) setError('Account does not exist. Check the email, or register your business.');
        else if (kind === 'customer') setError('This email is used on the Hemera customer app, not Hemera Business. Register your business with a different email.');
        else if (kind === 'partner') setError('Incorrect password. Try again.');
        else setError('Email or password is incorrect.');
      }
      else if (msg.includes('not confirmed')) setError('Verify your email first. Check your inbox.');
      else if (msg.includes('network')) setError('No internet connection. Try again.');
      else setError(e?.message || 'Could not sign in. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + ms(60), paddingBottom: insets.bottom + ms(40) + PINNED_FOOTER_SPACE },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandRow}>
            <View style={styles.logoDot} />
            <Text style={styles.brand}>HEMERA BUSINESS</Text>
          </View>

          <Text style={styles.title}>Welcome back</Text>
          <Text style={styles.subtitle}>Sign in to manage your store, orders and earnings.</Text>

          <Text style={styles.label}>Email Address</Text>
          <View style={styles.inputWrap}>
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
            />
          </View>

          <Text style={styles.label}>Password</Text>
          <View style={styles.inputWrap}>
            <Feather name="lock" size={ms(16)} color={foodColors.textMuted} />
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Your password"
              placeholderTextColor={foodColors.textMuted}
              secureTextEntry={!showPass}
              autoCapitalize="none"
            />
            <TouchableOpacity onPress={() => setShowPass((s) => !s)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Feather name={showPass ? 'eye-off' : 'eye'} size={ms(16)} color={foodColors.textMuted} />
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Feather name="alert-circle" size={ms(14)} color="#FF3B30" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.submit, busy && styles.submitDisabled]}
            onPress={handleSubmit}
            disabled={busy}
            activeOpacity={0.85}
          >
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Sign In</Text>}
          </TouchableOpacity>

          <TouchableOpacity style={styles.switchLink} onPress={() => router.replace('/(auth)/register' as any)}>
            <Text style={styles.switchText}>New to Hemera Business? Create an account</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      {!keyboardVisible && (
        <View style={[styles.footerPinned, { bottom: insets.bottom + ms(16) }]}>
          <TouchableOpacity
            style={styles.forgotPill}
            onPress={() => router.push({ pathname: '/(auth)/forgot-password', params: { email: email.trim() } } as any)}
          >
            <Feather name="key" size={ms(12)} color={foodColors.textMuted} />
            <Text style={styles.forgotText}>Forgot password?</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  fill: { flex: 1 },
  content: { paddingHorizontal: ms(24) },

  brandRow: { flexDirection: 'row', alignItems: 'center', gap: ms(8), marginBottom: ms(28) },
  logoDot: { width: ms(10), height: ms(10), borderRadius: ms(5), backgroundColor: foodColors.primary },
  brand: { fontSize: ms(11), fontFamily: fonts.poppins.bold, letterSpacing: 2, color: foodColors.primary },

  title: { fontSize: ms(25), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, lineHeight: ms(36), marginBottom: ms(6) },
  subtitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, lineHeight: ms(19), marginBottom: ms(28) },

  label: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary, marginBottom: ms(6), marginTop: ms(14) },
  inputWrap: {
    flexDirection: 'row', alignItems: 'center', gap: ms(10),
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(14), paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(6),
    borderWidth: 1, borderColor: foodColors.border,
  },
  input: { flex: 1, fontSize: ms(14), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, padding: 0, minWidth: 0 },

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

  switchLink: { alignItems: 'center', paddingVertical: ms(18) },
  switchText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },

  footerPinned: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  forgotPill: { flexDirection: 'row', alignItems: 'center', gap: ms(6), paddingVertical: ms(12), paddingHorizontal: ms(12) },
  forgotText: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted },
});