import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';

import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';

export const LOCK_AFTER_MS = 20 * 1000;
export const SIGN_OUT_AFTER_MS = 5 * 24 * 60 * 60 * 1000;

const LEFT_AT_KEY = 'hemera.vendor.leftAt';
const PIN_STATUS_KEY_PREFIX = 'hemera.vendor.pinStatus.';
const PIN_STATUS_WAIT_MS = 2500;

type LockContextValue = {
  locked: boolean;
  signingOut: boolean;
  hasPin: boolean | null;
  pinLoginActive: boolean;
  pinStatusReady: boolean;
  unlock: () => void;
  lockNow: () => void;
  refreshPinStatus: () => Promise<void>;
  skipNextLock: () => void;
};

const LockContext = createContext<LockContextValue | undefined>(undefined);

export function LockProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { session, loading, signOut } = useAuth();
  const userId = session?.user.id ?? null;

  const [locked, setLocked] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [pinLoginEnabled, setPinLoginEnabled] = useState(false);
  const [pinStatusReady, setPinStatusReady] = useState(false);

  const leftAtRef = useRef<number | null>(null);
  const skipNextRef = useRef(false);
  const bootHandledRef = useRef(false);
  const statusLoadedRef = useRef(false);

  const refreshPinStatus = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_pin_status');
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      const exists = row?.has_pin === true;
      const enabled = exists && row?.pin_login_enabled === true;
      statusLoadedRef.current = true;
      setHasPin(exists);
      setPinLoginEnabled(enabled);
      if (userId) {
        AsyncStorage.setItem(
          PIN_STATUS_KEY_PREFIX + userId,
          JSON.stringify({ hasPin: exists, pinLoginEnabled: enabled })
        ).catch(() => {});
      }
    } catch {
      // offline — keep last known
    } finally {
      setPinStatusReady(true);
    }
  }, [userId]);

  const lockNow = useCallback(() => setLocked(true), []);
  const unlock = useCallback(() => setLocked(false), []);
  const skipNextLock = useCallback(() => { skipNextRef.current = true; }, []);

  const expireSession = useCallback(async () => {
    setSigningOut(true);
    setLocked(false);
    try {
      await signOut();
    } catch {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    }
    try {
      router.replace('/(auth)/sign-in' as any);
    } catch {}
    setSigningOut(false);
  }, [signOut, router]);

  const expireRef = useRef(expireSession);
  expireRef.current = expireSession;

  useEffect(() => {
    if (loading || bootHandledRef.current) return;
    bootHandledRef.current = true;
    if (!session) return;

    setLocked(true);
    (async () => {
      const raw = await AsyncStorage.getItem(LEFT_AT_KEY).catch(() => null);
      await AsyncStorage.removeItem(LEFT_AT_KEY).catch(() => {});
      const leftAt = Number(raw);
      if (raw && Number.isFinite(leftAt) && Date.now() - leftAt >= SIGN_OUT_AFTER_MS) {
        expireRef.current();
      }
    })();
  }, [loading, session]);

  useEffect(() => {
    if (!userId) {
      leftAtRef.current = null;
      skipNextRef.current = false;
      statusLoadedRef.current = false;
      setHasPin(null);
      setPinLoginEnabled(false);
      setPinStatusReady(false);
      setLocked(false);
      AsyncStorage.removeItem(LEFT_AT_KEY).catch(() => {});
      return;
    }

    let cancelled = false;
    statusLoadedRef.current = false;

    (async () => {
      try {
        const raw = await AsyncStorage.getItem(PIN_STATUS_KEY_PREFIX + userId);
        if (!raw || cancelled || statusLoadedRef.current) return;
        const cached = JSON.parse(raw) as { hasPin?: boolean; pinLoginEnabled?: boolean };
        const exists = cached.hasPin === true;
        setHasPin(exists);
        setPinLoginEnabled(exists && cached.pinLoginEnabled === true);
        setPinStatusReady(true);
      } catch {}
    })();

    refreshPinStatus();
    const waitTimer = setTimeout(() => setPinStatusReady(true), PIN_STATUS_WAIT_MS);

    const handle = (next: AppStateStatus) => {
      if (next === 'background') {
        if (leftAtRef.current === null) {
          const now = Date.now();
          leftAtRef.current = now;
          AsyncStorage.setItem(LEFT_AT_KEY, String(now)).catch(() => {});
        }
        refreshPinStatus();
        return;
      }
      if (next === 'active') {
        const leftAt = leftAtRef.current;
        const skip = skipNextRef.current;
        leftAtRef.current = null;
        skipNextRef.current = false;
        AsyncStorage.removeItem(LEFT_AT_KEY).catch(() => {});
        if (leftAt !== null) {
          const away = Date.now() - leftAt;
          if (away >= SIGN_OUT_AFTER_MS) { expireRef.current(); return; }
          if (away >= LOCK_AFTER_MS && !skip) setLocked(true);
        }
        refreshPinStatus();
      }
    };

    const sub = AppState.addEventListener('change', handle);
    return () => { cancelled = true; clearTimeout(waitTimer); sub.remove(); };
  }, [userId, refreshPinStatus]);

  const pinLoginActive = hasPin === true && pinLoginEnabled;

  const value = useMemo<LockContextValue>(
    () => ({ locked, signingOut, hasPin, pinLoginActive, pinStatusReady, unlock, lockNow, refreshPinStatus, skipNextLock }),
    [locked, signingOut, hasPin, pinLoginActive, pinStatusReady, unlock, lockNow, refreshPinStatus, skipNextLock]
  );

  return <LockContext.Provider value={value}>{children}</LockContext.Provider>;
}

export function useLock() {
  const ctx = useContext(LockContext);
  if (!ctx) throw new Error('useLock must be used inside LockProvider');
  return ctx;
}
