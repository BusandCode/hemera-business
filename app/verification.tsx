// Hemera Business: Verify Business.
// E-Chop and E-Wash shop owners: NIN, CAC certificate, utility bill, Tax ID (TIN).
// E-Wash students: student ID, NIN, utility bill, passport photograph.
// After sending, this screen shows the status of each document instead of the form. If Hemera
// rejects a document, the reason shows here and only that document needs a new upload.
import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, TextInput, ActivityIndicator } from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../src/components/KeyboardAwareScrollView';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

// PDF upload needs expo-document-picker in the app build. Without it, photos still work.
let DocumentPicker: any = null;
try { DocumentPicker = require('expo-document-picker'); } catch { DocumentPicker = null; }

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';
import {
  DOCS, STATUS_LABEL, requiredDocs, uploadDocument, useVerification,
  type DocStatus, type DocType, type SentDoc,
} from '../src/lib/verification';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

const WARN = '#B45309';
const DOC_STATUS: Record<DocStatus | 'missing', { label: string; color: string; bg: string; icon: any }> = {
  pending: { label: 'Pending review', color: WARN, bg: 'rgba(245,158,11,0.12)', icon: 'clock' },
  verified: { label: 'Verified', color: foodColors.success, bg: 'rgba(52,199,89,0.12)', icon: 'check-circle' },
  rejected: { label: 'Rejected', color: foodColors.primary, bg: 'rgba(226,58,46,0.10)', icon: 'x-circle' },
  missing: { label: 'Not uploaded', color: foodColors.textMuted, bg: 'rgba(0,0,0,0.05)', icon: 'upload' },
};

