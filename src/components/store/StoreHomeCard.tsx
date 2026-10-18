import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { foodColors } from '../../constants/foodColors';
import { fonts } from '../../constants/typography';
import { ms } from '../../utils/responsive';
import { useMyStore, hasSeenApprovedCarousel, markApprovedCarouselSeen } from '../../lib/store';
import { StoreOnboardingCarousel } from './StoreOnboardingCarousel';

/**
 * E-Chop home card, driven by the store's status (updates live):
 *   no store → create prompt · pending → under review · rejected → fix & resubmit
 *   approved → three-slide carousel once, then nothing · suspended → contact support
 */
export function StoreHomeCard({ vendorId }: { vendorId: string | undefined }) {
  const router = useRouter();
  const { store, loading } = useMyStore(vendorId);
  const [carousel, setCarousel] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (store?.status === 'approved') {
      hasSeenApprovedCarousel(store.id).then((seen) => { if (!cancelled) setCarousel(!seen); });
    } else {
      setCarousel(false);
    }
    return () => { cancelled = true; };
  }, [store?.id, store?.status]);

  if (loading) return null;

  if (store?.status === 'approved') {
    if (!carousel) return null;
    const dismiss = () => { markApprovedCarouselSeen(store.id); setCarousel(false); };
    return (
      <StoreOnboardingCarousel
        onAddProducts={() => { dismiss(); router.push('/products' as any); }}
        onDismiss={dismiss}
      />
    );
  }

  const ui = !store
    ? { badge: 'Not created', title: 'Create your store', text: 'Add your store name, description and opening hours. Hemera reviews every new store before it goes live.', cta: 'Create store', icon: 'shopping-bag' as const }
    : store.status === 'rejected'
      ? { badge: 'Changes needed', title: 'Your store was not approved', text: store.rejection_reason ? `Reason: ${store.rejection_reason}` : 'Update your store and resubmit it for review.', cta: 'Edit and resubmit', icon: 'alert-circle' as const }
      : store.status === 'suspended'
        ? { badge: 'Suspended', title: 'Your store is suspended', text: 'It is hidden from customers. Contact Hemera support to restore it.', cta: 'View store', icon: 'slash' as const }
        : { badge: 'Pending approval', title: 'Your store is under review', text: 'We received your store details. You will be notified as soon as Hemera reviews them.', cta: 'View store', icon: 'clock' as const };

  return (
    <View style={styles.card}>
      <View style={styles.glow} />
      <View style={styles.top}>
        <View style={styles.icon}>
          <Feather name={ui.icon} size={ms(20)} color="#fff" />
        </View>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{ui.badge}</Text>
        </View>
      </View>
      <Text style={styles.title}>{ui.title}</Text>
      <Text style={styles.text}>{ui.text}</Text>
      <Pressable
        style={({ pressed }) => [styles.btn, pressed && { opacity: 0.9 }]}
        onPress={() => router.push('/store' as any)}
      >
        <Text style={styles.btnText}>{ui.cta}</Text>
        <Feather name="arrow-right" size={ms(16)} color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: foodColors.primaryDark, borderRadius: ms(24), padding: ms(20), marginBottom: ms(12), overflow: 'hidden' },
  glow: { position: 'absolute', top: -ms(70), right: -ms(50), width: ms(200), height: ms(200), borderRadius: ms(100), backgroundColor: 'rgba(226,58,46,0.35)' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: ms(14) },
  icon: { width: ms(42), height: ms(42), borderRadius: ms(14), backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center' },
  badge: { paddingHorizontal: ms(10), paddingVertical: ms(4), borderRadius: ms(999), backgroundColor: 'rgba(255,255,255,0.12)' },
  badgeText: { fontSize: ms(10), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  title: { fontSize: ms(16), lineHeight: ms(22), fontFamily: fonts.poppins.bold, color: '#fff' },
  text: { fontSize: ms(11), lineHeight: ms(17), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.7)', marginTop: ms(4), marginBottom: ms(14) },
  btn: { height: ms(46), borderRadius: ms(14), backgroundColor: foodColors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8) },
  btnText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },
});
