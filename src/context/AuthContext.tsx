// src/context/AuthContext.tsx
import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthError, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { unregisterPartnerPush } from '../lib/pushNotifications';
import { getMyVendor, type Vendor, type CreateVendorInput, createVendor } from '../lib/vendor';

// Registration details are saved on the device until the account has a session.
// With email confirmation ON, signUp returns no session, so the vendor row can
// only be created after the OTP is verified. Saving to storage also survives an
// app restart between "Submit Application" and entering the code.
const PENDING_VENDOR_KEY = 'hemera.vendor.pendingRegistration';
type PendingVendor = { email: string; input: CreateVendorInput };

async function savePendingVendor(p: PendingVendor) {
  await AsyncStorage.setItem(PENDING_VENDOR_KEY, JSON.stringify(p)).catch(() => {});
}
async function readPendingVendor(): Promise<PendingVendor | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_VENDOR_KEY);
    return raw ? (JSON.parse(raw) as PendingVendor) : null;
  } catch {
    return null;
  }
}
async function clearPendingVendor() {
  await AsyncStorage.removeItem(PENDING_VENDOR_KEY).catch(() => {});
}

type VendorLoadResult = { vendor: Vendor | null; error: string | null };

async function loadOrCreateVendorOnce(sessionEmail: string | undefined): Promise<VendorLoadResult> {
  const existing = await getMyVendor();
  if (existing) {
    await clearPendingVendor();
    return { vendor: existing, error: null };
  }
  const pending = await readPendingVendor();
  if (!pending || !sessionEmail || pending.email !== sessionEmail.trim().toLowerCase()) {
    console.log('[Auth] no vendor row and no saved registration for', sessionEmail);
    return { vendor: null, error: null };
  }
  try {
    console.log('[Auth] creating vendor row for', sessionEmail);
    const created = await createVendor(pending.input);
    await clearPendingVendor();
    return { vendor: created, error: null };
  } catch (e: any) {
    console.warn('[Auth] createVendor failed:', e?.message ?? e);
    // Another path may have created it at the same moment.
    const again = await getMyVendor().catch(() => null);
    return { vendor: again, error: again ? null : String(e?.message ?? 'Unknown error') };
  }
}

// Session listeners, the vendor loader and verifyOtp can all ask at once.
// Share one in-flight call so the vendor row is never inserted twice.
let inflightVendorLoad: Promise<VendorLoadResult> | null = null;
function loadOrCreateVendorDetailed(sessionEmail: string | undefined): Promise<VendorLoadResult> {
  if (!inflightVendorLoad) {
    inflightVendorLoad = loadOrCreateVendorOnce(sessionEmail).finally(() => {
      inflightVendorLoad = null;
    });
  }
  return inflightVendorLoad;
}

/** Load the vendor row; if there is none yet but this device has a pending registration for this email, create it. */
async function loadOrCreateVendor(sessionEmail: string | undefined): Promise<Vendor | null> {
  return (await loadOrCreateVendorDetailed(sessionEmail)).vendor;
}

type RegisterDetails = {
  email: string;
  password: string;
  fullName: string;
  applicantName?: string;
} & CreateVendorInput;

type AuthContextType = {
  session: Session | null;
  vendor: Vendor | null;
  /** True when Hemera deleted (suspended) this partner account: the app shows "Account suspended". */
  accountSuspended: boolean;
  loading: boolean;
  vendorLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (details: RegisterDetails) => Promise<boolean>;
  verifyOtp: (email: string, token: string) => Promise<void>;
  resendOtp: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshVendor: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isDeadSessionError(error: AuthError | null): boolean {
  if (!error) return false;
  const code = ((error as any).code ?? '').toString();
  const msg = (error.message ?? '').toLowerCase();
  return (
    error.status === 401 ||
    error.status === 403 ||
    code === 'user_not_found' ||
    code === 'user_banned' ||
    code === 'session_not_found' ||
    code === 'refresh_token_not_found' ||
    code === 'bad_jwt' ||
    msg.includes('session not found') ||
    msg.includes('invalid refresh token')
  );
}

let __authRenderCount = 0;
/** 'customer' when this email belongs to a Hemera customer account. null if it can't be checked. */
async function accountKind(): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc('hemera_account_kind');
    if (error) return null;
    return typeof data === 'string' ? data : null;
  } catch {
    return null;
  }
}

const CUSTOMER_ACCOUNT_MESSAGE =
  'This email is used on the Hemera customer app. Please sign in or register your business with a different email.';

