import { useAuth } from '../context/AuthContext';

export type VendorAccess = {
  /** true when the vendor row exists and its status is 'active'. */
  approved: boolean;
  /** true when signed in but waiting for admin approval. */
  pending: boolean;
  /** true when the account has been suspended or rejected. */
  blocked: boolean;
  /** Human-friendly label for the current state. */
  label: 'active' | 'pending' | 'suspended' | 'rejected' | 'unknown';
};

export function useVendorAccess(): VendorAccess {
  const { vendor } = useAuth();
  const status = vendor?.status ?? 'pending';
  const approved = status === 'active';
  const pending = status === 'pending';
  const blocked = status === 'suspended' || status === 'rejected';
  return { approved, pending, blocked, label: status };
}
