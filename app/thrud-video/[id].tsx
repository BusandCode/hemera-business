// One Thrud video (E-Chop partner): watch it, see likes and comments (with replies) from customers.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { formatNaira } from '../../src/lib/vendor';
import { supabase } from '../../src/lib/supabase';
import {
  STATUS_TEXT, getMyVideo, listVideoComments, videoUrl, type MyVideo, type VideoComment, type VideoStatus,
} from '../../src/lib/thrud';

// expo-video is a native module: an app build without it would crash on import, so load it carefully.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ExpoVideo: any = (() => { try { return require('expo-video'); } catch { return null; } })();

const BLUE = '#255DDE';
const TONE: Record<VideoStatus, { bg: string; color: string }> = {
  pending: { bg: 'rgba(245,158,11,0.14)', color: '#B45309' },
  approved: { bg: 'rgba(52,199,89,0.14)', color: '#15803D' },
  rejected: { bg: 'rgba(226,58,46,0.10)', color: foodColors.primary },
};

function ago(iso: string) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function ThrudVideoDetails() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [video, setVideo] = useState<MyVideo | null>(null);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [v, c] = await Promise.all([getMyVideo(String(id)), listVideoComments(String(id))]);
      setVideo(v); setComments(c); setError(v ? null : 'This video was deleted.');
    } catch (e: any) {
      setError(e?.message ?? 'Could not load this video.');
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // New likes / comments show up while you're on the page (counts update live; list refreshes).
  useEffect(() => {
    if (!id) return;
    const ch = supabase
      .channel(`thrud-video-${id}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes' as any, { event: 'UPDATE', schema: 'public', table: 'product_videos', filter: `id=eq.${id}` }, () => { void load(); })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, load]);

  const threads = useMemo(() => {
    const tops = comments.filter((c) => !c.parent_id).sort((a, b) => b.created_at.localeCompare(a.created_at));
    return tops.map((t) => ({ top: t, replies: comments.filter((c) => c.parent_id === t.id) }));
  }, [comments]);

  const header = video && (
    <View>
      <View style={styles.playerBox}>
        {ExpoVideo ? <Player uri={videoUrl(video.video_path)} /> : (
          <Text style={styles.updateNote}>Update the Hemera Business app to play videos here.</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.meal} numberOfLines={2}>{video.product?.name ?? 'Meal'}</Text>
        {video.product && <Text style={styles.price}>{formatNaira(Math.round(video.product.price_kobo / 100))}</Text>}
        {!!video.caption && <Text style={styles.caption}>“{video.caption}”</Text>}
        <View style={[styles.pill, { backgroundColor: TONE[video.status].bg }]}>
          <Text style={[styles.pillText, { color: TONE[video.status].color }]}>{STATUS_TEXT[video.status]}</Text>
        </View>
        {video.status === 'rejected' && !!video.reject_reason && <Text style={styles.reason}>Reason: {video.reject_reason}</Text>}
        <Text style={styles.date}>Posted {new Date(video.created_at).toLocaleString()}</Text>
      </View>

      <View style={styles.stats}>
        <View style={styles.stat}>
          <Feather name="thumbs-up" size={ms(18)} color={BLUE} />
          <Text style={styles.statNum}>{video.like_count}</Text>
          <Text style={styles.statLabel}>Like{video.like_count === 1 ? '' : 's'}</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.stat}>
          <Feather name="message-circle" size={ms(18)} color={BLUE} />
          <Text style={styles.statNum}>{video.comment_count}</Text>
          <Text style={styles.statLabel}>Comment{video.comment_count === 1 ? '' : 's'}</Text>
        </View>
      </View>

      <Text style={styles.section}>COMMENTS</Text>
      {video.status !== 'approved' && comments.length === 0 && (
        <Text style={styles.muted}>Customers can like and comment once Hemera approves this video.</Text>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Feather name="chevron-left" size={ms(24)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Video</Text>
        <View style={styles.backBtn} />
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={foodColors.primary} /></View>
      ) : error || !video ? (
        <View style={styles.center}>
          <Text style={styles.muted}>{error ?? 'Video not found.'}</Text>
          <TouchableOpacity style={styles.retry} onPress={() => { setLoading(true); void load(); }}><Text style={styles.retryText}>Try again</Text></TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={threads}
          keyExtractor={(t) => t.top.id}
          ListHeaderComponent={header}
          contentContainerStyle={{ paddingHorizontal: ms(20), paddingBottom: insets.bottom + ms(30) }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
          ListEmptyComponent={video.status === 'approved' ? <Text style={styles.muted}>No comments yet.</Text> : null}
          renderItem={({ item }) => (
            <View style={styles.thread}>
              <CommentRow c={item.top} />
              {item.replies.map((r) => <CommentRow key={r.id} c={r} reply />)}
            </View>
          )}
        />
      )}
    </View>
  );
}

function CommentRow({ c, reply }: { c: VideoComment; reply?: boolean }) {
  return (
    <View style={[styles.comment, reply && styles.reply]}>
      <View style={[styles.avatar, reply && styles.avatarSmall]}>
        <Text style={styles.avatarText}>{(c.author_name ?? 'C')[0].toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.name}>{c.author_name ?? 'Customer'} <Text style={styles.time}>· {ago(c.created_at)}</Text></Text>
        <Text style={styles.body}>{c.body}</Text>
      </View>
    </View>
  );
}

function Player({ uri }: { uri: string }) {
  const player = ExpoVideo.useVideoPlayer({ uri, useCaching: true }, (p: any) => { p.loop = true; });
  const VideoView = ExpoVideo.VideoView;
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { fontFamily: fonts.poppins.semiBold, fontSize: ms(17), color: foodColors.textPrimary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  muted: { fontFamily: fonts.poppins.regular, fontSize: ms(12.5), color: foodColors.textSecondary, textAlign: 'center', marginVertical: 12 },
  retry: { backgroundColor: BLUE, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 8 },
  retryText: { color: '#fff', fontFamily: fonts.poppins.semiBold, fontSize: ms(13) },

  playerBox: { height: ms(320), borderRadius: 16, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  updateNote: { color: '#fff', fontFamily: fonts.poppins.medium, fontSize: ms(12.5), textAlign: 'center', paddingHorizontal: 24 },

  card: { backgroundColor: foodColors.surface, borderRadius: 16, padding: 14, marginTop: 12, borderWidth: 1, borderColor: foodColors.border },
  meal: { fontFamily: fonts.poppins.semiBold, fontSize: ms(15), color: foodColors.textPrimary },
  price: { fontFamily: fonts.poppins.bold, fontSize: ms(13.5), color: foodColors.primary, marginTop: 2 },
  caption: { fontFamily: fonts.poppins.regular, fontSize: ms(12.5), color: foodColors.textSecondary, marginTop: 6 },
  pill: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, marginTop: 8 },
  pillText: { fontFamily: fonts.poppins.semiBold, fontSize: ms(10.5) },
  reason: { fontFamily: fonts.poppins.regular, fontSize: ms(11.5), color: foodColors.primary, marginTop: 4 },
  date: { fontFamily: fonts.poppins.regular, fontSize: ms(10.5), color: foodColors.textMuted, marginTop: 6 },

  stats: { flexDirection: 'row', backgroundColor: foodColors.surface, borderRadius: 16, marginTop: 12, paddingVertical: 14, borderWidth: 1, borderColor: foodColors.border },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statNum: { fontFamily: fonts.poppins.bold, fontSize: ms(18), color: foodColors.textPrimary },
  statLabel: { fontFamily: fonts.poppins.medium, fontSize: ms(11), color: foodColors.textSecondary },
  statDivider: { width: 1, backgroundColor: foodColors.border },

  section: { fontFamily: fonts.poppins.bold, fontSize: ms(11), letterSpacing: 0.8, color: foodColors.textMuted, marginTop: 20, marginBottom: 6 },
  thread: { backgroundColor: foodColors.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4, marginBottom: 8, borderWidth: 1, borderColor: foodColors.border },
  comment: { flexDirection: 'row', gap: 10, paddingVertical: 8 },
  reply: { paddingLeft: 40, paddingVertical: 6 },
  avatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(37,93,222,0.1)', alignItems: 'center', justifyContent: 'center' },
  avatarSmall: { width: 24, height: 24, borderRadius: 12 },
  avatarText: { color: BLUE, fontFamily: fonts.poppins.bold, fontSize: 12 },
  name: { fontFamily: fonts.poppins.semiBold, fontSize: ms(12), color: foodColors.textPrimary },
  time: { fontFamily: fonts.poppins.regular, color: foodColors.textMuted },
  body: { fontFamily: fonts.poppins.regular, fontSize: ms(12.5), color: '#333', marginTop: 1 },
});
