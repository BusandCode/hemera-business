export type VendorStage =
  | 'new'
  | 'accepted'
  | 'picked-up'
  | 'processing'
  | 'ready'
  | 'out-for-delivery'
  | 'delivered'
  | 'cancelled';

export const VENDOR_FLOW: VendorStage[] = [
  'accepted',
  'picked-up',
  'processing',
  'ready',
  'out-for-delivery',
  'delivered',
];

export const FLOW_META: Record<VendorStage, {
  label: string;
  shortLabel: string;
  description: string;
  icon: string;
  library: 'feather' | 'mci';
}> = {
  'new':              { label: 'New Order',         shortLabel: 'New',        description: 'Waiting to be accepted.',           icon: 'bell',                    library: 'feather' },
  'accepted':         { label: 'Accepted',          shortLabel: 'Accepted',   description: 'You accepted this order.',          icon: 'check',                   library: 'feather' },
  'picked-up':        { label: 'Picked Up',         shortLabel: 'Picked up',  description: 'Laundry collected from the customer.', icon: 'truck-outline',         library: 'mci' },
  'processing':       { label: 'Processing',        shortLabel: 'Processing', description: 'Being washed, dried, and ironed.',  icon: 'washing-machine',         library: 'mci' },
  'ready':            { label: 'Ready',             shortLabel: 'Ready',      description: 'Ready for dispatch.',               icon: 'check-circle-outline',    library: 'mci' },
  'out-for-delivery': { label: 'Out for Delivery',  shortLabel: 'Out',        description: 'On the way back to the customer.',  icon: 'moped-outline',           library: 'mci' },
  'delivered':        { label: 'Delivered',         shortLabel: 'Delivered',  description: 'Completed.',                        icon: 'check-all',               library: 'mci' },
  'cancelled':        { label: 'Cancelled',         shortLabel: 'Cancelled',  description: 'This order was cancelled.',         icon: 'close-circle-outline',    library: 'mci' },
};

export const STATUS_ALIASES: Record<string, VendorStage> = {
  scheduled: 'new',
  broadcast: 'new',
  pending: 'new',
  placed: 'new',
  accepted: 'accepted',
  'picked-up': 'picked-up',
  'pickup-received': 'picked-up',
  processing: 'processing',
  ready: 'ready',
  'ready-for-dispatch': 'ready',
  'out-for-delivery': 'out-for-delivery',
  delivered: 'delivered',
  completed: 'delivered',
  cancelled: 'cancelled',
  cancelled_by_vendor: 'cancelled',
  canceled: 'cancelled',
  rejected: 'cancelled',
};

export function toStage(raw: string | null | undefined): VendorStage {
  const s = String(raw ?? '').toLowerCase().trim();
  return STATUS_ALIASES[s] ?? 'new';
}

export function nextStageOf(stage: VendorStage): VendorStage | null {
  const i = VENDOR_FLOW.indexOf(stage);
  if (i < 0 || i === VENDOR_FLOW.length - 1) return null;
  return VENDOR_FLOW[i + 1];
}

export function advanceLabelFor(stage: VendorStage): string {
  switch (stage) {
    case 'accepted':         return 'Mark picked up';
    case 'picked-up':        return 'Start processing';
    case 'processing':       return 'Mark ready';
    case 'ready':            return 'Send out for delivery';
    case 'out-for-delivery': return 'Mark delivered';
    default:                 return 'Advance';
  }
}
