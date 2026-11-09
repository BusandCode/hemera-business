// Thrud: short videos (max 15 s) of a restaurant's meals. Hemera approves each one before customers see it.
import { supabase } from './supabase';

export const VIDEO_BUCKET = 'product-videos';
export const MAX_SECONDS = 15;
export const MAX_BYTES = 50 * 1024 * 1024;
export const CAPTION_MAX = 150;

export type VideoStatus = 'pending' | 'approved' | 'rejected';

export type MyVideo = {
  id: string;
  product_id: string;
  video_path: string;
  caption: string | null;
  duration_sec: number | null;
  status: VideoStatus;
  reject_reason: string | null;
  like_count: number;
  comment_count: number;
  created_at: string;
  reviewed_at: string | null;
  product: { name: string; image_url: string | null; price_kobo: number } | null;
};

export type VideoProduct = { id: string; name: string; image_url: string | null; price_kobo: number; review_status: string | null };

export const STATUS_TEXT: Record<VideoStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Live on Thrud',
  rejected: 'Not approved',
};

export function videoUrl(path: string) {
  return supabase.storage.from(VIDEO_BUCKET).getPublicUrl(path).data.publicUrl;
}

function friendly(msg: string | undefined | null): string {
  const m = (msg ?? '').toLowerCase();
  const own = /^(bad_file|too_many):\s*(.+)$/i.exec(msg ?? '');
  if (own) return own[2];
  if (m.includes('duration')) return `Videos can be at most ${MAX_SECONDS} seconds.`;
  if (m.includes('row-level security') || m.includes('permission')) return 'You can only post videos of your own approved meals.';
  if (m.includes('payload too large') || m.includes('exceeded') || m.includes('size')) return 'This video is too big. Pick a shorter or smaller video (max 50 MB).';
  if (m.includes('network') || m.includes('fetch')) return 'No internet connection. Try again.';
  return msg || 'Something went wrong. Try again.';
}

export async function listMyVideos(vendorId: string): Promise<MyVideo[]> {
  const { data, error } = await supabase
    .from('product_videos')
    .select('id, product_id, video_path, caption, duration_sec, status, reject_reason, like_count, comment_count, created_at, reviewed_at, product:products(name, image_url, price_kobo)')
    .eq('vendor_id', vendorId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(friendly(error.message));
  return (data ?? []) as unknown as MyVideo[];
}

export async function listVideoProducts(storeId: string): Promise<VideoProduct[]> {
  const { data, error } = await supabase
    .from('products')
    .select('id, name, image_url, price_kobo, review_status')
    .eq('store_id', storeId)
    .order('name');
  if (error) throw new Error(friendly(error.message));
  return (data ?? []) as VideoProduct[];
}

export async function uploadVideo(input: {
  vendorId: string; storeId: string; productId: string; localUri: string; durationSec: number; caption: string; mimeType?: string | null;
}): Promise<void> {
  const res = await fetch(input.localUri);
  const body = await res.arrayBuffer();
  if (!body.byteLength) throw new Error('Could not read the selected video.');
  if (body.byteLength > MAX_BYTES) throw new Error('This video is too big. Pick a shorter or smaller video (max 50 MB).');

  const rawExt = input.localUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'mp4';
  const ext = rawExt === 'mov' ? 'mov' : rawExt === 'webm' ? 'webm' : 'mp4';
  const contentType = input.mimeType?.startsWith('video/') ? input.mimeType
    : ext === 'mov' ? 'video/quicktime' : ext === 'webm' ? 'video/webm' : 'video/mp4';
  const path = `${input.vendorId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const up = await supabase.storage.from(VIDEO_BUCKET).upload(path, body, { contentType, upsert: false, cacheControl: '3600' });
  if (up.error) throw new Error(friendly(up.error.message));

  const { error } = await supabase.from('product_videos').insert({
    vendor_id: input.vendorId,
    store_id: input.storeId,
    product_id: input.productId,
    video_path: path,
    duration_sec: Math.round(input.durationSec * 10) / 10,
    caption: input.caption.trim() || null,
  });
  if (error) {
    await supabase.storage.from(VIDEO_BUCKET).remove([path]);   // don't leave the file behind
    throw new Error(friendly(error.message));
  }
}

export type VideoComment = { id: string; parent_id: string | null; author_name: string | null; body: string; created_at: string };

export async function getMyVideo(id: string): Promise<MyVideo | null> {
  const { data, error } = await supabase
    .from('product_videos')
    .select('id, product_id, video_path, caption, duration_sec, status, reject_reason, like_count, comment_count, created_at, reviewed_at, product:products(name, image_url, price_kobo)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(friendly(error.message));
  return (data ?? null) as unknown as MyVideo | null;
}

/** Comments and replies on one of your videos (customers' first names only). */
export async function listVideoComments(videoId: string): Promise<VideoComment[]> {
  const { data, error } = await supabase
    .from('video_comments')
    .select('id, parent_id, author_name, body, created_at')
    .eq('video_id', videoId)
    .order('created_at', { ascending: true })
    .limit(500);
  if (error) throw new Error(friendly(error.message));
  return (data ?? []) as VideoComment[];
}

export async function deleteVideo(v: Pick<MyVideo, 'id' | 'video_path'>): Promise<void> {
  const { error } = await supabase.from('product_videos').delete().eq('id', v.id);
  if (error) throw new Error(friendly(error.message));
  await supabase.storage.from(VIDEO_BUCKET).remove([v.video_path]);
}
