import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';

type AvailabilityContextValue = {
  accepting: boolean;
  busy: boolean;
  ready: boolean;
  setAccepting: (next: boolean) => Promise<void>;
  refresh: () => Promise<void>;
};

const AvailabilityContext = createContext<AvailabilityContextValue | undefined>(undefined);

export function AvailabilityProvider({ children }: { children: ReactNode }) {
  const { vendor, refreshVendor } = useAuth();
  const [accepting, setAcceptingState] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  // Keep local state in sync whenever the vendor row updates (login, pull-to-refresh, services screen).
  useEffect(() => {
    if (!vendor) {
      setAcceptingState(true);
      setReady(false);
      return;
    }
    setAcceptingState(!!vendor.accepting_orders);
    setReady(true);
  }, [vendor?.id, vendor?.accepting_orders]);

  const setAccepting = useCallback(
    async (next: boolean) => {
      if (!vendor || busy) return;
      const previous = accepting;
      setAcceptingState(next);
      setBusy(true);
      try {
        const { error } = await supabase
          .from('vendors')
          .update({ accepting_orders: next })
          .eq('id', vendor.id);
        if (error) {
          setAcceptingState(previous);
          console.warn('[availability] update failed', error.message);
          return;
        }
        await refreshVendor();
      } finally {
        setBusy(false);
      }
    },
    [vendor?.id, busy, accepting, refreshVendor]
  );

  const refresh = useCallback(async () => {
    await refreshVendor();
  }, [refreshVendor]);

  const value = useMemo<AvailabilityContextValue>(
    () => ({ accepting, busy, ready, setAccepting, refresh }),
    [accepting, busy, ready, setAccepting, refresh]
  );

  return (
    <AvailabilityContext.Provider value={value}>
      {children}
    </AvailabilityContext.Provider>
  );
}

export function useAvailability() {
  const ctx = useContext(AvailabilityContext);
  if (!ctx) throw new Error('useAvailability must be used inside AvailabilityProvider');
  return ctx;
}
