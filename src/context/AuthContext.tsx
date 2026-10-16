// src/context/AuthContext.tsx
import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { AuthError, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { getMyVendor, type Vendor, type CreateVendorInput, createVendor } from '../lib/vendor';

type RegisterDetails = {
  email: string;
  password: string;
  fullName: string;
  applicantName?: string;
} & CreateVendorInput;

type AuthContextType = {
  session: Session | null;
  vendor: Vendor | null;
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
export function AuthProvider({ children }: { children: ReactNode }) {
  __authRenderCount++;
  if (__authRenderCount % 20 === 0) console.log('[AuthProvider] render #', __authRenderCount);
  const [session, setSession] = useState<Session | null>(null);
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [loading, setLoading] = useState(true);
  const [vendorLoading, setVendorLoading] = useState(false);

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
        const v = await getMyVendor();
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

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    setSession(data.session);
  };

  const signUp = async ({ email, password, fullName, ...vendorInput }: RegisterDetails) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: { data: { full_name: fullName, role: 'vendor', business_name: vendorInput.businessName, category: vendorInput.category } },
    });
    if (error) throw error;

    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      const err = new Error('User already registered') as Error & { code?: string };
      err.code = 'user_already_exists';
      throw err;
    }

    setSession(data.session);

    // Create the vendor row immediately, whether or not the session exists yet.
    // With email confirmation ON, data.session is null but data.user.id is valid;
    // we still need the vendor row so the admin can approve the application.
    if (data.user?.id) {
      try {
        await createVendor({
          businessName: vendorInput.businessName,
          category: vendorInput.category,
          businessPhone: vendorInput.businessPhone,
          businessEmail: vendorInput.businessEmail,
          address: vendorInput.address,
          state: vendorInput.state,
          lga: vendorInput.lga,
          applicantName: applicantName ?? fullName,
        });
      } catch (e) {
        console.warn('[Auth] createVendor failed:', e);
      }

      if (data.session) {
        const v = await getMyVendor();
        setVendor(v);
      }
    }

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
      const v = await getMyVendor();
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
