import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';

type NotifKind = 'order' | 'payout' | 'store' | 'system';

type Notif = {
  id: string;
  title: string;
  body: string;
  kind: NotifKind;
  created_at: string;
  read_at: string | null;
};

type Action = { label: string; icon: keyof typeof Feather.glyphMap; route: string };

const KIND_META: Record<NotifKind, { label: string; icon: keyof typeof Feather.glyphMap }> = {
  order:  { label: 'Order update',  icon: 'package' },
  payout: { label: 'Payout update', icon: 'arrow-up-circle' },
  store:  { label: 'Store update',  icon: 'shopping-bag' },
  system: { label: 'Account',       icon: 'bell' },
};

/** The one thing the partner most likely wants to do after reading this. */
function primaryActionFor(n: Notif, isEwash: boolean): Action | null {
  const title = n.title.toLowerCase();
  if (title.includes('approved') && !title.includes('not approved')) {
    return isEwash
      ? { label: 'Turn on accepting orders', icon: 'toggle-right', route: '/(tabs)/services' }
      : { label: 'Create your store', icon: 'shopping-bag', route: '/store' };
  }
  if (title.includes('not approved')) {
    return { label: 'Contact support', icon: 'headphones', route: '/contact-support' };
  }
  switch (n.kind) {
    case 'order':  return { label: 'View orders', icon: 'package', route: '/(tabs)/orders' };
    case 'payout': return { label: 'View earnings', icon: 'bar-chart-2', route: '/(tabs)/earnings' };
    case 'store':  return { label: 'Open store', icon: 'shopping-bag', route: '/store' };
    default:       return null;
  }
}

export default function NotificationDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { vendor } = useAuth();
  const isEwash = vendor?.category === 'ewash';

  const [notif, setNotif] = useState<Notif | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) { setLoading(false); return; }
    const { data, error } = await supabase
      .from('vendor_notifications')
      .select('id, title, body, kind, created_at, read_at')
      .eq('id', String(id))
      .maybeSingle();
    if (error) console.warn('[notification-details] load failed', error.message);
    const row = (data as Notif | null) ?? null;
    setNotif(row);
    setLoading(false);

    // Opening it counts as reading it.
    if (row && !row.read_at) {
      const { error: readError } = await supabase
        .from('vendor_notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('id', row.id);
      if (readError) console.warn('[notification-details] mark read failed', readError.message);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const header = (
    <View style={styles.header}>
      <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
        <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Notification</Text>
      <View style={styles.backBtn} />
    </View>
  );

  if (loading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
        <StatusBar style="dark" />
        {header}
        <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(40) }} />
      </View>
    );
  }

  if (!notif) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
        <StatusBar style="dark" />
        {header}
        <View style={styles.missing}>
          <View style={styles.missingIcon}>
            <Feather name="bell-off" size={ms(22)} color={foodColors.textMuted} />
          </View>
          <Text style={styles.missingTitle}>Notification not found</Text>
          <Text style={styles.missingText}>It may have been removed.</Text>
          <TouchableOpacity style={styles.missingBtn} onPress={() => router.back()} activeOpacity={0.85}>
            <Text style={styles.missingBtnText}>Back to notifications</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const meta = KIND_META[notif.kind] ?? KIND_META.system;
  const action = primaryActionFor(notif, isEwash);
  const created = new Date(notif.created_at);
  const dateText = created.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const timeText = created.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const isRejection = notif.title.toLowerCase().includes('not approved');

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={{ paddingTop: insets.top + 8 }}>{header}</View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + (action ? ms(170) : ms(110)) }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <View style={styles.heroGlow} />
          <View style={styles.heroTop}>
            <View style={[styles.heroIcon, isRejection && { backgroundColor: '#5A5651' }]}>
              <Feather name={isRejection ? 'alert-circle' : meta.icon} size={ms(20)} color="#fff" />
            </View>
            <View style={styles.heroPill}>
              <Text style={styles.heroPillText}>{meta.label}</Text>
            </View>
          </View>
          <Text style={styles.heroTitle}>{notif.title}</Text>
          <View style={styles.heroMetaRow}>
            <Feather name="clock" size={ms(12)} color="rgba(255,255,255,0.6)" />
            <Text style={styles.heroMeta}>{dateText} · {timeText}</Text>
          </View>
        </View>

        <Text style={styles.sectionLabel}>MESSAGE</Text>
        <View style={styles.card}>
          <Text style={styles.bodyText} selectable>{notif.body}</Text>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + ms(14) }]}>
        {action && (
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => router.push(action.route as any)}
            activeOpacity={0.9}
          >
            <Feather name={action.icon} size={ms(16)} color="#fff" />
            <Text style={styles.primaryBtnText}>{action.label}</Text>
          </TouchableOpacity>
        )}
        {action?.route !== '/contact-support' && (
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => router.push('/contact-support' as any)}
            activeOpacity={0.85}
          >
            <Text style={styles.secondaryBtnText}>Need help? Contact support</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: ms(20), paddingBottom: ms(12),
  },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  hero: {
    backgroundColor: foodColors.primaryDark, borderRadius: ms(22),
    padding: ms(20), overflow: 'hidden', marginBottom: ms(22),
  },
  heroGlow: {
    position: 'absolute', top: -ms(60), right: -ms(50),
    width: ms(200), height: ms(200), borderRadius: ms(100),
    backgroundColor: 'rgba(226,58,46,0.32)',
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(16) },
  heroIcon: {
    width: ms(42), height: ms(42), borderRadius: ms(14),
    backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center',
  },
  heroPill: { paddingHorizontal: ms(10), paddingVertical: ms(5), borderRadius: ms(999), backgroundColor: 'rgba(255,255,255,0.14)' },
  heroPillText: { fontSize: ms(10.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  heroTitle: { fontSize: ms(20), lineHeight: ms(27), fontFamily: fonts.poppins.bold, color: '#fff' },
  heroMetaRow: { flexDirection: 'row', alignItems: 'center', gap: ms(6), marginTop: ms(10) },
  heroMeta: { flexShrink: 1, fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)' },

  sectionLabel: { fontSize: ms(10.5), letterSpacing: 0.6, fontFamily: fonts.poppins.bold, color: foodColors.textMuted, marginBottom: ms(8) },
  card: {
    backgroundColor: foodColors.surface, borderRadius: ms(18),
    padding: ms(18), borderWidth: 1, borderColor: foodColors.border,
  },
  bodyText: { fontSize: ms(14), lineHeight: ms(22), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary },

  footer: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: foodColors.surface, paddingHorizontal: ms(20), paddingTop: ms(14),
    borderTopWidth: 1, borderTopColor: foodColors.border,
  },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8),
    backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26),
  },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  secondaryBtn: { alignItems: 'center', justifyContent: 'center', paddingVertical: ms(12) },
  secondaryBtnText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },

  missing: {
    alignItems: 'center', marginHorizontal: ms(20), marginTop: ms(20),
    backgroundColor: foodColors.surface, borderRadius: ms(18), padding: ms(28),
    borderWidth: 1, borderColor: foodColors.border,
  },
  missingIcon: {
    width: ms(52), height: ms(52), borderRadius: ms(26), backgroundColor: foodColors.background,
    alignItems: 'center', justifyContent: 'center', marginBottom: ms(12),
  },
  missingTitle: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  missingText: { fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(4) },
  missingBtn: { marginTop: ms(18), backgroundColor: foodColors.primary, paddingHorizontal: ms(20), paddingVertical: ms(11), borderRadius: ms(20) },
  missingBtnText: { fontSize: ms(13), fontFamily: fonts.poppins.bold, color: '#fff' },
});