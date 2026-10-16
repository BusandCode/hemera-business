import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../constants/foodColors';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';

type Tab = { key: string; label: string; icon: keyof typeof Feather.glyphMap; route: string };

const TABS: Tab[] = [
  { key: 'home',     label: 'Home',     icon: 'home',           route: '/(tabs)/' },
  { key: 'orders',   label: 'Orders',   icon: 'file-text',      route: '/(tabs)/orders' },
  { key: 'services', label: 'Services', icon: 'briefcase',      route: '/(tabs)/services' },
  { key: 'earnings', label: 'Earnings', icon: 'dollar-sign',    route: '/(tabs)/earnings' },
  { key: 'profile',  label: 'Profile',  icon: 'user',           route: '/(tabs)/profile' },
];

export function VendorTabBar() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  const strip = (r: string) => r.replace(/^\/\(tabs\)/, '').replace(/\/+$/, '') || '/';
  const isActive = (route: string) => {
    const here = strip(pathname);
    const there = strip(route);
    if (there === '/') return here === '/' || here === '';
    return here === there || here.startsWith(there + '/');
  };




  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, ms(8)) }]}>
      {TABS.map((tab) => {
        const active = isActive(tab.route);
        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.tab}
            onPress={() => router.replace(tab.route as any)}
            activeOpacity={0.75}
          >
            <View style={[styles.iconWrap, active && styles.iconWrapActive]}>
              <Feather
                name={tab.icon}
                size={ms(19)}
                color={active ? '#fff' : foodColors.textMuted}
              />
            </View>
            <Text style={[styles.label, active && styles.labelActive]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    backgroundColor: foodColors.surface,
    paddingTop: ms(8),
    borderTopWidth: 1,
    borderTopColor: foodColors.border,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  iconWrap: {
    width: ms(34),
    height: ms(34),
    borderRadius: ms(10),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: ms(2),
  },
  iconWrapActive: { backgroundColor: foodColors.primary },
  label: { fontSize: ms(10.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted },
  labelActive: { color: foodColors.primary, fontFamily: fonts.poppins.bold },
});
