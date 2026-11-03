// Verify Business (Profile → Verify Business): documents, each reviewed by Hemera on its own.
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { supabase } from './supabase';

export type VerificationStatus = 'not_submitted' | 'pending' | 'approved' | 'rejected';
export type DocStatus = 'pending' | 'verified' | 'rejected';
export type DocType = 'nin' | 'cac' | 'utility' | 'tin' | 'student_id' | 'passport';
export type SentDoc = { type: DocType; status: DocStatus; reason: string | null; uploaded_at: string | null };
export type Verification = {
  status: VerificationStatus;
  note: string | null;
  is_student: boolean;
  waived?: boolean;
  category: string;
  submitted_at: string | null;
  required?: DocType[];
  documents?: SentDoc[];
};

/** Overall status, as the partner sees it. */
export const STATUS_LABEL: Record<VerificationStatus, string> = {
  not_submitted: 'Not submitted',
  pending: 'Pending review',
  rejected: 'Action required',
  approved: 'Verified',
};

export const DOCS: Record<DocType, { label: string; hint: string; number?: string }> = {
  nin: { label: 'NIN', hint: 'Photo of the NIN card or slip of the business representative', number: 'NIN (11 digits)' },
  cac: { label: 'CAC certificate', hint: 'Photo of your CAC registration certificate' },
  utility: { label: 'Utility bill', hint: 'Recent bill (electricity, water…) showing the business address' },
  tin: { label: 'Tax ID (TIN)', hint: 'Photo of your TIN certificate or slip', number: 'TIN number' },
  student_id: { label: 'Student ID', hint: 'Your student ID or school identification (school name, your name and photo visible)' },
  passport: { label: 'Passport photograph', hint: 'A clear, recent passport photo of your face' },
};

/** Which documents this partner must send. */
export function requiredDocs(category: string, isStudent: boolean): DocType[] {
  if (String(category).toLowerCase().includes('wash') && isStudent) return ['student_id', 'nin', 'utility', 'passport'];
  return ['nin', 'cac', 'utility', 'tin'];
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
