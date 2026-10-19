import { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, Animated, Platform, KeyboardAvoidingView, Keyboard, useWindowDimensions, Image,
} from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from './KeyboardAwareScrollView';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../constants/foodColors';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';

type Mode = 'pin' | 'password';
const PIN_LENGTH = 4;
const PINNED_FOOTER_SPACE = ms(64);

const KEY_SIZE = ms(76);
const KEY_GAP_X = ms(28);
const KEY_GAP_Y = ms(16);
const KEY_LETTERS: Record<string, string> = {
  '2': 'ABC', '3': 'DEF', '4': 'GHI', '5': 'JKL',
  '6': 'MNO', '7': 'PQRS', '8': 'TUV', '9': 'WXYZ',
};

type Props = {
  onUnlock: () => void;
  onForgotPin: () => void;
  onSwitchAccount: () => void;
  hasPin: boolean;
};

function useShake() {
  const anim = useRef(new Animated.Value(0)).current;
  const trigger = () => {
    anim.setValue(0);
    Animated.sequence([
      Animated.timing(anim, { toValue: 10, duration: 55, useNativeDriver: true }),
      Animated.timing(anim, { toValue: -10, duration: 55, useNativeDriver: true }),
      Animated.timing(anim, { toValue: 7, duration: 55, useNativeDriver: true }),
      Animated.timing(anim, { toValue: -7, duration: 55, useNativeDriver: true }),
      Animated.timing(anim, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
  };
  return { anim, trigger };
}

function PinDots({ filled, shakeAnim, hasError }: { filled: number; shakeAnim: Animated.Value; hasError: boolean }) {
  return (
    <Animated.View style={[styles.dotsRow, { transform: [{ translateX: shakeAnim }] }]}>
      {Array.from({ length: PIN_LENGTH }, (_, i) => (
        <View
          key={i}
          style={[
            styles.dot,
            hasError && styles.dotError,
            filled === i && !hasError && styles.dotActive,
            filled > i && styles.dotFilled,
          ]}
        />
      ))}
    </Animated.View>
  );
}

function NumPad({ onKey, disabled }: { onKey: (key: string) => void; disabled?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const { height } = useWindowDimensions();
  const tiny = height < 600;
  const compact = height < 720;
  const size = tiny ? ms(54) : compact ? ms(62) : KEY_SIZE;
  const keyBox = { width: size, height: size, borderRadius: size / 2 };

  return (
    <View style={[styles.numPad, { width: size * 3 + KEY_GAP_X * 2, rowGap: tiny ? ms(8) : compact ? ms(10) : KEY_GAP_Y }]}>
      {keys.map((k) => (
        <TouchableOpacity key={k} style={[styles.numKey, keyBox]} onPress={() => onKey(k)} disabled={disabled} activeOpacity={0.6}>
          <Text style={styles.numKeyText}>{k}</Text>
          {!!KEY_LETTERS[k] && <Text style={styles.numKeySub}>{KEY_LETTERS[k]}</Text>}
        </TouchableOpacity>
      ))}
      <View style={[styles.numKey, keyBox, styles.numKeyGhost]} />
      <TouchableOpacity style={[styles.numKey, keyBox]} onPress={() => onKey('0')} disabled={disabled} activeOpacity={0.6}>
        <Text style={styles.numKeyText}>0</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.numKey, keyBox, styles.numKeyGhost]} onPress={() => onKey('⌫')} disabled={disabled} activeOpacity={0.6}>
        <Feather name="delete" size={ms(26)} color={foodColors.textSecondary} />
      </TouchableOpacity>
    </View>
  );
}

export function LockScreen({ onUnlock, onForgotPin, onSwitchAccount, hasPin }: Props) {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const { session, vendor } = useAuth();

  const compact = screenHeight < 720;
  const avatarSize = compact ? ms(76) : ms(92);

  const [mode, setMode] = useState<Mode>(hasPin ? 'pin' : 'password');
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const { anim: shakeAnim, trigger: shake } = useShake();

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start();
  }, []);

  const businessName = vendor?.business_name?.trim() || 'there';
  const initial = businessName.charAt(0).toUpperCase();
  const email = session?.user.email ?? '';
  const logoUrl = vendor?.logo_url ?? null;

  const handlePinKey = (key: string) => {
    if (loading) return;
    if (key === '⌫') { setPin((p) => p.slice(0, -1)); setError(''); return; }
    if (pin.length >= PIN_LENGTH) return;
    const next = pin + key;
    setPin(next);
    if (next.length === PIN_LENGTH) setTimeout(() => submitPin(next), 150);
  };

  const submitPin = async (entered: string) => {
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc('verify_pin', { p_pin: entered });
      if (rpcError) throw new Error(rpcError.message);
      if (data === true) { onUnlock(); return; }
      throw new Error('wrong_pin');
    } catch {
      shake();
      setPin('');
      const next = attempts + 1;
      setAttempts(next);
      if (next >= 5) {
        setError('Too many attempts. Use your password.');
        setMode('password');
        setAttempts(0);
      } else {
        setError(`Wrong PIN. ${5 - next} attempt${5 - next === 1 ? '' : 's'} left.`);
      }
    } finally {
      setLoading(false);
    }
  };

  const submitPassword = async () => {
    if (!password.trim()) { setError('Please enter your password.'); return; }
    setLoading(true);
    setError('');
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      Keyboard.dismiss();
      onUnlock();
    } catch {
      shake();
      setPassword('');
      setError('Incorrect password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const switchToPassword = () => { setMode('password'); setPin(''); setError(''); };
  const switchToPin = () => { setMode('pin'); setPassword(''); setError(''); };

  return (
    <View style={styles.container}>
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <Animated.View style={[styles.fill, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[
              styles.inner,
              {
                paddingTop: insets.top + (compact ? ms(12) : ms(40)),
                paddingBottom: insets.bottom + (Platform.OS === 'android' ? ms(24) : ms(16)) + (hasPin ? 0 : PINNED_FOOTER_SPACE),
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <View style={styles.top}>
              <View style={[styles.avatarRing, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2, marginBottom: compact ? ms(12) : ms(20) }]}>
                {logoUrl ? (
                  <Image
                    source={{ uri: logoUrl }}
                    style={[styles.avatarImg, { borderRadius: avatarSize / 2 }]}
                    accessibilityLabel={`${businessName} logo`}
                  />
                ) : (
                  <View style={[styles.avatarFallback, { borderRadius: avatarSize / 2 }]}>
                    <Text style={styles.avatarText}>{initial}</Text>
                  </View>
                )}
                <View style={styles.lockBadge}>
                  <Feather name="lock" size={ms(13)} color={foodColors.primary} />
                </View>
              </View>

              <Text style={[styles.title, compact && styles.titleCompact]}>
                Welcome back, {businessName}
              </Text>
              <Text style={styles.subtitle}>
                {mode === 'pin'
                  ? `Enter your ${PIN_LENGTH}-digit PIN to unlock`
                  : 'Enter your password to unlock'}
              </Text>

              {mode === 'pin' ? (
                <View style={[styles.pinArea, compact && styles.areaCompact]}>
                  <PinDots filled={pin.length} shakeAnim={shakeAnim} hasError={!!error} />
                  <View style={[styles.messageSlot, compact && styles.messageSlotCompact]}>
                    {loading ? <ActivityIndicator color={foodColors.primary} /> : !!error ? <Text style={styles.errorText}>{error}</Text> : null}
                  </View>
                  <NumPad onKey={handlePinKey} disabled={loading} />
                </View>
              ) : (
                <Animated.View style={[styles.passArea, compact && styles.areaCompact, { transform: [{ translateX: shakeAnim }] }]}>
                  <View style={[styles.passWrap, !!error && styles.passWrapError]}>
                    <Feather name="lock" size={ms(16)} color={foodColors.textMuted} />
                    <TextInput
                      style={styles.passInput}
                      placeholder="Password"
                      placeholderTextColor={foodColors.textMuted}
                      secureTextEntry={!showPass && (Platform.OS === 'ios' || password.length > 0)}
                      value={password}
                      onChangeText={(t) => { setPassword(t); setError(''); }}
                      onSubmitEditing={submitPassword}
                      returnKeyType="go"
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TouchableOpacity onPress={() => setShowPass((v) => !v)} hitSlop={12}>
                      <Feather name={showPass ? 'eye-off' : 'eye'} size={ms(18)} color={foodColors.textMuted} />
                    </TouchableOpacity>
                  </View>

                  <View style={[styles.messageSlot, compact && styles.messageSlotCompact]}>
                    {!!error && <Text style={styles.errorText}>{error}</Text>}
                  </View>

                  <TouchableOpacity
                    style={[styles.unlockBtn, loading && styles.unlockBtnOff]}
                    onPress={submitPassword}
                    disabled={loading}
                    activeOpacity={0.85}
                  >
                    {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.unlockBtnText}>Unlock</Text>}
                  </TouchableOpacity>
                </Animated.View>
              )}
            </View>

            {hasPin && (
              <View style={styles.footer}>
                {mode === 'pin' && (
                  <TouchableOpacity style={styles.centerLink} onPress={switchToPassword}>
                    <Text style={styles.centerLinkText}>Use password instead</Text>
                  </TouchableOpacity>
                )}

                <View style={styles.footerRow}>
                  {mode === 'pin' ? (
                    <TouchableOpacity onPress={onForgotPin} style={styles.footerLink}>
                      <Text style={styles.linkAccent}>Forgot PIN?</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity onPress={switchToPin} style={styles.footerLink}>
                      <Text style={styles.linkAccent}>Use PIN</Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity onPress={onSwitchAccount} style={styles.footerLink}>
                    <Text style={styles.linkMuted}>Switch account</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>

      {!hasPin && !keyboardVisible && (
        <Animated.View style={[styles.footerPinned, { bottom: insets.bottom + ms(16), opacity: fadeAnim }]}>
          <TouchableOpacity onPress={onSwitchAccount} style={styles.switchPill}>
            <Feather name="repeat" size={ms(12)} color={foodColors.textMuted} />
            <Text style={styles.switchText}>Switch account</Text>
          </TouchableOpacity>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  fill: { flex: 1 },
  scroll: { flex: 1 },
  inner: { flexGrow: 1, paddingHorizontal: ms(32), justifyContent: 'space-between' },
  top: { alignItems: 'center', width: '100%' },

  avatarRing: { borderWidth: 2, borderColor: foodColors.primary, padding: ms(3) },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: { width: '100%', height: '100%', backgroundColor: foodColors.surface, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: ms(30), fontFamily: fonts.poppins.bold, color: foodColors.primary },
  lockBadge: {
    position: 'absolute', right: -ms(2), bottom: -ms(2),
    width: ms(30), height: ms(30), borderRadius: ms(15),
    backgroundColor: foodColors.surface, borderWidth: 3, borderColor: foodColors.background,
    alignItems: 'center', justifyContent: 'center',
  },

  title: { fontSize: ms(22), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, textAlign: 'center' },
  titleCompact: { fontSize: ms(19) },
  subtitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: ms(6), textAlign: 'center' },

  pinArea: { alignItems: 'center', width: '100%', marginTop: ms(36) },
  areaCompact: { marginTop: ms(18) },
  dotsRow: { flexDirection: 'row', gap: ms(20) },
  dot: { width: ms(14), height: ms(14), borderRadius: ms(7), borderWidth: 2, borderColor: foodColors.border },
  dotActive: { borderColor: foodColors.primary },
  dotFilled: { backgroundColor: foodColors.primary, borderColor: foodColors.primary, transform: [{ scale: 1.1 }] },
  dotError: { borderColor: foodColors.error },
  messageSlot: { minHeight: ms(22), marginTop: ms(16), marginBottom: ms(8), alignItems: 'center', justifyContent: 'center' },
  messageSlotCompact: { marginTop: ms(8), marginBottom: ms(4) },
  errorText: { fontSize: ms(13), fontFamily: fonts.poppins.medium, color: foodColors.error, textAlign: 'center' },

  numPad: { flexDirection: 'row', flexWrap: 'wrap', width: KEY_SIZE * 3 + KEY_GAP_X * 2, columnGap: KEY_GAP_X, rowGap: KEY_GAP_Y, alignSelf: 'center' },
  numKey: { width: KEY_SIZE, height: KEY_SIZE, borderRadius: KEY_SIZE / 2, backgroundColor: foodColors.surface, justifyContent: 'center', alignItems: 'center' },
  numKeyGhost: { backgroundColor: 'transparent' },
  numKeyText: { fontSize: ms(28), lineHeight: ms(34), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary },
  numKeySub: { fontSize: ms(9), lineHeight: ms(11), height: ms(11), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted, letterSpacing: 1.3 },

  passArea: { width: '100%', alignItems: 'center', marginTop: ms(36) },
  passWrap: {
    flexDirection: 'row', alignItems: 'center', gap: ms(10),
    backgroundColor: foodColors.surface, borderRadius: ms(27),
    paddingHorizontal: ms(20), borderWidth: 1, borderColor: foodColors.primary,
    width: '100%', height: ms(54),
  },
  passWrapError: { borderColor: foodColors.error },
  passInput: { flex: 1, fontSize: ms(15), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, paddingVertical: 0 },
  unlockBtn: { backgroundColor: foodColors.primary, borderRadius: ms(27), height: ms(54), width: '100%', alignItems: 'center', justifyContent: 'center' },
  unlockBtnOff: { opacity: 0.5 },
  unlockBtnText: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: '#fff' },

  footer: { width: '100%', alignItems: 'center', gap: ms(4), marginTop: ms(16) },
  footerPinned: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  switchPill: { flexDirection: 'row', alignItems: 'center', gap: ms(6), paddingVertical: ms(12), paddingHorizontal: ms(12) },
  switchText: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted },
  centerLink: { paddingVertical: ms(10), paddingHorizontal: ms(12) },
  centerLinkText: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  footerRow: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  footerLink: { paddingVertical: ms(12), paddingHorizontal: ms(4) },
  linkAccent: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  linkMuted: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted },
});
