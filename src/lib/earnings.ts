import { supabase } from './supabase';
import { formatNaira } from './vendor';
import { toStage } from '../components/orders/statusFlow';

export type EarningsSummary = {
  /** Sum of completed (delivered) orders. */
  earnedKobo: number;
  /** Payout requests not yet settled (pending / processing). */
  pendingKobo: number;
  /** Payouts already sent to the vendor. */
  paidOutKobo: number;
  /** earned − paid out − pending, never below zero. */
  availableKobo: number;
};

export const EMPTY_EARNINGS: EarningsSummary = {
  earnedKobo: 0,
  pendingKobo: 0,
  paidOutKobo: 0,
  availableKobo: 0,
};

const PAID_PAYOUT_STATUSES = ['paid'];
const PENDING_PAYOUT_STATUSES = ['pending', 'processing'];

export async function getVendorEarnings(vendorId: string): Promise<EarningsSummary> {
  const [ordersRes, payoutsRes] = await Promise.all([
    supabase.from('orders').select('total_kobo, payout_kobo, status').eq('vendor_id', vendorId),
    supabase.from('vendor_payouts').select('amount_kobo, status').eq('vendor_id', vendorId),
  ]);
  if (ordersRes.error) throw new Error(ordersRes.error.message);
  if (payoutsRes.error) throw new Error(payoutsRes.error.message);

  let earnedKobo = 0;
  for (const o of (ordersRes.data ?? []) as { total_kobo: number | null; payout_kobo?: number | null; status: string | null }[]) {
    // Only finished orders count. Uses the same status aliases as the order timeline,
    // so 'completed' and 'delivered' are treated alike and cancelled orders never count.
    // What you are owed for the order (your food minus Hemera's commission); older orders: the order total.
    if (toStage(o.status) === 'delivered') earnedKobo += Number(o.payout_kobo ?? o.total_kobo ?? 0);
  }

  let paidOutKobo = 0;
  let pendingKobo = 0;
  for (const p of (payoutsRes.data ?? []) as { amount_kobo: number | null; status: string | null }[]) {
    const s = String(p.status ?? '').toLowerCase();
    if (PAID_PAYOUT_STATUSES.includes(s)) paidOutKobo += Number(p.amount_kobo ?? 0);
    else if (PENDING_PAYOUT_STATUSES.includes(s)) pendingKobo += Number(p.amount_kobo ?? 0);
  }

  return {
    earnedKobo,
    pendingKobo,
    paidOutKobo,
    availableKobo: Math.max(0, earnedKobo - paidOutKobo - pendingKobo),
  };
}

/** Format a kobo amount as whole naira, e.g. 350000 → "₦3,500". */
export function formatKobo(kobo: number): string {
  return formatNaira(Math.round(kobo / 100));
}