export function AuthProvider({ children }: { children: ReactNode }) {
  __authRenderCount++;
  if (__authRenderCount % 20 === 0) console.log('[AuthProvider] render #', __authRenderCount);
  const [session, setSession] = useState<Session | null>(null);
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [loading, setLoading] = useState(true);
  const [vendorLoading, setVendorLoading] = useState(false);
  const [accountSuspended, setAccountSuspended] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    (async () => {
      const { data: { session: stored } } = await supabase.auth.getSession();
      if (!active) return;

      if (stored) {
        const { error } = await supabase.auth.getUser();
        if (!active) return;
        if (isDeadSessionError(error)) {
          await supabase.auth.signOut({ scope: 'local' });
          setSession(null);
        } else if ((await accountKind()) === 'customer') {
          // A Hemera customer account can't use Hemera Business.
          await supabase.auth.signOut({ scope: 'local' });
          setSession(null);
        } else {
          setSession(stored);
        }
      } else {
        setSession(null);
      }
      setLoading(false);

      const { data: listener } = supabase.auth.onAuthStateChange((_e, next) => {
        setSession(next);
      });
      unsubscribe = () => listener.subscription.unsubscribe();
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!session) {
      setVendor(null);
      return;
    }
    let cancelled = false;
    setVendorLoading(true);
    (async () => {
      try {
        const v = await loadOrCreateVendor(session.user.email);
        if (!cancelled) setVendor(v);
      } catch (e) {
        console.warn('[Auth] could not load vendor row:', e);
        if (!cancelled) setVendor(null);
      } finally {
        if (!cancelled) setVendorLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user.id]);

  useEffect(() => {
    if (!session) return;
    const check = async () => {
      const { error } = await supabase.auth.getUser();
      if (isDeadSessionError(error)) {
        await supabase.auth.signOut({ scope: 'local' });
        setSession(null);
      }
    };
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
  }, [session?.user.id]);

  // Keep the partner record fresh (e.g. Hemera approves the account) without restarting the app.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const tick = async () => {
      if (AppState.currentState !== 'active') return;
      try {
        const v = await getMyVendor();
        if (!cancelled && v) setVendor((cur) => (cur && JSON.stringify(cur) === JSON.stringify(v) ? cur : v));
      } catch {
        // offline: try again next time
      }
    };
    const t = setInterval(tick, 30_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') tick();
    });
    return () => {
      cancelled = true;
      clearInterval(t);
      sub.remove();
    };
  }, [session?.user.id]);

  // Hemera can delete (suspend) a partner account. Check after sign-in and whenever the app comes back.
  useEffect(() => {
    if (!session) {
      setAccountSuspended(false);
      return;
    }
    let cancelled = false;
    const check = async () => {
      try {
        const { data, error } = await supabase.rpc('hemera_my_partner_state');
        if (!cancelled && !error) setAccountSuspended(data === 'deleted');
      } catch {
        // offline: keep the last answer
      }
    };
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [session?.user.id, vendor?.status]);

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if ((await accountKind()) === 'customer') {
      await supabase.auth.signOut({ scope: 'local' });
      setSession(null);
      throw new Error(CUSTOMER_ACCOUNT_MESSAGE);
    }
    setSession(data.session);
  };

  const signUp = async ({ email, password, fullName, applicantName, ...vendorInput }: RegisterDetails) => {
    const normalizedEmail = email.trim().toLowerCase();

    // An email already used on the Hemera customer app can't become a partner account.
    // Check before anything is created.
    const { data: emailKind } = await supabase.rpc('hemera_email_kind', { p_email: normalizedEmail });
    if (emailKind === 'customer') {
      throw new Error('This email is already used on the Hemera customer app. Please register your business with a different email.');
    }

    // Save BEFORE calling signUp: Supabase can fire SIGNED_IN (and so the vendor
    // loader above) before signUp() resolves.
    await savePendingVendor({
      email: normalizedEmail,
      input: {
        businessName: vendorInput.businessName,
        category: vendorInput.category,
        businessPhone: vendorInput.businessPhone,
        businessEmail: vendorInput.businessEmail,
        address: vendorInput.address,
        state: vendorInput.state,
        lga: vendorInput.lga,
        applicantName: applicantName ?? fullName,
      },
    });

    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: { data: { full_name: fullName, role: 'vendor', business_name: vendorInput.businessName, category: vendorInput.category } },
    });
    if (error) {
      await clearPendingVendor();
      throw error;
    }

    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      await clearPendingVendor();
      const err = new Error('User already registered') as Error & { code?: string };
      err.code = 'user_already_exists';
      throw err;
    }

    // With a session, the vendor loader creates the row now.
    // Without one (email confirmation ON), it runs after verifyOtp.
    setSession(data.session);
    return !!data.session;
  };

  const verifyOtp = async (email: string, token: string) => {
    const { data, error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token,
      type: 'signup',
    });
    if (error) throw error;
    if (!data.session) {
      const err = new Error('Token has expired or is invalid') as Error & { code?: string };
      err.code = 'otp_expired';
      throw err;
    }

    // The email is verified and Supabase now holds the session, so create the
    // business profile here and report any failure on the OTP screen instead
    // of silently sending the user back to Register.
    const { vendor: v, error: vendorError } = await loadOrCreateVendorDetailed(data.session.user.email);
    if (!v) {
      setSession(data.session);
      throw new Error(
        vendorError
          ? `Your email is verified, but we couldn't create your business profile: ${vendorError}`
          : 'Your email is verified, but your registration details were not found on this device. Please fill the form again.'
      );
    }
    setVendor(v);
    setSession(data.session);
  };

  const resendOtp = async (email: string) => {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
    });
    if (error) throw error;
  };

  const signOut = async () => {
    await unregisterPartnerPush();   // this phone stops getting this partner's alerts
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.warn('[Auth] sign-out failed, clearing locally:', error);
      await supabase.auth.signOut({ scope: 'local' });
    }
    setSession(null);
    setVendor(null);
  };

  const refreshVendor = async () => {
    if (!session) return;
    setVendorLoading(true);
    try {
      const v = await loadOrCreateVendor(session.user.email);
      setVendor(v);
    } finally {
      setVendorLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        vendor,
        accountSuspended,
        loading,
        vendorLoading,
        signIn,
        signUp,
        verifyOtp,
        resendOtp,
        signOut,
        refreshVendor,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}