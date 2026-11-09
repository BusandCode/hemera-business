import { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Animated,
  useWindowDimensions, Pressable,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { supabase } from '../src/lib/supabase';
import { VendorDialog } from '../src/components/VendorDialog';
import { useLock } from '../src/context/LockContext';

type Step = 'current' | 'new' | 'confirm';
const PIN_LENGTH = 4;
const KEY_SIZE = ms(76);
const KEY_GAP_X = ms(28);
const KEY_GAP_Y = ms(16);
const KEY_LETTERS: Record<string, string> = {
  '2': 'ABC', '3': 'DEF', '4': 'GHI', '5': 'JKL',
  '6': 'MNO', '7': 'PQRS', '8': 'TUV', '9': 'WXYZ',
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

/* ---------- Pin dots with focus animation ---------- */

function PinDot({
  filled, active, hasError,
}: { filled: boolean; active: boolean; hasError: boolean }) {
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (filled) {
      scale.setValue(0.6);
      Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
    }
  }, [filled, scale]);

  return (
    <Animated.View
      style={[
        styles.dot,
        active && !hasError && styles.dotActive,
        filled && !hasError && styles.dotFilled,
        hasError && styles.dotError,
        { transform: [{ scale }] },
      ]}
    />
  );
}

function PinDots({
  filled, shakeAnim, hasError,
}: { filled: number; shakeAnim: Animated.Value; hasError: boolean }) {
  return (
    <Animated.View style={[styles.dotsRow, { transform: [{ translateX: shakeAnim }] }]}>
      {Array.from({ length: PIN_LENGTH }, (_, i) => (
        <PinDot
          key={i}
          filled={filled > i}
          active={filled === i}
          hasError={hasError}
        />
      ))}
    </Animated.View>
  );
}

/* ---------- Num key with press animation ---------- */

function NumKey({
  onPress, disabled, plain, children,
}: {
  onPress: () => void;
  disabled?: boolean;
  plain?: boolean;
  children: React.ReactNode;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (value: number) =>
    Animated.spring(scale, { toValue: value, friction: 6, tension: 220, useNativeDriver: true }).start();

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => to(0.9)}
      onPressOut={() => to(1)}
      disabled={disabled}
    >
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.numKey,
            plain && styles.numKeyPlain,
            pressed && (plain ? styles.numKeyPlainPressed : styles.numKeyPressed),
            { transform: [{ scale }] },
          ]}
        >
          {children}
        </Animated.View>
      )}
    </Pressable>
  );
}

function NumPad({
  onKey, disabled,
}: { onKey: (k: string) => void; disabled?: boolean }) {
  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
  ];

  return (
    <View style={styles.numPad}>
      {rows.map((row) => (
        <View key={row[0]} style={styles.padRow}>
          {row.map((k) => (
            <NumKey key={k} onPress={() => onKey(k)} disabled={disabled}>
              <Text style={styles.numKeyText}>{k}</Text>
              {!!KEY_LETTERS[k] && <Text style={styles.numKeySub}>{KEY_LETTERS[k]}</Text>}
            </NumKey>
          ))}
        </View>
      ))}
      <View style={styles.padRow}>
        <View style={styles.keyGhost} />
        <NumKey onPress={() => onKey('0')} disabled={disabled}>
          <Text style={styles.numKeyText}>0</Text>
        </NumKey>
        <NumKey plain onPress={() => onKey('⌫')} disabled={disabled}>
          <Feather name="delete" size={ms(22)} color={foodColors.textPrimary} />
        </NumKey>
      </View>
    </View>
  );
}

/* ---------- Screen ---------- */

