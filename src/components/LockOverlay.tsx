import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { View, StyleSheet } from 'react-native';

import { LockScreen } from './LockScreen';
import { ResetPinFlow } from './ResetPinFlow';
import { VendorDialog, type VendorDialogConfig } from './VendorDialog';
import { useLock } from '../context/LockContext';
import { useAuth } from '../context/AuthContext';
import { foodColors } from '../constants/foodColors';

const SWITCH_COVER_MS = 400;

export function LockOverlay() {
  const router = useRouter();
  const { locked, signingOut, pinLoginActive, pinStatusReady, unlock, refreshPinStatus } = useLock();
  const { signOut } = useAuth();
  const [view, setView] = useState<'lock' | 'reset'>('lock');
  const [switching, setSwitching] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);
  const coverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { if (!locked) setView('lock'); }, [locked]);
  useEffect(() => () => { if (coverTimer.current) clearTimeout(coverTimer.current); }, []);

  if (signingOut || switching) {
    return <View style={[StyleSheet.absoluteFill, { backgroundColor: foodColors.background }]} />;
  }
  if (!locked) return null;

  if (!pinStatusReady) {
    return <View style={[StyleSheet.absoluteFill, { backgroundColor: foodColors.background }]} />;
  }

  const goHomeAndUnlock = () => {
    try {
      if (router.canDismiss()) router.dismissAll();
      router.replace('/(tabs)' as any);
    } catch {}
    unlock();
  };

  const switchAccount = async () => {
    setSwitching(true);
    try { await signOut(); } catch {}
    try {
      if (router.canDismiss()) router.dismissAll();
      router.replace('/(auth)/sign-in' as any);
    } catch {}
    coverTimer.current = setTimeout(() => { unlock(); setSwitching(false); }, SWITCH_COVER_MS);
  };

  const handleSwitchAccount = () => {
    setDialog({
      tone: 'confirm',
      title: 'Switch account?',
      message: 'This will sign you out. Continue?',
      primaryLabel: 'Sign out',
      secondaryLabel: 'Cancel',
      onPrimary: switchAccount,
    });
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      {view === 'reset' ? (
        <ResetPinFlow
          onCancel={() => setView('lock')}
          onDone={() => { refreshPinStatus(); goHomeAndUnlock(); }}
        />
      ) : (
        <LockScreen
          key={pinLoginActive ? 'pin' : 'password'}
          onUnlock={goHomeAndUnlock}
          onForgotPin={() => setView('reset')}
          onSwitchAccount={handleSwitchAccount}
          hasPin={pinLoginActive}
        />
      )}

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}
