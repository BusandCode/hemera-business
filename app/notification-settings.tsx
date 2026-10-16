import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Switch, ActivityIndicator, TouchableOpacity,
} from 'react-native';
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

type ToggleKey = 'order_updates' | 'payout_updates' | 'store_updates' | 'push_enabled';
type Values = Record<ToggleKey, boolean>;

const DEFAULTS: Values = {
  order_updates: true,
  payout_updates: true,
  store_updates: true,
  push_enabled: true,
};

const COLUMNS = Object.keys(DEFAULTS).join(', ');

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const [values, setValues] = useState<Values>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!vendor) { setLoading(false); return; }
      let active = true;
      (async () => {
        const { data, error } = await supabase
          .from('vendor_notification_settings')
          .select(COLUMNS)
          .eq('vendor_id', vendor.id)
          .maybeSingle();
        if (!active) return;
        if (error) {
          // Table may not exist yet; fall back to defaults.
          console.log('[notif-settings] load error', error.message);
          setValues(DEFAULTS);
        } else {
          setValues(data ? { ...DEFAULTS, ...(data as Partial<Values>) } : DEFAULTS);
        }
        setLoading(false);
      })();
      return () => { active = false; };
    }, [vendor?.id])
  );

  const toggle = async (key: ToggleKey) => {
    if (!vendor) return;
    const next = !values[key];
    const previous = values;
    setValues((prev) => ({ ...prev, [key]: next }));

    const { error } = await supabase
      .from('vendor_notification_settings')
      .upsert({ vendor_id: vendor.id, [key]: next }, { onConflict: 'vendor_id' });

    if (error) {
      console.log('[notif-settings] save error', error.message);
      setValues(previous);
      setDialog({
        tone: 'error',
        title: 'Not saved',
        message: 'We couldn’t save that change. Please try again.',
      });
    }
  };

  const groups: { title: string; items: { key: ToggleKey; icon: keyof typeof Feather.glyphMap; title: string; subtitle: string }[] }[] = [
    {
      title: 'WHAT YOU ARE NOTIFIED ABOUT',
      items: [
        { key: 'order_updates',  icon: 'package',        title: 'Order updates',  subtitle: 'New order offers, accepted orders, and stage changes' },
        { key: 'payout_updates', icon: 'arrow-up-circle', title: 'Payout updates', subtitle: 'When a payout is approved, paid, or rejected' },
        { key: 'store_updates',  icon: 'shopping-bag',   title: 'Store updates',  subtitle: 'Store approval, publication, and product alerts' },
      ],
    },
    {
      title: 'HOW YOU ARE NOTIFIED',
      items: [
        { key: 'push_enabled', icon: 'bell', title: 'Push notifications', subtitle: 'Alerts on this device' },
      ],
    },
  ];

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Notifications</Text>
        <View style={styles.backBtn} />
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={foodColors.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
          {groups.map((group) => (
            <View key={group.title}>
              <Text style={styles.sectionLabel}>{group.title}</Text>
              <View style={styles.group}>
                {group.items.map((item, i) => {
                  const isLast = i === group.items.length - 1;
                  return (
                    <View key={item.key} style={[styles.row, isLast && styles.rowLast]}>
                      <View style={styles.rowIcon}>
                        <Feather name={item.icon} size={ms(16)} color={foodColors.primary} />
                      </View>
                      <View style={styles.rowBody}>
                        <Text style={styles.rowTitle}>{item.title}</Text>
                        <Text style={styles.rowSub}>{item.subtitle}</Text>
                      </View>
                      <Switch
                        value={values[item.key]}
                        onValueChange={() => toggle(item.key)}
                        trackColor={{ false: foodColors.border, true: foodColors.primary }}
                        thumbColor="#fff"
                      />
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: ms(20) },
  sectionLabel: { fontSize: ms(10.5), letterSpacing: 0.6, fontFamily: fonts.poppins.bold, color: foodColors.textMuted, marginTop: ms(16), marginBottom: ms(8) },
  group: { backgroundColor: foodColors.surface, borderRadius: ms(16), borderWidth: 1, borderColor: foodColors.border, paddingHorizontal: ms(14) },
  row: { flexDirection: 'row', alignItems: 'center', gap: ms(12), paddingVertical: ms(13), borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)' },
  rowLast: { borderBottomWidth: 0 },
  rowIcon: { width: ms(34), height: ms(34), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.08)', alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  rowSub: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2), lineHeight: ms(15) },
});
