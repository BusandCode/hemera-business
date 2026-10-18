// src/lib/store.ts
// E-Chop store: data access, live status updates, and weekly opening-hours helpers.
// Approval rules live in the database (see supabase/migrations/*store_approval_flow.sql);
// the app only reflects them.
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

export type StoreStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'deleted';

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type DayHours = { open: boolean; from: string; to: string }; // 'HH:MM' 24h
export type WeeklySchedule = Record<DayKey, DayHours>;

export type Store = {
  id: string;
  vendor_id: string;
  name: string;
  description: string | null;
  address: string | null;
  hours: string | null;
  hours_schedule: WeeklySchedule | null;
  status: StoreStatus;
  rejection_reason: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  logo_url: string | null;
  cover_url: string | null;
  cuisines: string[] | null;
  price_level: string | null;
};

export const DESCRIPTION_MAX = 60;

const STORE_COLUMNS =
  'id, vendor_id, name, description, address, hours, hours_schedule, status, rejection_reason, submitted_at, reviewed_at, logo_url, cover_url, cuisines, price_level';

/** Turns database errors like "store_not_approved: Your store…" into the readable part. */
export function friendlyError(message: string | undefined | null): string {
  const m = String(message ?? '').trim();
  if (/stores_one_active_per_vendor|duplicate key/i.test(m)) {
    return 'You already have a store. Delete it first if you want to create a new one.';
  }
  if (/stores_description_len/i.test(m)) return `Description must be ${DESCRIPTION_MAX} characters or less.`;
  const match = m.match(/^[a-z_]+:\s*(.+)$/i);
  return match ? match[1] : m || 'Something went wrong. Please try again.';
}

