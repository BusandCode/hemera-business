// Hemera Business: what customers say about your restaurant. You can reply once to each
// review; your reply shows under it on your restaurant page in the customer app.
import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, RefreshControl, TextInput, KeyboardAvoidingView,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';
import { useLiveRefresh } from '../src/hooks/useLiveRefresh';

type Review = {
  id: string;
  rating: number;
  comment: string | null;
  author_name: string;
  reply: string | null;
  hidden: boolean;
  created_at: string;
};

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default function ReviewsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!vendor) { setLoading(false); return; }
    const { data } = await supabase
      .from('store_reviews')
      .select('id, rating, comment, author_name, reply, hidden, created_at')
      .eq('vendor_id', vendor.id)
      .order('created_at', { ascending: false })
      .limit(200);
    setReviews((data ?? []) as Review[]);
    setLoading(false);
    setRefreshing(false);
  }, [vendor?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useLiveRefresh(load, ['store_reviews']);   // updates by itself

  const visible = reviews.filter((r) => !r.hidden);
  const avg = visible.length ? visible.reduce((s, r) => s + r.rating, 0) / visible.length : 0;
  const counts = [5, 4, 3, 2, 1].map((n) => ({ n, c: visible.filter((r) => r.rating === n).length }));

  const sendReply = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('hemera_reply_review', { p_review_id: id, p_reply: draft.trim() });
    setBusy(false);
    if (err) { setError('Could not save your reply. Try again.'); return; }
    setReplyingTo(null);
    setDraft('');
    load();
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior="padding">
      <StatusBar style="dark" />
      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Customer reviews</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(24) }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        {loading ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(30) }} />
        ) : visible.length === 0 ? (
          <View style={styles.emptyCard}>
            <Feather name="star" size={ms(22)} color={foodColors.textMuted} />
            <Text style={styles.emptyTitle}>No reviews yet</Text>
            <Text style={styles.emptyText}>Customers can rate you after their order is delivered.</Text>
          </View>
        ) : (
          <>
            <View style={styles.summary}>
              <View style={{ alignItems: 'center', width: ms(90) }}>
                <Text style={styles.avg}>{avg.toFixed(1)}</Text>
                <Stars value={Math.round(avg)} size={ms(12)} />
                <Text style={styles.countText}>{visible.length} review{visible.length === 1 ? '' : 's'}</Text>
              </View>
              <View style={{ flex: 1, gap: ms(4) }}>
                {counts.map(({ n, c }) => (
                  <View key={n} style={styles.barRow}>
                    <Text style={styles.barLabel}>{n}</Text>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { width: `${visible.length ? (c / visible.length) * 100 : 0}%` }]} />
                    </View>
                    <Text style={styles.barCount}>{c}</Text>
                  </View>
                ))}
              </View>
            </View>

            {visible.map((r) => (
              <View key={r.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.author}>{r.author_name}</Text>
                  <Text style={styles.date}>{when(r.created_at)}</Text>
                </View>
                <Stars value={r.rating} size={ms(13)} />
                {r.comment ? <Text style={styles.comment}>{r.comment}</Text> : null}

                {replyingTo === r.id ? (
                  <View style={{ marginTop: ms(10) }}>
                    <TextInput
                      style={styles.input}
                      value={draft}
                      onChangeText={setDraft}
                      placeholder="Write a polite reply. Customers will see it."
                      placeholderTextColor={foodColors.textMuted}
                      multiline
                      maxLength={500}
                    />
                    {!!error && <Text style={styles.error}>{error}</Text>}
                    <View style={styles.actions}>
                      <TouchableOpacity onPress={() => { setReplyingTo(null); setDraft(''); }} style={styles.secondary}>
                        <Text style={styles.secondaryText}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => sendReply(r.id)} style={[styles.primary, busy && { opacity: 0.6 }]} disabled={busy}>
                        <Text style={styles.primaryText}>{draft.trim() ? 'Post reply' : 'Remove reply'}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : r.reply ? (
                  <View style={styles.replyBox}>
                    <Text style={styles.replyLabel}>Your reply</Text>
                    <Text style={styles.replyText}>{r.reply}</Text>
                    <TouchableOpacity onPress={() => { setReplyingTo(r.id); setDraft(r.reply ?? ''); setError(''); }}>
                      <Text style={styles.link}>Edit reply</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity onPress={() => { setReplyingTo(r.id); setDraft(''); setError(''); }} style={styles.replyBtn}>
                    <Feather name="corner-down-right" size={ms(13)} color={foodColors.primary} />
                    <Text style={styles.link}>Reply</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Stars({ value, size }: { value: number; size: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: ms(2), marginTop: ms(3) }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <MaterialCommunityIcons key={n} name="star" size={size} color={n <= value ? '#F5A524' : foodColors.border} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },
  emptyCard: { alignItems: 'center', backgroundColor: foodColors.surface, borderRadius: ms(18), padding: ms(28), borderWidth: 1, borderColor: foodColors.border },
  emptyTitle: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(12) },
  emptyText: { fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'center', marginTop: ms(6) },
  summary: { flexDirection: 'row', gap: ms(14), alignItems: 'center', backgroundColor: foodColors.surface, borderRadius: ms(16), padding: ms(16), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(14) },
  avg: { fontSize: ms(30), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  countText: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(4) },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: ms(6) },
  barLabel: { width: ms(10), fontSize: ms(11), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  barTrack: { flex: 1, height: ms(6), borderRadius: ms(3), backgroundColor: foodColors.border, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: foodColors.primary },
  barCount: { width: ms(22), textAlign: 'right', fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary },
  card: { backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(10) },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between' },
  author: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  date: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted },
  comment: { fontSize: ms(12.5), lineHeight: ms(18), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, marginTop: ms(8) },
  replyBox: { backgroundColor: foodColors.background, borderRadius: ms(10), padding: ms(10), marginTop: ms(10) },
  replyLabel: { fontSize: ms(11), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  replyText: { fontSize: ms(12.5), lineHeight: ms(18), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, marginTop: ms(2) },
  replyBtn: { flexDirection: 'row', alignItems: 'center', gap: ms(6), marginTop: ms(10), alignSelf: 'flex-start' },
  link: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.primary, marginTop: ms(6) },
  input: {
    minHeight: ms(70), borderWidth: 1, borderColor: foodColors.border, borderRadius: ms(12), padding: ms(10),
    fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, textAlignVertical: 'top',
  },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: ms(8), marginTop: ms(8) },
  primary: { backgroundColor: foodColors.primary, borderRadius: ms(10), paddingVertical: ms(9), paddingHorizontal: ms(14) },
  primaryText: { fontSize: ms(12.5), fontFamily: fonts.poppins.bold, color: '#fff' },
  secondary: { borderRadius: ms(10), paddingVertical: ms(9), paddingHorizontal: ms(12), borderWidth: 1, borderColor: foodColors.border },
  secondaryText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  error: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.error, marginTop: ms(6) },
});
