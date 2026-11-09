// Store screen: the restaurant's rating and a link to all customer reviews.
import { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';

import { supabase } from '../../lib/supabase';
import { foodColors } from '../../constants/foodColors';
import { fonts } from '../../constants/typography';
import { ms } from '../../utils/responsive';

export function ReviewsSummaryLink({ storeId }: { storeId: string }) {
  const router = useRouter();
  const [summary, setSummary] = useState<{ rating: number; reviews: number } | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const { data } = await supabase.rpc('hemera_store_ratings');
        if (cancelled || !Array.isArray(data)) return;
        const row = (data as any[]).find((r) => String(r.store_id) === storeId);
        setSummary({ rating: Number(row?.rating) || 0, reviews: Number(row?.reviews) || 0 });
      })();
      return () => { cancelled = true; };
    }, [storeId]),
  );

  return (
    <TouchableOpacity style={styles.card} activeOpacity={0.85} onPress={() => router.push('/reviews' as any)}>
      <View style={styles.icon}>
        <MaterialCommunityIcons name="star" size={ms(16)} color={'#F5A524'} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Customer reviews</Text>
        <Text style={styles.text}>
          {summary && summary.reviews > 0
            ? `${summary.rating.toFixed(1)} average · ${summary.reviews} review${summary.reviews === 1 ? '' : 's'}`
            : 'No reviews yet. Customers can review you after a delivered order.'}
        </Text>
      </View>
      <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface,
    borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(16),
  },
  icon: { width: ms(36), height: ms(36), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.10)', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  text: { fontSize: ms(11.5), lineHeight: ms(17), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
});