export async function fetchMyStore(vendorId: string): Promise<Store | null> {
  const { data, error } = await supabase
    .from('stores')
    .select(STORE_COLUMNS)
    .eq('vendor_id', vendorId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error(friendlyError(error.message));
  return (data as Store | null) ?? null;
}

export type StoreInput = {
  name: string;
  description: string;
  address: string;
  schedule: WeeklySchedule;
  /** Public URL of the cover photo; null removes it, undefined leaves it unchanged. */
  coverUrl?: string | null;
  /** Public URL of the logo; null removes it, undefined leaves it unchanged. */
  logoUrl?: string | null;
  cuisines?: string[];
  priceLevel?: string;
};

function toRow(input: StoreInput) {
  return {
    name: input.name.trim(),
    description: input.description.trim().slice(0, DESCRIPTION_MAX) || null,
    address: input.address.trim() || null,
    hours_schedule: input.schedule,
    hours: summarizeSchedule(input.schedule),
    ...(input.coverUrl !== undefined ? { cover_url: input.coverUrl } : {}),
    ...(input.logoUrl !== undefined ? { logo_url: input.logoUrl } : {}),
    ...(input.cuisines !== undefined ? { cuisines: input.cuisines } : {}),
    ...(input.priceLevel !== undefined ? { price_level: input.priceLevel } : {}),
  };
}

const IMAGE_BUCKET = 'product-images';

/** True for a photo picked on the phone that hasn't been uploaded yet. */
export function isLocalImage(uri: string | null | undefined): boolean {
  return !!uri && !/^https?:\/\//i.test(uri);
}

/** Uploads the store cover photo into the partner's own folder and returns its public URL. */
export async function uploadStoreCover(vendorId: string, localUri: string): Promise<string> {
  return uploadStoreImage(vendorId, localUri, 'store-cover');
}

/** Uploads the store logo into the partner's own folder and returns its public URL. */
export async function uploadStoreLogo(vendorId: string, localUri: string): Promise<string> {
  return uploadStoreImage(vendorId, localUri, 'store-logo');
}

async function uploadStoreImage(vendorId: string, localUri: string, prefix: string): Promise<string> {
  const res = await fetch(localUri);
  const body = await res.arrayBuffer();
  if (!body.byteLength) throw new Error('Could not read the selected photo.');

  const rawExt = localUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'jpg';
  const ext = ['png', 'webp', 'heic'].includes(rawExt) ? rawExt : 'jpg';
  const contentType =
    ext === 'png' ? 'image/png' :
    ext === 'webp' ? 'image/webp' :
    ext === 'heic' ? 'image/heic' : 'image/jpeg';

  const path = `${vendorId}/${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage
    .from(IMAGE_BUCKET)
    .upload(path, body, { contentType, upsert: false, cacheControl: '3600' });
  if (error) throw new Error(friendlyError(error.message));

  return supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function createStore(vendorId: string, input: StoreInput): Promise<Store> {
  const { data, error } = await supabase
    .from('stores')
    .insert({ vendor_id: vendorId, ...toRow(input) })
    .select(STORE_COLUMNS)
    .single();
  if (error) throw new Error(friendlyError(error.message));
  return data as Store;
}

export async function updateStore(storeId: string, input: StoreInput): Promise<Store> {
  const { data, error } = await supabase
    .from('stores')
    .update(toRow(input))
    .eq('id', storeId)
    .select(STORE_COLUMNS)
    .single();
  if (error) throw new Error(friendlyError(error.message));
  return data as Store;
}

/** Archives the store (orders and payouts are kept). The partner can then create a new one. */
export async function deleteStore(storeId: string): Promise<void> {
  const { error } = await supabase
    .from('stores')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', storeId);
  if (error) throw new Error(friendlyError(error.message));
}

/**
 * The partner's current store, kept up to date live: when an admin approves or
 * rejects it, the screen updates without a manual refresh.
 */
export function useMyStore(vendorId: string | undefined) {
  const [store, setStore] = useState<Store | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    if (!vendorId) { setStore(null); setLoading(false); return; }
    try {
      const s = await fetchMyStore(vendorId);
      if (mounted.current) { setStore(s); setError(null); }
    } catch (e: any) {
      if (mounted.current) setError(e?.message ?? 'Could not load your store.');
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [vendorId]);

  useEffect(() => {
    mounted.current = true;
    reload();
    if (!vendorId) return () => { mounted.current = false; };

    const channel = supabase
      .channel(`store-${vendorId}-${Math.random().toString(36).slice(2, 10)}`) // unique per screen
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stores', filter: `vendor_id=eq.${vendorId}` },
        () => { reload(); },
      )
      .subscribe();

    return () => {
      mounted.current = false;
      supabase.removeChannel(channel);
    };
  }, [vendorId, reload]);

  return { store, setStore, loading, error, reload };
}

// ---------------------------------------------------------------------------
// Weekly opening hours
// ---------------------------------------------------------------------------
export const DAYS: { key: DayKey; short: string; label: string }[] = [
  { key: 'mon', short: 'Mon', label: 'Monday' },
  { key: 'tue', short: 'Tue', label: 'Tuesday' },
  { key: 'wed', short: 'Wed', label: 'Wednesday' },
  { key: 'thu', short: 'Thu', label: 'Thursday' },
  { key: 'fri', short: 'Fri', label: 'Friday' },
  { key: 'sat', short: 'Sat', label: 'Saturday' },
  { key: 'sun', short: 'Sun', label: 'Sunday' },
];

export function defaultSchedule(): WeeklySchedule {
  const s = {} as WeeklySchedule;
  for (const d of DAYS) s[d.key] = { open: d.key !== 'sun', from: '08:00', to: '21:00' };
  return s;
}

export function normalizeSchedule(raw: unknown): WeeklySchedule {
  const base = defaultSchedule();
  if (!raw || typeof raw !== 'object') return base;
  for (const d of DAYS) {
    const v = (raw as any)[d.key];
    if (v && typeof v === 'object') {
      base[d.key] = {
        open: !!v.open,
        from: isTime(v.from) ? v.from : base[d.key].from,
        to: isTime(v.to) ? v.to : base[d.key].to,
      };
    }
  }
  return base;
}

const isTime = (t: unknown): t is string => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t);
const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** '13:30' → '1:30 PM' */
export function formatTime(t: string): string {
  const h = Number(t.slice(0, 2));
  const m = t.slice(3, 5);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

/** Closing at or before opening means the store closes after midnight. */
export function isOvernight(d: DayHours): boolean {
  return d.open && toMinutes(d.to) <= toMinutes(d.from) && d.to !== d.from;
}

export function formatDayHours(d: DayHours): string {
  if (!d.open) return 'Closed';
  return `${formatTime(d.from)} – ${formatTime(d.to)}${isOvernight(d) ? ' (next day)' : ''}`;
}

/** Problems with the schedule, keyed by day, plus a general one. Empty object = valid. */
export function validateSchedule(s: WeeklySchedule): Partial<Record<DayKey | 'all', string>> {
  const errors: Partial<Record<DayKey | 'all', string>> = {};
  let anyOpen = false;
  for (const d of DAYS) {
    const h = s[d.key];
    if (!h.open) continue;
    anyOpen = true;
    if (h.from === h.to) {
      errors[d.key] = 'Opening and closing time can’t be the same.';
      continue;
    }
    const minutesOpen = (toMinutes(h.to) - toMinutes(h.from) + 1440) % 1440;
    if (minutesOpen < 30) errors[d.key] = 'Open for at least 30 minutes.';
  }
  if (!anyOpen) errors.all = 'Open your store on at least one day.';
  return errors;
}

/** Short text for customers and the admin, e.g. "Mon–Fri 8:00 AM – 9:00 PM · Sat 10:00 AM – 6:00 PM · Sun Closed". */
export function summarizeSchedule(s: WeeklySchedule): string {
  const groups: { start: string; end: string; text: string }[] = [];
  for (const d of DAYS) {
    const text = formatDayHours(s[d.key]);
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.end = d.short;
    else groups.push({ start: d.short, end: d.short, text });
  }
  return groups
    .map((g) => `${g.start === g.end ? g.start : `${g.start}–${g.end}`} ${g.text}`)
    .join(' · ');
}

// ---------------------------------------------------------------------------
// "Approved" carousel: shown once per store after approval, until dismissed.
// ---------------------------------------------------------------------------
const carouselKey = (storeId: string) => `hemera.store.carouselSeen.${storeId}`;

export async function hasSeenApprovedCarousel(storeId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(carouselKey(storeId))) === '1';
  } catch {
    return false;
  }
}

export async function markApprovedCarouselSeen(storeId: string): Promise<void> {
  await AsyncStorage.setItem(carouselKey(storeId), '1').catch(() => {});
}
