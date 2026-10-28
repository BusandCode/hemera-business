import { useCallback, useState } from 'react';
import { useLiveRefresh } from '../src/hooks/useLiveRefresh';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

type Notif = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  kind: 'order' | 'payout' | 'store' | 'system';
};

export default function NotificationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const [rows, setRows] = useState<Notif[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);
  const [clearing, setClearing] = useState(false);

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    try {
      // Best-effort: if a vendor_notifications table exists, use it.
      const { data, error } = await supabase
        .from('vendor_notifications')
        .select('id, title, body, kind, created_at, read_at')
        .eq('vendor_id', vendor.id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        // Silently fall back to empty.
        console.log('[notifications] load error', error.message);
        setRows([]);
        return;
      }
      setRows((data ?? []) as Notif[]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useLiveRefresh(load, ['vendor_notifications']);   // updates by itself
  const onRefresh = () => { setRefreshing(true); load(); };

  const clearAll = () => {
    if (clearing || rows.length === 0) return;
    setDialog({
      tone: 'confirm',
      title: 'Clear all notifications?',
      message: 'This removes every notification from this list. It can’t be undone.',
      primaryLabel: 'Clear',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setClearing(true);
        const { error } = await supabase.rpc('hemera_clear_my_notifications');
        setClearing(false);
        if (error) {
          setDialog({ tone: 'error', title: 'Couldn’t clear', message: 'Please check your connection and try again.' });
          return;
        }
        setRows([]);
      },
    });
  };

  const iconFor = (kind: Notif['kind']) =>
    kind === 'payout' ? 'arrow-up-circle' :
    kind === 'order' ? 'package' :
    kind === 'store' ? 'shopping-bag' : 'bell';

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <StatusBar style="dark" />

      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Notifications</Text>
        <TouchableOpacity
          style={styles.clearBtn}
          onPress={clearAll}
          disabled={clearing || rows.length === 0}
          hitSlop={10}
        >
          <Text style={[styles.clearText, (clearing || rows.length === 0) && styles.clearTextOff]}>
            {clearing ? 'Clearing…' : 'Clear'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(30) }} />
        ) : rows.length === 0 ? (
          <View style={styles.emptyCard}>
            <Feather name="bell-off" size={ms(24)} color={foodColors.textMuted} />
            <Text style={styles.emptyTitle}>No notifications</Text>
            <Text style={styles.emptyText}>Order, store and payout updates will appear here.</Text>
          </View>
        ) : (
          rows.map((n) => (
            <TouchableOpacity
              key={n.id}
              style={[styles.row, !n.read_at && styles.rowUnread]}
              activeOpacity={0.85}
              onPress={() => {
                // Show it as read right away; the detail screen saves it.
                if (!n.read_at) {
                  setRows((prev) => prev.map((r) => (r.id === n.id ? { ...r, read_at: new Date().toISOString() } : r)));
                }
                router.push({ pathname: '/notification-details', params: { id: n.id } } as any);
              }}
            >
              <View style={[styles.icon, { backgroundColor: 'rgba(226,58,46,0.10)' }]}>
                <Feather name={iconFor(n.kind) as any} size={ms(16)} color={foodColors.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.title, !n.read_at && styles.titleUnread]} numberOfLines={1}>{n.title}</Text>
                <Text style={styles.body} numberOfLines={2}>{n.body}</Text>
                <Text style={styles.date}>
                  {new Date(n.created_at).toLocaleString('en-GB', {
                    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                </Text>
              </View>
              <View style={styles.rowRight}>
                {!n.read_at && <View style={styles.unreadDot} />}
                <Feather name="chevron-right" size={ms(16)} color={foodColors.textMuted} />
              </View>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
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
  clearBtn: { minWidth: ms(36), height: ms(36), alignItems: 'flex-end', justifyContent: 'center' },
  clearText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  clearTextOff: { color: foodColors.textMuted },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  emptyCard: {
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: foodColors.surface, borderRadius: ms(18),
    padding: ms(32), borderWidth: 1, borderColor: foodColors.border, gap: ms(8),
  },
  emptyTitle: { fontSize: ms(14.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  emptyText: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'center' },

  row: {
    flexDirection: 'row', alignItems: 'flex-start', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(8),
  },
  icon: {
    width: ms(36), height: ms(36), borderRadius: ms(10),
    alignItems: 'center', justifyContent: 'center',
  },
  title: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  body: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(3), lineHeight: ms(16) },
  date: { fontSize: ms(10.5), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: ms(6) },
  rowUnread: { borderColor: 'rgba(226,58,46,0.25)' },
  titleUnread: { fontFamily: fonts.poppins.bold },
  rowRight: { alignItems: 'center', justifyContent: 'center', gap: ms(10), alignSelf: 'stretch' },
  unreadDot: { width: ms(8), height: ms(8), borderRadius: ms(4), backgroundColor: foodColors.primary },
});