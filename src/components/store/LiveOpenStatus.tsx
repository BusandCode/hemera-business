// What customers see right now: open (can order) or closed, using Nigeria time on the server.
import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { supabase } from '../../lib/supabase';
import { foodColors } from '../../constants/foodColors';
import { fonts } from '../../constants/typography';
import { ms } from '../../utils/responsive';

type Status = {
  now_lagos: string;
  open_by_hours: boolean;
  accepting_orders: boolean;
  store_status: string;
  orderable: boolean;
};

export function LiveOpenStatus({ refreshKey }: { refreshKey?: string }) {
  const [s, setS] = useState<Status | null>(null);

  const load = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('hemera_my_store_status');
      if (!error && data && typeof data === 'object') setS(data as Status);
    } catch {}
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => {
    const t = setInterval(() => { if (AppState.currentState === 'active') load(); }, 60_000);
    return () => clearInterval(t);
  }, [load]);

  if (!s) return null;

  const open = !!s.orderable;
  const reason = open
    ? 'Customers can order from you now.'
    : !s.accepting_orders
      ? '“Accepting orders” is switched off.'
      : !s.open_by_hours
        ? 'You are outside your opening hours.'
        : 'Your store can’t take orders right now.';

  return (
    <View style={[styles.card, open ? styles.cardOpen : styles.cardClosed]}>
      <View style={[styles.dot, { backgroundColor: open ? foodColors.success : foodColors.textMuted }]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{open ? 'Open for customers' : 'Customers see you as Closed'}</Text>
        <Text style={styles.text}>
          {reason} Nigeria time now: {s.now_lagos}.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: ms(10), alignItems: 'flex-start', borderRadius: ms(14), padding: ms(14), borderWidth: 1, marginBottom: ms(16) },
  cardOpen: { backgroundColor: 'rgba(52,199,89,0.08)', borderColor: 'rgba(52,199,89,0.35)' },
  cardClosed: { backgroundColor: foodColors.surface, borderColor: foodColors.border },
  dot: { width: ms(10), height: ms(10), borderRadius: ms(5), marginTop: ms(5) },
  title: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  text: { fontSize: ms(11.5), lineHeight: ms(17), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
});
