import { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, Switch, ActivityIndicator, RefreshControl,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { BusinessHeader } from '../../src/components/BusinessHeader';
import { useAuth } from '../../src/context/AuthContext';
import { useVendorAccess } from '../../src/hooks/useVendorAccess';
import { useAvailability } from '../../src/context/AvailabilityContext';
import { PromoSlider } from '../../src/components/PromoSlider';

export default function ServicesScreen() {
  const router = useRouter();
  const { vendor, refreshVendor } = useAuth();
  const access = useVendorAccess();
  const { accepting, busy, setAccepting } = useAvailability();
  const [refreshing, setRefreshing] = useState(false);

  const isEwash = vendor?.category === 'ewash';

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshVendor();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <BusinessHeader />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {!access.approved && (
          <View style={styles.pendingBanner}>
            <Feather name="clock" size={ms(16)} color="#B45309" />
            <Text style={styles.pendingBannerText}>
              Pending approval — actions are disabled until Hemera approves your business.
            </Text>
          </View>
        )}
        <Text style={styles.title}>Services</Text>
        <Text style={styles.subtitle}>
          {isEwash
            ? 'Control whether you receive new laundry orders.'
            : 'Manage your store and product listings.'}
        </Text>

        {isEwash ? (
          <>
            {/* Availability hero */}
            <View style={styles.hero}>
              <View style={styles.heroGlow} />

              <View style={styles.heroTop}>
                <View style={styles.heroIcon}>
                  <MaterialCommunityIcons name="washing-machine" size={ms(20)} color="#fff" />
                </View>
                <View style={styles.heroChip}>
                  <View style={[styles.heroDot, { backgroundColor: accepting ? foodColors.success : foodColors.textSecondary }]} />
                  <Text style={styles.heroChipText}>
                    {accepting ? 'Accepting Orders: ON' : 'Accepting Orders: OFF'}
                  </Text>
                </View>
              </View>

              <View style={styles.heroRow}>
                <View style={styles.heroInfo}>
                  <Text style={styles.heroTitle}>Laundry order availability</Text>
                  <Text style={styles.heroSub}>
                    {accepting
                      ? 'You are currently receiving new orders.'
                      : 'You are not receiving new orders.'}
                  </Text>
                </View>
                {busy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Switch
                    value={accepting}
                    onValueChange={(v) => { if (access.approved) setAccepting(v); }}
                    trackColor={{ false: '#5A5651', true: foodColors.success }}
                    thumbColor="#fff"
                    ios_backgroundColor="#5A5651"
                  />
                )}
              </View>

              <View style={styles.heroDivider} />

              <View style={styles.heroNote}>
                <Feather name="info" size={ms(13)} color="rgba(255,255,255,0.7)" />
                <Text style={styles.heroNoteText}>
                  Turning this OFF does not cancel orders you've already accepted. They stay in your Orders tab until completed.
                </Text>
              </View>
            </View>

            {/* Service location */}
            <Text style={styles.sectionLabel}>SERVICE LOCATION</Text>
            <View style={styles.card}>
              <View style={styles.locationRow}>
                <View style={styles.locationIcon}>
                  <Feather name="map-pin" size={ms(16)} color={foodColors.primary} />
                </View>
                <View style={styles.locationInfo}>
                  <Text style={styles.locationValue} numberOfLines={1}>
                    {vendor?.address ?? 'No address set'}
                  </Text>
                  <View style={styles.chips}>
                    {vendor?.lga ? (
                      <View style={styles.chip}><Text style={styles.chipText}>{vendor.lga}</Text></View>
                    ) : null}
                    {vendor?.state ? (
                      <View style={styles.chip}><Text style={styles.chipText}>{vendor.state}</Text></View>
                    ) : null}
                    {!vendor?.lga && !vendor?.state ? (
                      <Text style={styles.locationEmpty}>No location set</Text>
                    ) : null}
                  </View>
                </View>
              </View>

              <View style={styles.hintRow}>
                <Feather name="lock" size={ms(12)} color={SOFT_TEXT} />
                <Text style={styles.hintText}>
                  Your service location decides which order broadcasts you receive. Contact support to change it.
                </Text>
              </View>
            </View>
          </>
        ) : (
          <>
            <TouchableOpacity
              style={styles.actionCard}
              onPress={() => router.push('/store' as any)}
              activeOpacity={0.85}
            >
              <View style={styles.actionIcon}>
                <Feather name="shopping-bag" size={ms(18)} color={foodColors.primary} />
              </View>
              <View style={styles.actionInfo}>
                <Text style={styles.actionTitle}>Store management</Text>
                <Text style={styles.actionSub}>Status, description, opening hours, address</Text>
              </View>
              <View style={styles.chevron}>
                <Feather name="chevron-right" size={ms(16)} color={SOFT_TEXT} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.actionCard}
              onPress={() => router.push('/products' as any)}
              activeOpacity={0.85}
            >
              <View style={[styles.actionIcon, { backgroundColor: 'rgba(37,93,222,0.1)' }]}>
                <Feather name="grid" size={ms(18)} color={foodColors.badgeBlue} />
              </View>
              <View style={styles.actionInfo}>
                <Text style={styles.actionTitle}>Product management</Text>
                <Text style={styles.actionSub}>Add, edit, stock status and pricing</Text>
              </View>
              <View style={styles.chevron}>
                <Feather name="chevron-right" size={ms(16)} color={SOFT_TEXT} />
              </View>
            </TouchableOpacity>

            <View style={styles.infoCard}>
              <Feather name="info" size={ms(14)} color={foodColors.badgeBlue} />
              <Text style={styles.infoText}>
                Every new store is reviewed by Hemera. Once your store is approved you can add products and receive E-Chop orders.
              </Text>
            </View>

            {/* Promotional cards (slide by themselves) */}
            <View style={{ marginTop: ms(18) }}>
              <PromoSlider />
            </View>
          </>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

const DARK = foodColors.primaryDark;
const SOFT_TEXT = '#6B655F'; // darker than textSecondary so small text stays readable

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  content: { paddingHorizontal: ms(20), paddingBottom: ms(24) },
  title: { fontSize: ms(18), lineHeight: ms(24), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, letterSpacing: -0.3 },
  subtitle: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: SOFT_TEXT, marginTop: ms(2), marginBottom: ms(20) },

  // E-Wash availability hero
  hero: { backgroundColor: DARK, borderRadius: ms(24), padding: ms(18), overflow: 'hidden' },
  heroGlow: { position: 'absolute', top: -ms(70), right: -ms(50), width: ms(200), height: ms(200), borderRadius: ms(100), backgroundColor: 'rgba(226,58,46,0.32)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(16) },
  heroIcon: { width: ms(40), height: ms(40), borderRadius: ms(13), backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center' },
  heroChip: { flexDirection: 'row', alignItems: 'center', gap: ms(6), paddingHorizontal: ms(10), paddingVertical: ms(5), borderRadius: ms(999), backgroundColor: 'rgba(255,255,255,0.12)' },
  heroDot: { width: ms(7), height: ms(7), borderRadius: ms(4) },
  heroChipText: { fontSize: ms(10), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: ms(12) },
  heroInfo: { flex: 1, minWidth: 0 },
  heroTitle: { fontSize: ms(14), lineHeight: ms(20), fontFamily: fonts.poppins.bold, color: '#fff' },
  heroSub: { fontSize: ms(10.5), lineHeight: ms(15), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)', marginTop: ms(2) },
  heroDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.12)', marginVertical: ms(14) },
  heroNote: { flexDirection: 'row', alignItems: 'flex-start', gap: ms(8) },
  heroNoteText: { flex: 1, fontSize: ms(10.5), lineHeight: ms(15), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)' },

  sectionLabel: { fontSize: ms(10), fontFamily: fonts.poppins.bold, letterSpacing: 0.8, color: SOFT_TEXT, marginTop: ms(26), marginBottom: ms(10) },

  card: { backgroundColor: foodColors.surface, borderRadius: ms(20), padding: ms(16), borderWidth: 1, borderColor: foodColors.border },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: ms(12) },
  locationIcon: { width: ms(38), height: ms(38), borderRadius: ms(12), backgroundColor: 'rgba(226,58,46,0.1)', alignItems: 'center', justifyContent: 'center' },
  locationInfo: { flex: 1, minWidth: 0 },
  locationValue: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: ms(6), marginTop: ms(6) },
  chip: { paddingHorizontal: ms(8), paddingVertical: ms(3), borderRadius: ms(8), backgroundColor: foodColors.background },
  chipText: { fontSize: ms(10), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  locationEmpty: { fontSize: ms(10.5), fontFamily: fonts.poppins.regular, color: SOFT_TEXT },
  hintRow: { flexDirection: 'row', alignItems: 'flex-start', gap: ms(8), marginTop: ms(14), paddingTop: ms(14), borderTopWidth: 1, borderTopColor: foodColors.border },
  hintText: { flex: 1, fontSize: ms(10), lineHeight: ms(15), fontFamily: fonts.poppins.regular, color: SOFT_TEXT },

  // E-Chop actions
  actionCard: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(18), padding: ms(14),
    borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(10),
  },
  actionIcon: { width: ms(38), height: ms(38), borderRadius: ms(12), backgroundColor: 'rgba(226,58,46,0.1)', alignItems: 'center', justifyContent: 'center' },
  actionInfo: { flex: 1, minWidth: 0 },
  actionTitle: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  actionSub: { fontSize: ms(10.5), fontFamily: fonts.poppins.regular, color: SOFT_TEXT, marginTop: ms(1) },
  chevron: { width: ms(28), height: ms(28), borderRadius: ms(14), backgroundColor: foodColors.background, alignItems: 'center', justifyContent: 'center' },
  infoCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: ms(10),
    backgroundColor: 'rgba(37,93,222,0.06)', borderRadius: ms(14),
    padding: ms(14), marginTop: ms(8),
  },
  infoText: { flex: 1, fontSize: ms(10.5), lineHeight: ms(15), fontFamily: fonts.poppins.regular, color: SOFT_TEXT },
  pendingBanner: {
    flexDirection: 'row', alignItems: 'center', gap: ms(10),
    backgroundColor: 'rgba(245,158,11,0.12)',
    borderWidth: 1, borderColor: 'rgba(245,158,11,0.25)',
    borderRadius: ms(12), padding: ms(12), marginBottom: ms(14),
  },
  pendingBannerText: {
    flex: 1, fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: '#B45309', lineHeight: ms(16),
  },

  bottomSpacer: { height: ms(20) },
});