import { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, ActivityIndicator, Modal, Pressable, FlatList,
} from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../../src/components/KeyboardAwareScrollView';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import {
  NIGERIAN_STATES,
  getLGAsForState,
} from '../../src/constants/nigerianStatesLGAs';
import { termsOfUse, privacyPolicy } from '../../src/constants/legalContent';
import { LegalModal } from '../../src/components/LegalModal';
import { useAuth } from '../../src/context/AuthContext';
import { supabase } from '../../src/lib/supabase';
import type { VendorCategory } from '../../src/lib/vendor';
import { VendorDialog } from '../../src/components/VendorDialog';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD = 8;

type Category = VendorCategory;

function friendlyAuthError(e: unknown): string {
  const err = (e ?? {}) as { code?: string; message?: string; status?: number };
  const code = (err.code ?? '').toString().toLowerCase();
  const msg = (err.message ?? '').toString().toLowerCase();

  if (
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('network error')
  ) return 'No internet connection. Check your network and try again.';

  if (code === 'user_already_exists' || code === 'email_exists' || msg.includes('already registered')) {
    return 'An account with this email already exists. Sign in instead.';
  }
  if (code === 'weak_password' || msg.includes('password should')) {
    return 'Your password is too weak. Use at least 8 characters.';
  }
  if (code === 'email_address_invalid' || msg.includes('invalid email')) {
    return 'Enter a valid email address.';
  }
  if (typeof err.status === 'number' && err.status >= 500) {
    return 'Our server is having trouble. Please try again shortly.';
  }
  return err.message || 'Something went wrong. Please try again.';
}

