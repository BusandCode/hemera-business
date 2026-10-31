// Partner verification documents (Profile → Verification documents).
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { supabase } from './supabase';

export type VerificationStatus = 'not_submitted' | 'pending' | 'approved' | 'rejected';
export type Verification = {
  status: VerificationStatus;
  note: string | null;
  is_student: boolean;
  category: string;
  submitted_at: string | null;
};
export type DocType = 'cac' | 'tin' | 'nin' | 'utility' | 'student_id';

export const DOCS: Record<DocType, { label: string; hint: string; number?: string }> = {
  cac: { label: 'CAC certificate', hint: 'Photo of your CAC registration certificate' },
  tin: { label: 'Tax ID (TIN)', hint: 'Photo of your TIN certificate or slip', number: 'TIN number' },
  nin: { label: "Representative's NIN", hint: 'Photo of the NIN slip or card', number: 'NIN (11 digits)' },
  utility: { label: 'Utility bill', hint: 'Recent bill (electricity, water…) showing the business address' },
  student_id: { label: 'Student ID card', hint: 'Your school ID card (school name, your name and photo visible)' },
};

/** Which documents this partner must send. */
export function requiredDocs(category: string, isStudent: boolean): DocType[] {
  if (String(category).toLowerCase().includes('wash')) {
    return isStudent ? ['utility', 'nin', 'student_id'] : ['cac', 'utility', 'nin'];
  }
  return ['cac', 'tin', 'nin', 'utility'];
}

export function useVerification() {
  const [data, setData] = useState<Verification | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      const { data: v, error } = await supabase.rpc('hemera_my_verification');
      if (!error && v && typeof v === 'object') setData(v as Verification);
    } catch {}
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') load(); });
    return () => sub.remove();
  }, [load]);
  return { data, loading, reload: load };
}

/** Uploads one photo into the partner's private folder and returns its path. */
export async function uploadDocument(vendorId: string, type: DocType, localUri: string): Promise<string> {
  const res = await fetch(localUri);
  const body = await res.arrayBuffer();
  if (!body.byteLength) throw new Error('Could not read the selected photo.');
  const raw = localUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'jpg';
  const ext = ['png', 'webp', 'heic'].includes(raw) ? raw : 'jpg';
  const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'heic' ? 'image/heic' : 'image/jpeg';
  const path = `${vendorId}/${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from('partner-docs').upload(path, body, { contentType, upsert: false });
  if (error) throw new Error(error.message || 'Upload failed. Please try again.');
  return path;
}
