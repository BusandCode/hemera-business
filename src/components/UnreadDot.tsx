// Red dot on the bell when the business has unread notifications.
// Updates live (new notifications), every minute, and whenever the screen comes back
// into view (e.g. after reading them on the Notifications screen).
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { foodColors } from '../constants/foodColors';
import { ms } from '../utils/responsive';

export function useHasUnreadNotifications() {
  const { vendor } = useAuth();
  const vendorId = vendor?.id;
  const [hasUnread, setHasUnread] = useState(false);
  // Each bell (one per tab screen) needs its own live channel name.
  const channelKey = useRef(Math.random().toString(36).slice(2)).current;

  const check = useCallback(async () => {
    if (!vendorId) { setHasUnread(false); return; }
    const { count, error } = await supabase
      .from('vendor_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('vendor_id', vendorId)
      .is('read_at', null);
    if (!error) setHasUnread((count ?? 0) > 0);
  }, [vendorId]);

  useFocusEffect(useCallback(() => { void check(); }, [check]));

  useEffect(() => {
    if (!vendorId) return;
    const channel = supabase
      .channel(`unread-dot-${vendorId}-${channelKey}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'vendor_notifications', filter: `vendor_id=eq.${vendorId}` },
        () => { void check(); }
      )
      .subscribe();
    const timer = setInterval(() => { void check(); }, 60000);
    return () => {
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [vendorId, check, channelKey]);

  return hasUnread;
}

export function UnreadDot({ style }: { style?: StyleProp<ViewStyle> }) {
  const hasUnread = useHasUnreadNotifications();
  return hasUnread ? <View style={[styles.dot, style]} /> : null;
}

const styles = StyleSheet.create({
  dot: {
    position: 'absolute',
    top: ms(8),
    right: ms(9),
    width: ms(8),
    height: ms(8),
    borderRadius: ms(4),
    backgroundColor: foodColors.primary,
    borderWidth: 1.5,
    borderColor: foodColors.surface,
  },
});
