// New-order alarm for Hemera Business.
// While the app is open and an order is waiting to be accepted, the "new order" sound rings
// every few seconds and a banner shows at the bottom. It stops by itself when the order is
// accepted, rejected or times out. "Silence" stops it for the orders waiting now; a newer
// order rings again. Respects "Order updates" in Notification settings.
// (When the app is closed, the phone push plays the same sound.)
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';

const SOUND = require('../../assets/sounds/new_order.wav');
const WAITING_STATUSES = new Set(['scheduled', 'broadcast', 'pending', 'placed', 'received']);
const RING_EVERY_MS = 4000;          // the sound is about 2 seconds long
const CHECK_EVERY_MS = 15000;
const RECENT_MS = 30 * 60 * 1000;    // only orders from the last 30 minutes ring

type Waiting = { id: string; ref: string };

export function OrderAlarm() {
  const { vendor } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [silenced, setSilenced] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const player = useRef<AudioPlayer | null>(null);
  const channelKey = useRef(`order-alarm-${Math.random().toString(36).slice(2)}`);

  const vendorId = vendor?.id;
  const orderType = vendor?.category === 'ewash' ? 'ewash' : 'echop';

  // Load the sound once.
  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    try {
      player.current = createAudioPlayer(SOUND);
    } catch (e) {
      console.warn('[OrderAlarm] could not load the sound:', e);
    }
    return () => {
      try { player.current?.remove(); } catch {}
      player.current = null;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);

  const check = useCallback(async () => {
    if (!vendorId) { setWaiting([]); return; }
    try {
      const since = new Date(Date.now() - RECENT_MS).toISOString();
      const [ordersRes, dismissedRes, settingsRes] = await Promise.all([
        supabase
          .from('orders')
          .select('id, status, vendor_id, metadata, created_at')
          .eq('order_type', orderType)
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase.from('vendor_order_dismissals').select('order_id').eq('vendor_id', vendorId),
        supabase.from('vendor_notification_settings').select('order_updates').eq('vendor_id', vendorId).maybeSingle(),
      ]);
      setEnabled((settingsRes.data as any)?.order_updates !== false);
      if (ordersRes.error) return;
      const dismissed = new Set(((dismissedRes.data ?? []) as any[]).map((r) => r.order_id));
      const list = ((ordersRes.data ?? []) as any[])
        .filter((o) => WAITING_STATUSES.has(String(o.status ?? '').toLowerCase()))
        .filter((o) => (orderType === 'echop' ? o.vendor_id === vendorId : !o.vendor_id || o.vendor_id === vendorId))
        .filter((o) => !dismissed.has(o.id))
        .map((o) => ({ id: String(o.id), ref: String(o.metadata?.ref ?? String(o.id).slice(0, 8)) }));
      setWaiting(list);
    } catch (e) {
      console.warn('[OrderAlarm] check failed:', e);
    }
  }, [vendorId, orderType]);

  // Check now, every 15 seconds while open, when a push arrives, and when an order changes.
  useEffect(() => {
    if (!vendorId || !appActive) return;
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    const pushSub = Notifications.addNotificationReceivedListener(() => { check(); });
    const channel = supabase
      .channel(`${channelKey.current}-${vendorId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `vendor_id=eq.${vendorId}` }, () => { check(); });
    // E-Wash: new requests have no laundry yet, so also listen for any new E-Wash order (rings at once).
    if (orderType === 'ewash') {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: 'order_type=eq.ewash' }, () => { check(); });
    }
    channel.subscribe();
    return () => {
      clearInterval(timer);
      pushSub.remove();
      supabase.removeChannel(channel);
    };
  }, [vendorId, appActive, check, orderType]);

  const loud = waiting.filter((w) => !silenced.includes(w.id));
  const ringing = appActive && enabled && loud.length > 0;

  useEffect(() => {
    if (!ringing) {
      try { player.current?.pause(); } catch {}
      return;
    }
    const ring = () => {
      const p = player.current;
      if (!p) return;
      p.seekTo(0).catch(() => {}).finally(() => { try { p.play(); } catch {} });
    };
    ring();
    const timer = setInterval(ring, RING_EVERY_MS);
    return () => {
      clearInterval(timer);
      try { player.current?.pause(); } catch {}
    };
  }, [ringing]);

  if (!vendorId || !appActive || waiting.length === 0) return null;

  const first = waiting[0];
  const quiet = loud.length === 0 || !enabled;
  const title = waiting.length === 1 ? 'New order waiting' : `${waiting.length} new orders waiting`;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + ms(84) }]}>
      <View style={[styles.banner, quiet && styles.bannerQuiet]}>
        <Feather name={quiet ? 'bell-off' : 'bell'} size={ms(18)} color="#fff" />
        <TouchableOpacity
          style={styles.textWrap}
          activeOpacity={0.8}
          onPress={() => router.push({ pathname: '/order-details', params: { id: first.id } } as any)}
        >
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Text style={styles.sub} numberOfLines={1}>#{first.ref} · Tap to view and accept</Text>
        </TouchableOpacity>
        {!quiet && (
          <TouchableOpacity
            style={styles.silence}
            activeOpacity={0.8}
            onPress={() => setSilenced((s) => Array.from(new Set([...s, ...waiting.map((w) => w.id)])))}
          >
            <Text style={styles.silenceText}>Silence</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: ms(16), right: ms(16), zIndex: 50, elevation: 50 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ms(10),
    backgroundColor: '#E23A2E',
    borderRadius: ms(16),
    paddingVertical: ms(12),
    paddingLeft: ms(16),
    paddingRight: ms(10),
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  bannerQuiet: { backgroundColor: '#0B1020' },
  textWrap: { flex: 1, minWidth: 0 },
  title: { color: '#fff', fontFamily: fonts.poppins.semiBold, fontSize: ms(14) },
  sub: { color: 'rgba(255,255,255,0.85)', fontFamily: fonts.poppins.regular, fontSize: ms(12), marginTop: ms(1) },
  silence: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: ms(10),
    paddingHorizontal: ms(12),
    paddingVertical: ms(8),
  },
  silenceText: { color: '#fff', fontFamily: fonts.poppins.semiBold, fontSize: ms(12) },
});