export default function RegisterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signUp, verifyOtp, resendOtp, session, vendor } = useAuth();

  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [category, setCategory] = useState<Category>('ewash');

  const [businessName, setBusinessName] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [businessPhone, setBusinessPhone] = useState('');
  const [businessEmail, setBusinessEmail] = useState('');
  const [stateName, setStateName] = useState('');
  const [lga, setLga] = useState('');

  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('');
  const [directPhone, setDirectPhone] = useState('');
  const [workEmail, setWorkEmail] = useState('');

  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [termsRead, setTermsRead] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [otp, setOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);

  const lgas = useMemo(() => getLGAsForState(stateName), [stateName]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const hasRedirected = useRef(false);
  useEffect(() => {
    if (hasRedirected.current) return;
    if (vendor && session && step === 'form') {
      hasRedirected.current = true;
      router.replace('/(tabs)' as any);
    }
  }, [vendor, session, step, router]);

  const validate = (): string => {
    if (!businessName.trim()) return 'Business name is required.';
    if (!businessAddress.trim()) return 'Business address is required.';
    if (businessPhone.length !== 11) return 'Business phone must be 11 digits.';
    if (!EMAIL_RE.test(businessEmail.trim())) return 'Enter a valid business email.';
    if (!stateName) return 'Select a state.';
    if (!lga) return 'Select an LGA.';
    if (!fullName.trim()) return 'Representative full name is required.';
    if (directPhone.length !== 11) return 'Representative phone must be 11 digits.';
    if (password.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
    if (!termsRead) return 'Please read the Terms & Conditions first.';
    if (!agreed) return 'Please agree to the Terms & Conditions and Partner SLA.';
    return '';
  };

  const handleSubmit = async () => {
    if (busy) return;
    const problem = validate();
    if (problem) { setError(problem); return; }

    setBusy(true);
    setError('');
    try {
      // Block admin accounts from registering as a vendor.
      const { data: isAdmin } = await supabase.rpc('is_admin_email', {
        p_email: businessEmail.trim(),
      });
      if (isAdmin === true) {
        setError(
          'This email is registered to a Hemera admin account. Please sign in to the admin dashboard instead.'
        );
        setBusy(false);
        return;
      }

      const signedIn = await signUp({
        email: businessEmail.trim(),
        password,
        fullName: fullName.trim(),
        businessName: businessName.trim(),
        category,
        businessPhone,
        businessEmail: businessEmail.trim(),
        address: businessAddress.trim(),
        state: stateName,
        lga,
        applicantName: fullName.trim(),
      });
      if (!signedIn) {
        setOtp('');
        setCooldown(60);
        setStep('otp');
      } else {
        router.replace('/(tabs)' as any);
      }
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    if (busy) return;
    if (otp.length !== 6) { setError('Enter the 6-digit code we sent you.'); return; }
    setBusy(true);
    setError('');
    try {
      await verifyOtp(businessEmail.trim(), otp);
      setApprovalOpen(true);
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (busy || cooldown > 0) return;
    setBusy(true);
    setError('');
    try {
      await resendOtp(businessEmail.trim());
      setCooldown(60);
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckbox = () => {
    if (!termsRead) { setTermsOpen(true); return; }
    setAgreed((a) => !a);
    setError('');
  };

  const handleTermsAgree = () => {
    setTermsRead(true);
    setAgreed(true);
    setTermsOpen(false);
    setError('');
  };

  const goToApp = () => {
    setApprovalOpen(false);
    router.replace('/(tabs)' as any);
  };

  // Rendered on BOTH steps: it opens after a successful OTP verify, while the
  // OTP step is still on screen.
  const approvalDialog = (
    <VendorDialog
      visible={approvalOpen}
      config={{
        tone: 'info',
        title: 'Waiting for approval',
        message: 'Your business account has been created. Hemera will review it and notify you once you are approved — you can start accepting orders right after.',
        primaryLabel: 'Okay',
        onPrimary: goToApp,
      }}
      onClose={goToApp}
    />
  );

  if (step === 'otp') {
    return (
      <KeyboardAvoidingView style={styles.container} behavior="padding">
        <StatusBar style="dark" />
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + ms(40), paddingBottom: insets.bottom + ms(40) }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brandRow}>
            <View style={styles.logoDot} />
            <Text style={styles.brand}>HEMERA BUSINESS</Text>
          </View>

          <Text style={styles.title}>Verify your email</Text>
          <Text style={styles.subtitle}>
            We sent a 6-digit code to {businessEmail.trim()}. Enter it below to finish creating your business account.
          </Text>

          <View style={styles.field}>
            <Text style={styles.label}>Verification Code</Text>
            <View style={styles.inputWrap}>
              <Feather name="shield" size={ms(16)} color={foodColors.textMuted} />
              <TextInput
                style={[styles.input, styles.otpInput]}
                value={otp}
                onChangeText={(t) => { setOtp(t.replace(/\D/g, '').slice(0, 6)); if (error) setError(''); }}
                placeholder="------"
                placeholderTextColor={foodColors.textMuted}
                keyboardType="number-pad"
                maxLength={6}
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                autoFocus
              />
            </View>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Feather name="alert-circle" size={ms(14)} color="#FF3B30" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.submit, busy && styles.submitDisabled]}
            onPress={handleVerify}
            disabled={busy}
            activeOpacity={0.85}
          >
            <Text style={styles.submitText}>{busy ? 'Please wait...' : 'Verify & Continue'}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.switchLink} onPress={handleResend} disabled={cooldown > 0 || busy}>
            <Text style={[styles.switchText, cooldown > 0 && { color: foodColors.textMuted }]}>
              {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.switchLink} onPress={() => setStep('form')}>
            <Text style={styles.switchText}>Change details</Text>
          </TouchableOpacity>
        </ScrollView>
        {approvalDialog}
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior="padding">
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + ms(24), paddingBottom: insets.bottom + ms(40) }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Feather name="chevron-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.brandRow}>
          <View style={styles.logoDot} />
          <Text style={styles.brand}>HEMERA BUSINESS</Text>
        </View>

        <Text style={styles.title}>Register Your Business</Text>
        <Text style={styles.subtitle}>Join Hemera to provide services through E-Wash or E-Chop.</Text>

        <Text style={styles.sectionLabel}>Select Business Category</Text>
        <View style={styles.categoryRow}>
          {(['ewash', 'echop'] as Category[]).map((c) => {
            const active = category === c;
            const icon = c === 'ewash' ? 'washing-machine' : 'silverware-fork-knife';
            const label = c === 'ewash' ? 'E-Wash' : 'E-Chop';
            const sub = c === 'ewash' ? 'Laundry' : 'Food';
            return (
              <TouchableOpacity
                key={c}
                style={[styles.categoryCard, active && styles.categoryCardActive]}
                onPress={() => setCategory(c)}
                activeOpacity={0.85}
              >
                <MaterialCommunityIcons
                  name={icon as any}
                  size={ms(30)}
                  color={active ? foodColors.primary : foodColors.textPrimary}
                />
                <Text style={[styles.categoryLabel, active && styles.categoryLabelActive]}>{label}</Text>
                <Text style={styles.categorySub}>{sub}</Text>
                {active && (
                  <View style={styles.categoryCheck}>
                    <Feather name="check" size={ms(11)} color="#fff" />
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>Business Information</Text>

        <Field
          icon="briefcase"
          placeholder="Business / Trading Name"
          value={businessName}
          onChangeText={setBusinessName}
        />
        <Field
          icon="map-pin"
          placeholder="Business Address"
          value={businessAddress}
          onChangeText={setBusinessAddress}
        />
        <Field
          icon="phone"
          placeholder="Business Phone Number"
          value={businessPhone}
          onChangeText={(t) => setBusinessPhone(t.replace(/\D/g, '').slice(0, 11))}
          keyboardType="number-pad"
          maxLength={11}
        />
        <Field
          icon="mail"
          placeholder="Business Email Address"
          value={businessEmail}
          onChangeText={setBusinessEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />

        <View style={styles.twoCol}>
          <View style={styles.col}>
            <SelectField
              placeholder="State"
              value={stateName}
              options={NIGERIAN_STATES}
              onSelect={(v) => { setStateName(v); setLga(''); }}
            />
          </View>
          <View style={styles.col}>
            <SelectField
              placeholder="LGA"
              value={lga}
              options={lgas}
              disabled={!stateName}
              onSelect={setLga}
            />
          </View>
        </View>

        <Text style={styles.sectionLabel}>Authorised Representative</Text>

        <Field
          icon="user"
          placeholder="Full Name"
          value={fullName}
          onChangeText={setFullName}
          autoCapitalize="words"
        />
        <Field
          icon="briefcase"
          placeholder="Role / Designation"
          value={role}
          onChangeText={setRole}
        />
        <Field
          icon="phone"
          placeholder="Direct Phone Number"
          value={directPhone}
          onChangeText={(t) => setDirectPhone(t.replace(/\D/g, '').slice(0, 11))}
          keyboardType="number-pad"
          maxLength={11}
        />
        <Field
          icon="mail"
          placeholder="Work Email Address"
          value={workEmail}
          onChangeText={setWorkEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />

        <Text style={styles.sectionLabel}>Password</Text>
        <View style={styles.inputWrap}>
          <Feather name="lock" size={ms(16)} color={foodColors.textMuted} />
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="At least 8 characters"
            placeholderTextColor={foodColors.textMuted}
            secureTextEntry={!showPass}
            autoCapitalize="none"
          />
          <TouchableOpacity onPress={() => setShowPass((s) => !s)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Feather name={showPass ? 'eye-off' : 'eye'} size={ms(16)} color={foodColors.textMuted} />
          </TouchableOpacity>
        </View>

        <View style={styles.agreeBlock}>
          <View style={styles.agreeRow}>
            <TouchableOpacity
              style={[styles.checkbox, agreed && styles.checkboxChecked]}
              onPress={handleCheckbox}
              activeOpacity={0.8}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              {agreed && <Feather name="check" size={ms(13)} color="#fff" />}
            </TouchableOpacity>
            <Text style={styles.agreeText}>
              I agree to the Hemera Business{' '}
              <Text style={styles.agreeLink} onPress={() => setTermsOpen(true)}>Terms & Conditions</Text>
              {' '}and Partner SLA.
            </Text>
          </View>
          {!termsRead && (
            <Text style={styles.agreeHint}>Read the Terms & Conditions to the end before agreeing.</Text>
          )}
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
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Text style={styles.submitText}>Submit Application</Text>
              <Feather name="arrow-right" size={ms(16)} color="#fff" />
            </>
          )}
        </TouchableOpacity>

        <Text style={styles.footNote}>
          CAC registration details can be provided later through your business profile, where permitted.
        </Text>

        <TouchableOpacity style={styles.switchLink} onPress={() => router.replace('/(auth)/sign-in' as any)}>
          <Text style={styles.switchText}>Already registered? Sign in</Text>
        </TouchableOpacity>
      </ScrollView>

      <LegalModal
        visible={termsOpen}
        doc={termsOfUse}
        requireRead
        alreadyRead={termsRead}
        onClose={() => setTermsOpen(false)}
        onAgree={handleTermsAgree}
      />
      <LegalModal
        visible={privacyOpen}
        doc={privacyPolicy}
        onClose={() => setPrivacyOpen(false)}
      />

      {approvalDialog}
    </KeyboardAvoidingView>
  );
}


function Field({
  icon,
  placeholder,
  value,
  onChangeText,
  keyboardType,
  maxLength,
  autoCapitalize,
}: {
  icon: keyof typeof Feather.glyphMap;
  placeholder: string;
  value: string;
  onChangeText: (t: string) => void;
  keyboardType?: 'default' | 'email-address' | 'number-pad';
  maxLength?: number;
  autoCapitalize?: 'none' | 'words' | 'sentences';
}) {
  return (
    <View style={styles.inputWrap}>
      <Feather name={icon} size={ms(16)} color={foodColors.textMuted} />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={foodColors.textMuted}
        keyboardType={keyboardType ?? 'default'}
        maxLength={maxLength}
        autoCapitalize={autoCapitalize ?? 'sentences'}
        autoCorrect={false}
      />
    </View>
  );
}

function SelectField({
  placeholder,
  value,
  options,
  onSelect,
  disabled,
}: {
  placeholder: string;
  value: string;
  options: string[];
  onSelect: (v: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <TouchableOpacity
        style={[styles.inputWrap, disabled && styles.inputWrapDisabled]}
        onPress={() => !disabled && setOpen(true)}
        activeOpacity={0.85}
        disabled={disabled}
      >
        <Feather name="chevron-down" size={ms(16)} color={foodColors.textMuted} />
        <Text style={[styles.input, !value && styles.placeholderText]} numberOfLines={1}>
          {value || placeholder}
        </Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.sheetRoot} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{placeholder}</Text>
            <FlatList
              data={options}
              keyExtractor={(o) => o}
              keyboardShouldPersistTaps="handled"
              style={styles.sheetList}
              renderItem={({ item }) => {
                const active = item === value;
                return (
                  <TouchableOpacity
                    style={styles.sheetRow}
                    onPress={() => { onSelect(item); setOpen(false); }}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.sheetRowText, active && styles.sheetRowTextActive]}>{item}</Text>
                    {active && <Feather name="check" size={ms(16)} color={foodColors.primary} />}
                  </TouchableOpacity>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  content: { paddingHorizontal: ms(24) },

  backButton: { width: ms(36), height: ms(36), justifyContent: 'center', marginBottom: ms(6) },

  brandRow: { flexDirection: 'row', alignItems: 'center', gap: ms(8), marginBottom: ms(20) },
  logoDot: { width: ms(10), height: ms(10), borderRadius: ms(5), backgroundColor: foodColors.primary },
  brand: { fontSize: ms(11), fontFamily: fonts.poppins.bold, letterSpacing: 2, color: foodColors.primary },

  title: { fontSize: ms(28), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, lineHeight: ms(34), marginBottom: ms(6) },
  subtitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, lineHeight: ms(19), marginBottom: ms(22) },

  sectionLabel: {
    fontSize: ms(12.5),
    fontFamily: fonts.poppins.bold,
    color: foodColors.textPrimary,
    marginTop: ms(18),
    marginBottom: ms(10),
  },

  field: { marginTop: ms(4) },
  label: {
    fontSize: ms(12),
    fontFamily: fonts.poppins.semiBold,
    color: foodColors.textSecondary,
    marginBottom: ms(6),
  },

  categoryRow: { flexDirection: 'row', gap: ms(12) },
  categoryCard: {
    flex: 1,
    backgroundColor: foodColors.surface,
    borderRadius: ms(14),
    paddingVertical: ms(18),
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: foodColors.border,
  },
  categoryCardActive: {
    borderColor: foodColors.primary,
    backgroundColor: 'rgba(226,58,46,0.06)',
  },
  categoryLabel: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, marginTop: ms(8) },
  categoryLabelActive: { color: foodColors.primary },
  categorySub: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: ms(2) },
  categoryCheck: {
    position: 'absolute',
    top: ms(8),
    right: ms(8),
    width: ms(20),
    height: ms(20),
    borderRadius: ms(10),
    backgroundColor: foodColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ms(10),
    backgroundColor: foodColors.surface,
    borderRadius: ms(12),
    paddingHorizontal: ms(14),
    paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(6),
    marginBottom: ms(10),
    borderWidth: 1,
    borderColor: foodColors.border,
  },
  inputWrapDisabled: { opacity: 0.5 },
  input: {
    flex: 1,
    fontSize: ms(14),
    fontFamily: fonts.poppins.regular,
    color: foodColors.textPrimary,
    padding: 0,
    minWidth: 0,
  },
  placeholderText: { color: foodColors.textMuted },
  otpInput: { fontSize: ms(20), fontFamily: fonts.poppins.semiBold, letterSpacing: 8 },

  twoCol: { flexDirection: 'row', gap: ms(10) },
  col: { flex: 1 },

  agreeBlock: { marginTop: ms(16), marginBottom: ms(16) },
  agreeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: ms(10) },
  checkbox: {
    width: ms(20),
    height: ms(20),
    borderRadius: ms(6),
    borderWidth: 1.5,
    borderColor: foodColors.textMuted,
    backgroundColor: foodColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: ms(1),
  },
  checkboxChecked: { backgroundColor: foodColors.primary, borderColor: foodColors.primary },
  agreeText: { flex: 1, fontSize: ms(12.5), lineHeight: ms(19), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  agreeLink: { fontFamily: fonts.poppins.semiBold, color: foodColors.primary, textDecorationLine: 'underline' },
  agreeHint: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: ms(6), marginLeft: ms(30) },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ms(6),
    backgroundColor: 'rgba(255,59,48,0.08)',
    borderRadius: ms(10),
    paddingVertical: ms(10),
    paddingHorizontal: ms(12),
    marginBottom: ms(12),
  },
  errorText: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: '#FF3B30', flexShrink: 1 },

  submit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: ms(8),
    backgroundColor: foodColors.primary,
    paddingVertical: ms(16),
    borderRadius: ms(26),
    marginTop: ms(4),
  },
  submitDisabled: { opacity: 0.6 },
  submitText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },

  footNote: {
    fontSize: ms(11),
    fontFamily: fonts.poppins.regular,
    color: foodColors.textMuted,
    textAlign: 'center',
    marginTop: ms(14),
    lineHeight: ms(16),
  },

  switchLink: { alignItems: 'center', paddingVertical: ms(14) },
  switchText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },

  sheetRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: foodColors.surface,
    borderTopLeftRadius: ms(22),
    borderTopRightRadius: ms(22),
    paddingTop: ms(10),
    paddingBottom: ms(20),
    maxHeight: '70%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: ms(40),
    height: 4,
    borderRadius: ms(2),
    backgroundColor: foodColors.border,
    marginBottom: ms(10),
  },
  sheetTitle: {
    fontSize: ms(15),
    fontFamily: fonts.poppins.bold,
    color: foodColors.textPrimary,
    paddingHorizontal: ms(20),
    marginBottom: ms(6),
  },
  sheetList: { flexGrow: 0 },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ms(20),
    paddingVertical: ms(14),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.04)',
  },
  sheetRowText: {
    fontSize: ms(14),
    fontFamily: fonts.poppins.regular,
    color: foodColors.textPrimary,
  },
  sheetRowTextActive: {
    fontFamily: fonts.poppins.bold,
    color: foodColors.primary,
  },
});