export default function ChangePinScreen() {
  const router = useRouter();
  const { refreshPinStatus } = useLock();
  const insets = useSafeAreaInsets();

  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [step, setStep] = useState<Step>('new');
  const [current, setCurrent] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [doneOpen, setDoneOpen] = useState(false);
  const [createdOpen, setCreatedOpen] = useState(false);

  const { anim: shakeAnim, trigger: shake } = useShake();

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc('has_pin');
      if (error) {
        console.log('[change-pin] has_pin error', error.message);
        setHasPin(false);
        setStep('new');
        return;
      }
      const exists = data === true;
      setHasPin(exists);
      setStep(exists ? 'current' : 'new');
    })();
  }, []);

  const isChange = hasPin === true;
  const value = step === 'current' ? current : step === 'new' ? newPin : confirmPin;
  const setValue = step === 'current' ? setCurrent : step === 'new' ? setNewPin : setConfirmPin;

  const verifyCurrent = async (entered: string) => {
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc('verify_pin', { p_pin: entered });
      if (rpcError) throw new Error(rpcError.message);
      if (data === true) { setStep('new'); return; }
      shake();
      setCurrent('');
      setError('Incorrect PIN. Please try again.');
    } catch (e: any) {
      shake();
      setCurrent('');
      setError(String(e?.message ?? '').includes('pin_locked')
        ? 'Too many attempts. Try again in 15 minutes.'
        : 'Could not verify PIN.');
    } finally {
      setLoading(false);
    }
  };

  const acceptNew = (entered: string) => {
    if (isChange && entered === current) {
      shake();
      setNewPin('');
      setError('New PIN must be different from your current PIN.');
      return;
    }
    setError('');
    setStep('confirm');
  };

  const save = async (entered: string) => {
    if (entered !== newPin) {
      shake();
      setConfirmPin('');
      setError('PINs do not match. Try again.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc('set_pin', {
        p_new_pin: newPin,
        p_current_pin: isChange ? current : null,
      });
      if (rpcError) throw new Error(rpcError.message);

      console.log('[change-pin] set_pin returned', data);

      if (data === 'ok') {
        if (isChange) setDoneOpen(true);
        else {
          // First PIN: switch on "Login with PIN" so the app opens with the PIN next time (like the customer app).
          try { await supabase.rpc('set_pin_login', { p_enabled: true }); } catch {}
          try { await refreshPinStatus(); } catch {}
          setCreatedOpen(true);
        }
        return;
      }

      shake();
      setConfirmPin('');
      setNewPin('');
      setCurrent('');

      if (data === 'current_pin_required') {
        setHasPin(true);
        setStep('current');
        setError('Enter your current PIN to continue.');
      } else if (data === 'wrong_current_pin') {
        setStep('current');
        setError('Current PIN is incorrect.');
      } else if (data === 'pin_locked') {
        setStep('current');
        setError('Too many attempts. Try again in 15 minutes.');
      } else if (data === 'invalid_pin') {
        setStep('new');
        setError('PIN must be exactly 4 digits.');
      } else {
        setStep('new');
        setError('Could not save PIN. Please try again.');
      }
    } catch (e: any) {
      console.log('[change-pin] set_pin threw', e?.message);
      shake();
      setConfirmPin('');
      setError(e?.message ?? 'Could not save PIN. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleKey = (key: string) => {
    if (loading) return;
    if (key === '⌫') {
      setValue((v) => v.slice(0, -1));
      setError('');
      return;
    }
    if (!/^\d$/.test(key) || value.length >= PIN_LENGTH) return;
    setError('');
    const next = value + key;
    setValue(next);
    if (next.length < PIN_LENGTH) return;
    if (step === 'current') setTimeout(() => verifyCurrent(next), 150);
    else if (step === 'new') setTimeout(() => acceptNew(next), 200);
    else setTimeout(() => save(next), 150);
  };

  const title = step === 'current' ? 'Enter current PIN' : step === 'new' ? (isChange ? 'Create new PIN' : 'Create your PIN') : (isChange ? 'Confirm new PIN' : 'Confirm your PIN');
  const subtitle = step === 'current'
    ? 'Enter your current 4-digit PIN to continue'
    : step === 'new'
      ? (isChange ? 'Choose a new 4-digit PIN' : 'Choose a 4-digit PIN to confirm payments and unlock the app')
      : 'Re-enter your PIN to confirm';

  const totalSteps = isChange ? 3 : 2;
  const stepIndex = step === 'current' ? 0 : step === 'new' ? (isChange ? 1 : 0) : isChange ? 2 : 1;

  if (createdOpen) {
    return (
      <View style={styles.container}>
        <StatusBar style="dark" />
        <View style={[styles.inner, { paddingTop: insets.top + ms(12), paddingBottom: insets.bottom + ms(16) }]}>
          <View style={styles.successBody}>
            <View style={styles.iconCircle}>
              <Feather name="check-circle" size={ms(26)} color={foodColors.primary} />
            </View>
            <Text style={styles.title}>PIN Created Successfully</Text>
            <Text style={styles.successMessage}>
              Your PIN is ready to use. To unlock the app with it, turn on Login with PIN from Security settings.
            </Text>
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace('/security' as any)}>
            <Text style={styles.primaryBtnText}>Go to Security</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.back()}>
            <Text style={styles.secondaryBtnText}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <View style={[styles.inner, { paddingTop: insets.top + ms(12), paddingBottom: insets.bottom + ms(16) }]}>
        <View style={styles.topRow}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
            <Feather name="arrow-left" size={ms(20)} color={foodColors.textPrimary} />
          </TouchableOpacity>

          {hasPin !== null && (
            <View style={styles.stepBars}>
              {Array.from({ length: totalSteps }, (_, i) => (
                <View key={i} style={[styles.stepBar, i <= stepIndex && styles.stepBarOn]} />
              ))}
            </View>
          )}
        </View>

        {hasPin === null ? (
          <View style={styles.loader}>
            <ActivityIndicator color={foodColors.primary} />
          </View>
        ) : (
          <View style={styles.body}>
            <View style={styles.top}>
              <View style={styles.iconCircle}>
                <Feather name={step === 'current' ? 'lock' : step === 'new' ? 'shield' : 'check-circle'} size={ms(26)} color={foodColors.primary} />
              </View>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.subtitle}>{subtitle}</Text>

              <View style={styles.dotsArea}>
                <PinDots filled={value.length} shakeAnim={shakeAnim} hasError={!!error} />
                <View style={styles.statusSlot}>
                  {loading ? <ActivityIndicator size="small" color={foodColors.primary} /> : error ? <Text style={styles.errorText}>{error}</Text> : null}
                </View>
              </View>
            </View>

            <View style={styles.bottom}>
              <NumPad onKey={handleKey} disabled={loading} />
              <View style={styles.linkSlot}>
                {step === 'current' && isChange && (
                  <TouchableOpacity style={styles.linkRow} onPress={() => router.push('/reset-pin' as any)}>
                    <Text style={styles.linkText}>Forgot PIN?</Text>
                  </TouchableOpacity>
                )}
                {step === 'confirm' && (
                  <TouchableOpacity style={styles.linkRow} onPress={() => { setStep('new'); setNewPin(''); setConfirmPin(''); setError(''); }}>
                    <Feather name="arrow-left" size={ms(13)} color={foodColors.textMuted} />
                    <Text style={styles.linkTextMuted}>{isChange ? 'Change new PIN' : 'Change PIN'}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        )}
      </View>

      <VendorDialog
        visible={doneOpen}
        config={{
          tone: 'success',
          title: 'PIN updated',
          message: 'Your new PIN is active.',
          primaryLabel: 'Done',
          onPrimary: () => { setDoneOpen(false); router.back(); },
        }}
        onClose={() => { setDoneOpen(false); router.back(); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  inner: { flex: 1, paddingHorizontal: ms(24) },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { width: ms(38), height: ms(38), borderRadius: ms(19), backgroundColor: foodColors.surface, alignItems: 'center', justifyContent: 'center' },
  stepBars: { flexDirection: 'row', gap: ms(6) },
  stepBar: { width: ms(26), height: ms(4), borderRadius: ms(2), backgroundColor: foodColors.border },
  stepBarOn: { backgroundColor: foodColors.primary },

  body: { flex: 1, justifyContent: 'space-between' },
  top: { alignItems: 'center', paddingTop: ms(20) },
  iconCircle: { width: ms(64), height: ms(64), borderRadius: ms(32), backgroundColor: foodColors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: ms(16) },
  title: { fontSize: ms(21), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, textAlign: 'center' },
  subtitle: { fontSize: ms(13), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'center', marginTop: ms(4), paddingHorizontal: ms(16) },

  dotsArea: { alignItems: 'center', marginTop: ms(28), gap: ms(14) },
  dotsRow: { flexDirection: 'row', gap: ms(18) },
  dot: { width: ms(16), height: ms(16), borderRadius: ms(8), borderWidth: 1.5, borderColor: foodColors.border, backgroundColor: 'transparent' },
  dotActive: { borderColor: foodColors.primary, transform: [{ scale: 1.15 }] },
  dotFilled: { backgroundColor: foodColors.primary, borderColor: foodColors.primary },
  dotError: { borderColor: '#FF3B30', backgroundColor: 'rgba(255,59,48,0.9)' },
  statusSlot: { minHeight: ms(20), justifyContent: 'center' },
  errorText: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: '#FF3B30', textAlign: 'center' },

  bottom: { alignItems: 'center' },
  numPad: { width: '100%', maxWidth: ms(300), alignSelf: 'center', gap: ms(12) },
  padRow: { flexDirection: 'row', justifyContent: 'space-between' },
  numKey: {
    width: KEY_SIZE, height: KEY_SIZE, borderRadius: KEY_SIZE / 2,
    backgroundColor: foodColors.surface,
    justifyContent: 'center', alignItems: 'center',
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2,
  },
  numKeyPressed: { backgroundColor: foodColors.primaryLight },
  numKeyPlain: { backgroundColor: 'transparent', shadowOpacity: 0, elevation: 0 },
  numKeyPlainPressed: { backgroundColor: 'rgba(0,0,0,0.05)' },
  keyGhost: { width: KEY_SIZE, height: KEY_SIZE },
  numKeyText: { fontSize: ms(26), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary },
  numKeySub: { fontSize: ms(9), lineHeight: ms(11), height: ms(11), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted, letterSpacing: 1.3 },

  linkSlot: { minHeight: ms(36), justifyContent: 'center', marginTop: ms(12) },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: ms(4), justifyContent: 'center', paddingVertical: ms(6), paddingHorizontal: ms(12) },
  linkText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  linkTextMuted: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: foodColors.textMuted },

  successBody: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  successMessage: { fontSize: ms(13), lineHeight: ms(20), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'center', marginTop: ms(8), paddingHorizontal: ms(8) },
  primaryBtn: { width: '100%', backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center' },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  secondaryBtn: { width: '100%', paddingVertical: ms(13), alignItems: 'center', marginTop: ms(8) },
  secondaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
});