export default function VerifyBusinessScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const { data, loading, reload } = useVerification();
  const [kind, setKind] = useState<'shop' | 'student' | null>(null);
  const [photos, setPhotos] = useState<Partial<Record<DocType, string>>>({});
  // Picked files that are not photos (PDF): type → file name / mime.
  const [fileInfo, setFileInfo] = useState<Partial<Record<DocType, { name: string; mime: string }>>>({});
  const [sending, setSending] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const category = data?.category ?? vendor?.category ?? '';
  const isWash = String(category).includes('wash');
  const status = data?.status ?? 'not_submitted';
  const firstTime = status === 'not_submitted';
  const isStudent = firstTime ? kind === 'student' : !!data?.is_student;
  const needed = useMemo(
    () => (firstTime ? requiredDocs(category, isStudent) : ((data?.required as DocType[] | undefined) ?? requiredDocs(category, isStudent))),
    [firstTime, category, isStudent, data?.required],
  );
  const sent = useMemo(() => {
    const m = new Map<DocType, SentDoc>();
    for (const d of data?.documents ?? []) m.set(d.type, d);
    return m;
  }, [data?.documents]);
  // Documents to upload now: everything the first time; afterwards only rejected or missing ones.
  const toUpload = firstTime ? needed : needed.filter((t) => !sent.has(t) || sent.get(t)!.status === 'rejected');

  const pick = async (type: DocType, camera: boolean) => {
    try {
      const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setDialog({ tone: 'error', title: 'Permission needed', message: camera ? 'Allow camera access to take a photo of the document.' : 'Allow photo access to choose the document.' });
        return;
      }
      const opts = { mediaTypes: ['images'] as any, quality: 0.7, allowsEditing: false };
      const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (!r.canceled && r.assets?.[0]?.uri) setPhotos((p) => ({ ...p, [type]: r.assets[0].uri }));
    } catch {
      setDialog({ tone: 'error', title: camera ? 'Camera not available' : 'Could not open photos',
        message: camera ? 'Take the photo with your camera app, then tap “Gallery”.' : 'Please try again.' });
    }
  };

  const pickFile = async (type: DocType) => {
    if (!DocumentPicker?.getDocumentAsync) {
      setDialog({ tone: 'error', title: 'PDF upload not available yet', message: 'Please update Hemera Business from the store to upload PDFs. You can take or choose a photo of the document now.' });
      return;
    }
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true, multiple: false });
      const a = r?.assets?.[0];
      if (r?.canceled || !a?.uri) return;
      const mime = String(a.mimeType ?? (String(a.name ?? '').toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'));
      if (a.size && a.size > 10 * 1024 * 1024) {
        setDialog({ tone: 'error', title: 'File too large', message: 'Please choose a file smaller than 10 MB.' });
        return;
      }
      setPhotos((p) => ({ ...p, [type]: a.uri }));
      setFileInfo((f) => ({ ...f, [type]: { name: String(a.name ?? 'Document.pdf'), mime } }));
    } catch {
      setDialog({ tone: 'error', title: 'Could not open files', message: 'Please try again, or take a photo of the document.' });
    }
  };

  const submit = async () => {
    if (!vendor || sending) return;
    for (const t of toUpload) {
      if (!photos[t]) { setDialog({ tone: 'error', title: 'Missing document', message: `Add your ${DOCS[t].label}.` }); return; }
    }
    setSending(true);
    try {
      const docs = [];
      for (const t of toUpload) {
        const path = await uploadDocument(vendor.id, t, photos[t]!, fileInfo[t]?.mime ?? null);
        docs.push({ type: t, path, number: null });
      }
      const { error } = await supabase.rpc('hemera_submit_verification', { p_docs: docs, p_is_student: isWash && isStudent });
      if (error) {
        const m = error.message ?? '';
        setDialog({ tone: 'error', title: "Couldn't send", message: m.includes(':') ? m.split(':').slice(1).join(':').trim() : 'Please try again.' });
        return;
      }
      setPhotos({});
      setFileInfo({});
      await reload();
      setDialog({ tone: 'success', title: 'Documents sent', message: 'Hemera will review them and let you know. This usually takes less than a day.' });
    } catch (e: any) {
      setDialog({ tone: 'error', title: "Couldn't upload", message: e?.message ?? 'Please check your connection and try again.' });
    } finally {
      setSending(false);
    }
  };

  const uploadCard = (t: DocType, reason?: string | null) => (
    <View key={t} style={styles.docCard}>
      <Text style={styles.docTitle}>{DOCS[t].label}</Text>
      <Text style={styles.docHint}>{DOCS[t].hint}</Text>
      {!!reason && (
        <View style={styles.reasonBox}>
          <Feather name="alert-circle" size={ms(13)} color={foodColors.primary} />
          <Text style={styles.reasonText}>Rejected: {reason}</Text>
        </View>
      )}
      {photos[t] ? (
        <View>
          {fileInfo[t]?.mime === 'application/pdf' ? (
            <View style={styles.fileBox}>
              <Feather name="file-text" size={ms(22)} color={foodColors.primary} />
              <Text style={styles.fileName} numberOfLines={2}>{fileInfo[t]!.name}</Text>
            </View>
          ) : (
            <Image source={{ uri: photos[t] }} style={styles.preview} resizeMode="cover" />
          )}
          <TouchableOpacity onPress={() => {
            setPhotos((p) => { const n = { ...p }; delete n[t]; return n; });
            setFileInfo((f) => { const n = { ...f }; delete n[t]; return n; });
          }}>
            <Text style={styles.change}>Remove and choose again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.pickRow}>
          <TouchableOpacity style={styles.pickBtn} onPress={() => pick(t, true)} activeOpacity={0.85}>
            <Feather name="camera" size={ms(15)} color={foodColors.primary} />
            <Text style={styles.pickText}>Camera</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.pickBtn} onPress={() => pick(t, false)} activeOpacity={0.85}>
            <Feather name="image" size={ms(15)} color={foodColors.primary} />
            <Text style={styles.pickText}>Gallery</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.pickBtn} onPress={() => pickFile(t)} activeOpacity={0.85}>
            <Feather name="file-text" size={ms(15)} color={foodColors.primary} />
            <Text style={styles.pickText}>PDF</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  const overall =
    status === 'approved'
      ? { icon: 'check-circle', color: foodColors.success, bg: 'rgba(52,199,89,0.10)',
          text: data?.waived ? 'Your business is verified.' : 'All your documents were verified.' }
      : status === 'pending'
        ? { icon: 'clock', color: WARN, bg: 'rgba(245,158,11,0.12)', text: "Hemera is reviewing your documents. We'll notify you when it's done." }
        : status === 'rejected'
          ? { icon: 'alert-triangle', color: foodColors.primary, bg: 'rgba(226,58,46,0.08)', text: 'Some documents need your attention. Upload a new one where shown below.' }
          : null;

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => (firstTime && isWash && kind ? setKind(null) : router.back())}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Verify Business</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(28) }]} keyboardShouldPersistTaps="handled">
        {loading && !data ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(30) }} />
        ) : firstTime && isWash && !kind ? (
          // E-Wash: shop owner or student?
          <>
            <Text style={styles.question}>Are you a Shop Owner or a Student?</Text>
            <Text style={styles.intro}>This decides which documents you need to send.</Text>
            <ChoiceCard icon="home" title="Shop Owner" text="NIN, CAC certificate, utility bill and Tax ID (TIN)" onPress={() => setKind('shop')} />
            <ChoiceCard icon="book-open" title="Student" text="Student ID, NIN, utility bill and passport photograph" onPress={() => setKind('student')} />
          </>
        ) : firstTime ? (
          // First time: the upload form
          <>
            <View style={[styles.statusPill, { backgroundColor: DOC_STATUS.missing.bg }]}>
              <Text style={[styles.statusPillText, { color: foodColors.textSecondary }]}>Status: {STATUS_LABEL.not_submitted}</Text>
            </View>
            <Text style={styles.intro}>
              {isWash
                ? `Send these as a ${isStudent ? 'student' : 'shop owner'} so Hemera can approve your laundry. Hemera checks each one.`
                : 'Send these so Hemera can approve your restaurant. Hemera checks each one.'}
            </Text>
            {needed.map((t) => uploadCard(t))}
            <TouchableOpacity style={[styles.submit, sending && { opacity: 0.6 }]} onPress={submit} disabled={sending} activeOpacity={0.85}>
              {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Send documents</Text>}
            </TouchableOpacity>
          </>
        ) : (
          // After sending: the status of each document
          <>
            {overall && (
              <View style={[styles.statusCard, { backgroundColor: overall.bg }]}>
                <Feather name={overall.icon as any} size={ms(26)} color={overall.color} />
                <Text style={[styles.statusTitle, { color: overall.color }]}>{STATUS_LABEL[status]}</Text>
                <Text style={styles.statusText}>{overall.text}</Text>
              </View>
            )}
            {isWash && <Text style={styles.kindNote}>Verified as: {data?.is_student ? 'Student' : 'Shop owner'}</Text>}

            {needed.map((t) => {
              const d = sent.get(t);
              const st = DOC_STATUS[d?.status ?? 'missing'];
              return (
                <View key={t} style={styles.rowCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.docTitle}>{DOCS[t].label}</Text>
                    {d?.status === 'rejected' && !!d.reason && <Text style={styles.rowReason}>{d.reason}</Text>}
                  </View>
                  <View style={[styles.badge, { backgroundColor: st.bg }]}>
                    <Feather name={st.icon} size={ms(12)} color={st.color} />
                    <Text style={[styles.badgeText, { color: st.color }]}>{st.label}</Text>
                  </View>
                </View>
              );
            })}

            {toUpload.length > 0 && status !== 'approved' && (
              <>
                <Text style={styles.section}>Upload a new document</Text>
                {toUpload.map((t) => uploadCard(t, sent.get(t)?.status === 'rejected' ? sent.get(t)?.reason : null))}
                <TouchableOpacity style={[styles.submit, sending && { opacity: 0.6 }]} onPress={submit} disabled={sending} activeOpacity={0.85}>
                  {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Send {toUpload.length === 1 ? 'document' : 'documents'}</Text>}
                </TouchableOpacity>
              </>
            )}
            <Text style={styles.footer}>Questions? Contact Hemera support from your Profile.</Text>
          </>
        )}
      </ScrollView>

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

