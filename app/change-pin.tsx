import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { supabase } from '../src/lib/supabase';
import { ms } from '../src/utils/responsive';
import { VendorDialog } from '../src/components/VendorDialog';

type Step = 'current' | 'new' | 'confirm';
const PIN_LENGTH = 4;

function NumPad({ onKey, disabled }: { onKey: (key: string) => void; disabled?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  return (
    <View style={styles.numPad}>
      {keys.map((k) => (
        <TouchableOpacity key={k} style={styles.numKey} onPress={() => onKey(k)} disabled={disabled} activeOpacity={0.6}>
          <Text style={styles.numKeyText}>{k}</Text>
        </TouchableOpacity>
      ))}
      <View style={[styles.numKey, styles.numKeyGhost]} />
      <TouchableOpacity style={styles.numKey} onPress={() => onKey('0')} disabled={disabled} activeOpacity={0.6}>
        <Text style={styles.numKeyText}>0</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.numKey} onPress={() => onKey('⌫')} disabled={disabled} activeOpacity={0.6}>
        <Feather name="delete" size={ms(22)} color={foodColors.textPrimary} />
      </TouchableOpacity>
    </View>
  );
}

export default function ChangePinScreen() {
  const router = useRouter();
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

  useEffect(() => {
    (async () => {
      const { data } = await supabase.rpc('has_pin');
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
      setCurrent('');
      setError('Incorrect PIN. Please try again.');
    } catch (e: any) {
      setCurrent('');
      setError(String(e?.message ?? '').includes('pin_locked') ? 'Too many attempts. Try again later.' : 'Could not verify PIN.');
    } finally {
      setLoading(false);
    }
  };

  const acceptNew = (entered: string) => {
    if (isChange && entered === current) {
      setNewPin('');
      setError('New PIN must be different from your current PIN.');
      return;
    }
    setError('');
    setStep('confirm');
  };

  const save = async (entered: string) => {
    if (entered !== newPin) { setConfirmPin(''); setError('PINs do not match. Try again.'); return; }
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc('set_pin', {
        p_new_pin: newPin,
        p_current_pin: isChange ? current : null,
      });
      if (rpcError) throw new Error(rpcError.message);

      if (data === 'ok') { isChange ? setDoneOpen(true) : setCreatedOpen(true); return; }

      setConfirmPin(''); setNewPin(''); setCurrent('');
      if (data === 'current_pin_required') { setHasPin(true); setStep('current'); setError('Enter your current PIN.'); }
      else if (data === 'wrong_current_pin') { setStep('current'); setError('Current PIN is incorrect.'); }
      else { setStep('new'); setError('PIN must be exactly 4 digits.'); }
    } catch {
      setConfirmPin('');
      setError('Could not save PIN. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleKey = (key: string) => {
    if (loading) return;
    if (key === '⌫') { setValue((v) => v.slice(0, -1)); setError(''); return; }
    if (!/^\d$/.test(key) || value.length >= PIN_LENGTH) return;
    setError('');
    const next = value + key;
    setValue(next);
    if (next.length < PIN_LENGTH) return;
    if (step === 'current') setTimeout(() => verifyCurrent(next), 150);
    else if (step === 'new') setTimeout(() => acceptNew(next), 200);
    else setTimeout(() => save(next), 150);
  };

  const title = step === 'current' ? 'Enter current PIN' : step === 'new' ? (isChange ? 'Create new PIN' : 'Create your PIN') : 'Confirm your PIN';
  const subtitle = step === 'current' ? 'Enter your current 4-digit PIN to continue' : step === 'new' ? (isChange ? 'Choose a new 4-digit PIN' : 'Choose a 4-digit PIN to confirm payments and unlock the app') : 'Re-enter your PIN to confirm';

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
              Your PIN is ready to use. To unlock the app with it, enable "Login with PIN" — coming soon in Security settings.
            </Text>
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={() => router.back()}>
            <Text style={styles.primaryBtnText}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={[styles.inner, { paddingTop: insets.top + ms(12), paddingBottom: insets.bottom + ms(16) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(20)} color={foodColors.textPrimary} />
        </TouchableOpacity>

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
                <View style={styles.dotsRow}>
                  {Array.from({ length: PIN_LENGTH }, (_, i) => (
                    <View key={i} style={[styles.dot, value.length > i && styles.dotFilled, value.length === i && styles.dotActive]} />
                  ))}
                </View>
                <View style={styles.statusSlot}>
                  {loading ? <ActivityIndicator size="small" color={foodColors.primary} /> : error ? <Text style={styles.errorText}>{error}</Text> : null}
                </View>
              </View>
            </View>

            <View style={styles.bottom}>
              <NumPad onKey={handleKey} disabled={loading} />
              {step === 'confirm' && (
                <TouchableOpacity style={styles.backLink} onPress={() => { setStep('new'); setNewPin(''); setConfirmPin(''); setError(''); }}>
                  <Feather name="arrow-left" size={ms(13)} color={foodColors.textMuted} />
                  <Text style={styles.backLinkText}>Change PIN</Text>
                </TouchableOpacity>
              )}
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
  backBtn: {
    width: ms(38), height: ms(38), borderRadius: ms(19),
    backgroundColor: foodColors.surface, alignItems: 'center', justifyContent: 'center',
  },
  body: { flex: 1, justifyContent: 'space-between' },
  top: { alignItems: 'center', paddingTop: ms(20) },
  iconCircle: { width: ms(64), height: ms(64), borderRadius: ms(32), backgroundColor: foodColors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: ms(16) },
  title: { fontSize: ms(21), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, textAlign: 'center' },
  subtitle: { fontSize: ms(13), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'center', marginTop: ms(4), paddingHorizontal: ms(16) },
  dotsArea: { alignItems: 'center', marginTop: ms(28), gap: ms(14) },
  dotsRow: { flexDirection: 'row', gap: ms(18) },
  dot: { width: ms(16), height: ms(16), borderRadius: ms(8), borderWidth: 1.5, borderColor: foodColors.border },
  dotFilled: { backgroundColor: foodColors.primary, borderColor: foodColors.primary },
  dotActive: { borderColor: foodColors.primary },
  statusSlot: { minHeight: ms(20), justifyContent: 'center' },
  errorText: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: '#FF3B30', textAlign: 'center' },
  bottom: { alignItems: 'center' },
  numPad: { flexDirection: 'row', flexWrap: 'wrap', width: '100%', justifyContent: 'space-between', paddingHorizontal: ms(4), maxWidth: ms(320) },
  numKey: { width: '30%', aspectRatio: 1.6, borderRadius: ms(20), backgroundColor: foodColors.surface, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: foodColors.border, marginVertical: ms(5) },
  numKeyGhost: { backgroundColor: 'transparent', borderColor: 'transparent' },
  numKeyText: { fontSize: ms(24), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary },
  backLink: { flexDirection: 'row', alignItems: 'center', gap: ms(4), justifyContent: 'center', marginTop: ms(6) },
  backLinkText: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: foodColors.textMuted },
  successBody: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  successMessage: { fontSize: ms(13), lineHeight: ms(20), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'center', marginTop: ms(8), paddingHorizontal: ms(8) },
  primaryBtn: { width: '100%', backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center' },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
});
