// Order steps in the partner app. E-Chop (food) and E-Wash (laundry) have different steps.
//
// E-Chop (restaurant): New → Accepted → Preparing → Ready → Handed to rider.
//   After "Handed to rider" Hemera delivers and updates the order.
// E-Wash (laundry): Accept → Hemera's rider collects it from the customer and brings it
//   to you (Hemera marks "Picked up" and "Received") → Processing → Ready.
//   After "Ready" Hemera delivers it back and updates the order.

export type VendorStage =
  | 'new'
  | 'accepted'
  | 'preparing'
  | 'picked-up'
  | 'at-laundry'
  | 'processing'
  | 'ready'
  | 'out-for-delivery'
  | 'delivered'
  | 'cancelled';

export type OrderKind = 'echop' | 'ewash';

/** E-Wash steps. Kept under the old name for screens that use it directly. */
export const VENDOR_FLOW: VendorStage[] = [
  'accepted',
  'picked-up',
  'at-laundry',
  'processing',
  'ready',
  'out-for-delivery',
  'delivered',
];

/** E-Chop steps, matching what the customer sees. */
export const ECHOP_FLOW: VendorStage[] = [
  'accepted',
  'preparing',
  'ready',
  'picked-up',
  'out-for-delivery',
  'delivered',
];

export function kindOf(orderType: string | null | undefined): OrderKind {
  return orderType === 'echop' ? 'echop' : 'ewash';
}

export function flowFor(orderType: string | null | undefined): VendorStage[] {
  return kindOf(orderType) === 'echop' ? ECHOP_FLOW : VENDOR_FLOW;
}

type StageMeta = {
  label: string;
  shortLabel: string;
  description: string;
  icon: string;
  library: 'feather' | 'mci';
};

export const FLOW_META: Record<VendorStage, StageMeta> = {
  'new':              { label: 'New Order',         shortLabel: 'New',        description: 'Waiting to be accepted.',                       icon: 'bell',                 library: 'feather' },
  'accepted':         { label: 'Accepted',          shortLabel: 'Accepted',   description: 'You accepted this order.',                      icon: 'check',                library: 'feather' },
  'preparing':        { label: 'Preparing',         shortLabel: 'Preparing',  description: 'The food is being prepared.',                   icon: 'chef-hat',             library: 'mci' },
  'picked-up':        { label: 'Picked Up',         shortLabel: 'Picked up',  description: "Hemera's rider collected it from the customer.", icon: 'truck-outline',       library: 'mci' },
  'at-laundry':       { label: 'Received',          shortLabel: 'Received',   description: "Hemera's rider brought the laundry to you.",    icon: 'package-variant',      library: 'mci' },
  'processing':       { label: 'Processing',        shortLabel: 'Processing', description: 'Being washed, dried, and ironed.',              icon: 'washing-machine',      library: 'mci' },
  'ready':            { label: 'Ready',             shortLabel: 'Ready',      description: 'Clean and ready. Hemera delivers it back.',     icon: 'check-circle-outline', library: 'mci' },
  'out-for-delivery': { label: 'Out for Delivery',  shortLabel: 'Out',        description: 'On the way back to the customer.',              icon: 'moped-outline',        library: 'mci' },
  'delivered':        { label: 'Delivered',         shortLabel: 'Delivered',  description: 'Completed.',                                    icon: 'check-all',            library: 'mci' },
  'cancelled':        { label: 'Cancelled',         shortLabel: 'Cancelled',  description: 'This order was cancelled.',                     icon: 'close-circle-outline', library: 'mci' },
};

/** E-Chop wording where it differs from laundry. */
const ECHOP_META: Partial<Record<VendorStage, Partial<StageMeta>>> = {
  'accepted':         { description: 'You accepted this order.' },
  'ready':            { description: 'Food is packed and ready for the Hemera rider.' },
  'picked-up':        { label: 'Handed to Rider', shortLabel: 'With rider', description: 'You handed the food to the Hemera rider.', icon: 'moped-outline' },
  'out-for-delivery': { description: 'On the way to the customer.' },
  'delivered':        { description: 'Delivered to the customer.' },
};

export function metaFor(stage: VendorStage, orderType?: string | null): StageMeta {
  const base = FLOW_META[stage];
  return kindOf(orderType) === 'echop' ? { ...base, ...(ECHOP_META[stage] ?? {}) } : base;
}

export const STATUS_ALIASES: Record<string, VendorStage> = {
  scheduled: 'new',
  broadcast: 'new',
  pending: 'new',
  placed: 'new',
  received: 'new',
  accepted: 'accepted',
  confirmed: 'accepted',
  approved: 'accepted',
  preparing: 'preparing',
  'picked-up': 'picked-up',
  picked_up: 'picked-up',
  handed_over: 'picked-up',
  'pickup-received': 'picked-up',
  at_laundry: 'at-laundry',
  'at-laundry': 'at-laundry',
  processing: 'processing',
  ready: 'ready',
  'ready-for-dispatch': 'ready',
  'out-for-delivery': 'out-for-delivery',
  out_for_delivery: 'out-for-delivery',
  delivered: 'delivered',
  completed: 'delivered',
  cancelled: 'cancelled',
  cancelled_by_vendor: 'cancelled',
  canceled: 'cancelled',
  rejected: 'cancelled',
  timed_out: 'cancelled',
};

export function toStage(raw: string | null | undefined): VendorStage {
  const s = String(raw ?? '').toLowerCase().trim();
  return STATUS_ALIASES[s] ?? 'new';
}

/**
 * The next step the partner can set, or null when they can't change it.
 * E-Chop: New → Accepted → Preparing → Ready → Handed to rider.
 * E-Wash: (after Hemera brings the laundry) → Processing → Ready.
 */
export function nextStageOf(stage: VendorStage, orderType?: string | null): VendorStage | null {
  if (kindOf(orderType) === 'echop') {
    if (stage === 'new') return 'accepted';
    if (stage === 'accepted') return 'preparing';
    if (stage === 'preparing') return 'ready';
    if (stage === 'ready') return 'picked-up';
    return null;
  }
  if (stage === 'picked-up' || stage === 'at-laundry') return 'processing';
  if (stage === 'processing') return 'ready';
  return null;
}

/** Orders that are with Hemera now (the partner can't change them). */
export function isWithHemera(stage: VendorStage, orderType?: string | null): boolean {
  return kindOf(orderType) === 'echop'
    ? ['picked-up', 'out-for-delivery', 'delivered'].includes(stage)
    : ['ready', 'out-for-delivery', 'delivered'].includes(stage);
}

/** E-Wash: accepted, waiting for Hemera's rider to bring the laundry. */
export function isWaitingForRider(stage: VendorStage, orderType?: string | null): boolean {
  return kindOf(orderType) === 'ewash' && stage === 'accepted';
}

export function advanceLabelFor(stage: VendorStage, orderType?: string | null): string {
  if (kindOf(orderType) === 'echop') {
    switch (stage) {
      case 'new':       return 'Accept order';
      case 'accepted':  return 'Start preparing';
      case 'preparing': return 'Mark ready for pickup';
      case 'ready':     return 'Handed to rider';
      default:          return 'Advance';
    }
  }
  switch (stage) {
    case 'picked-up':
    case 'at-laundry':  return 'Start processing';
    case 'processing':  return 'Mark ready for delivery';
    default:            return 'Advance';
  }
}