function ChoiceCard({ icon, title, text, onPress }: { icon: any; title: string; text: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.choice} onPress={onPress} activeOpacity={0.85}>
      <View style={styles.choiceIcon}><Feather name={icon} size={ms(20)} color={foodColors.primary} /></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.choiceTitle}>{title}</Text>
        <Text style={styles.choiceText}>{text}</Text>
      </View>
      <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ms(20), paddingBottom: ms(12) },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },
  intro: { fontSize: ms(12.5), lineHeight: ms(19), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginBottom: ms(14) },
  statusCard: { alignItems: 'center', borderRadius: ms(16), padding: ms(22), marginBottom: ms(16), gap: ms(6) },
  statusTitle: { fontSize: ms(16), fontFamily: fonts.poppins.bold },
  statusText: { fontSize: ms(12.5), lineHeight: ms(19), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'center' },
  studentRow: { flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(12) },
  studentTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  studentText: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  docCard: { backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(12) },
  docTitle: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  docHint: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2), marginBottom: ms(10) },
  input: { borderWidth: 1, borderColor: foodColors.border, borderRadius: ms(10), paddingHorizontal: ms(12), paddingVertical: ms(10), fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, marginBottom: ms(10) },
  pickRow: { flexDirection: 'row', gap: ms(10) },
  pickBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(6), borderWidth: 1, borderColor: foodColors.border, borderRadius: ms(10), paddingVertical: ms(11) },
  pickText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  preview: { width: '100%', height: ms(160), borderRadius: ms(10), backgroundColor: foodColors.border },
  fileBox: { flexDirection: 'row', alignItems: 'center', gap: ms(10), borderWidth: 1, borderColor: foodColors.border, borderRadius: ms(10), padding: ms(14), backgroundColor: 'rgba(226,58,46,0.05)' },
  fileName: { flex: 1, fontSize: ms(13), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary },
  change: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.primary, marginTop: ms(8) },
  submit: { backgroundColor: foodColors.primary, borderRadius: ms(14), paddingVertical: ms(15), alignItems: 'center', marginTop: ms(6) },
  submitText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  question: { fontSize: ms(17), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(6), marginBottom: ms(4) },
  choice: { flexDirection: 'row', alignItems: 'center', gap: ms(12), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(16), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(12) },
  choiceIcon: { width: ms(40), height: ms(40), borderRadius: ms(20), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(226,58,46,0.08)' },
  choiceTitle: { fontSize: ms(14.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  choiceText: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  statusPill: { alignSelf: 'flex-start', borderRadius: ms(20), paddingHorizontal: ms(12), paddingVertical: ms(5), marginBottom: ms(10) },
  statusPillText: { fontSize: ms(11.5), fontFamily: fonts.poppins.semiBold },
  kindNote: { fontSize: ms(12), fontFamily: fonts.poppins.medium, color: foodColors.textSecondary, marginBottom: ms(10) },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: ms(10), backgroundColor: foodColors.surface, borderRadius: ms(14), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(10) },
  rowReason: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.primary, marginTop: ms(3) },
  badge: { flexDirection: 'row', alignItems: 'center', gap: ms(4), borderRadius: ms(20), paddingHorizontal: ms(9), paddingVertical: ms(4) },
  badgeText: { fontSize: ms(11), fontFamily: fonts.poppins.semiBold },
  section: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(10), marginBottom: ms(10) },
  reasonBox: { flexDirection: 'row', alignItems: 'flex-start', gap: ms(6), backgroundColor: 'rgba(226,58,46,0.08)', borderRadius: ms(10), padding: ms(10), marginBottom: ms(10) },
  reasonText: { flex: 1, fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.primary },
  footer: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, textAlign: 'center', marginTop: ms(8) },
});
