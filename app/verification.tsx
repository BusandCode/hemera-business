// Hemera Business: verification documents.
// Send them once; after sending you only see the status. If Hemera can't accept them you see the
// reason and can send them again. Approved = account activated.
import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, TextInput, ActivityIndicator, Switch } from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../src/components/KeyboardAwareScrollView';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

import { foodColors } from '../src/constants/foodColors';
import { fonts } from '../src/constants/typography';
import { ms } from '../src/utils/responsive';
import { useAuth } from '../src/context/AuthContext';
import { supabase } from '../src/lib/supabase';
import { DOCS, requiredDocs, uploadDocument, useVerification, type DocType } from '../src/lib/verification';
import { VendorDialog, type VendorDialogConfig } from '../src/components/VendorDialog';

export default function VerificationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const { data, loading, reload } = useVerification();
  const [student, setStudent] = useState<boolean | null>(null);
  const [photos, setPhotos] = useState<Partial<Record<DocType, string>>>({});
  const [numbers, setNumbers] = useState<Partial<Record<DocType, string>>>({});
  const [sending, setSending] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);

  const isWash = String(data?.category ?? vendor?.category ?? '').includes('wash');
  const isStudent = student ?? !!data?.is_student;
  const needed = useMemo(() => requiredDocs(data?.category ?? vendor?.category ?? '', isStudent), [data?.category, vendor?.category, isStudent]);

  const pick = async (type: DocType, camera: boolean) => {
    try {
      await pickInner(type, camera);
    } catch {
      setDialog({ tone: 'error', title: camera ? 'Camera not available' : 'Could not open photos',
        message: camera ? 'Take the photo with your camera app, then tap “Choose photo”.' : 'Please try again.' });
    }
  };

  const pickInner = async (type: DocType, camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setDialog({ tone: 'error', title: 'Permission needed', message: camera ? 'Allow camera access to take a photo of the document.' : 'Allow photo access to choose the document.' });
      return;
    }
    const opts = { mediaTypes: ['images'] as any, quality: 0.7, allowsEditing: false };
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!r.canceled && r.assets?.[0]?.uri) setPhotos((p) => ({ ...p, [type]: r.assets[0].uri }));
  };

  const submit = async () => {
    if (!vendor || sending) return;
    for (const t of needed) {
      if (!photos[t]) { setDialog({ tone: 'error', title: 'Missing document', message: `Add your ${DOCS[t].label}.` }); return; }
      if (DOCS[t].number && (numbers[t] ?? '').replace(/\D/g, '').length < 8) {
        setDialog({ tone: 'error', title: 'Number needed', message: `Enter the ${DOCS[t].number}.` }); return;
      }
    }
    setSending(true);
    try {
      const docs = [];
      for (const t of needed) {
        const path = await uploadDocument(vendor.id, t, photos[t]!);
        docs.push({ type: t, path, number: DOCS[t].number ? (numbers[t] ?? '').trim() : null });
      }
      const { error } = await supabase.rpc('hemera_submit_verification', { p_docs: docs, p_is_student: isWash && isStudent });
      if (error) {
        const m = error.message ?? '';
        setDialog({ tone: 'error', title: "Couldn't send", message: m.includes(':') ? m.split(':').slice(1).join(':').trim() : 'Please try again.' });
        return;
      }
      setPhotos({});
      setNumbers({});
      await reload();
      setDialog({ tone: 'success', title: 'Documents sent', message: 'Hemera will review them and let you know. This usually takes less than a day.' });
    } catch (e: any) {
      setDialog({ tone: 'error', title: "Couldn't upload", message: e?.message ?? 'Please check your connection and try again.' });
    } finally {
      setSending(false);
    }
  };

  const status = data?.status ?? 'not_submitted';
  const showForm = status === 'not_submitted' || status === 'rejected';

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Feather name="arrow-left" size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Verification documents</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(28) }]} keyboardShouldPersistTaps="handled">
        {loading && !data ? (
          <ActivityIndicator color={foodColors.primary} style={{ marginTop: ms(30) }} />
        ) : status === 'approved' ? (
          <StatusCard icon="check-circle" color={foodColors.success} bg="rgba(52,199,89,0.10)" title="Account activated"
            text={isWash ? 'Your documents were approved. Your account is active.' : 'Your documents were approved. Your account is active and Hemera can approve your store.'} />
        ) : status === 'pending' ? (
          <StatusCard icon="clock" color="#B45309" bg="rgba(245,158,11,0.12)" title="Under review"
            text="Hemera is reviewing your documents. We'll notify you as soon as it's done." />
        ) : (
          <>
            {status === 'rejected' && (
              <StatusCard icon="alert-triangle" color={foodColors.primary} bg="rgba(226,58,46,0.08)" title="Documents not approved"
                text={`${data?.note || 'Some documents could not be accepted.'} Please send them again.`} />
            )}
            <Text style={styles.intro}>
              {isWash
                ? 'Send these so Hemera can approve your laundry. Once sent, you won’t be able to view them again.'
                : 'Send these so Hemera can approve your store. Once sent, you won’t be able to view them again.'}
            </Text>

            {isWash && (
              <View style={styles.studentRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.studentTitle}>I'm a student</Text>
                  <Text style={styles.studentText}>Students send their school ID card instead of a CAC certificate.</Text>
                </View>
                <Switch value={isStudent} onValueChange={(v) => setStudent(v)} trackColor={{ true: foodColors.primary }} />
              </View>
            )}

            {needed.map((t) => (
              <View key={t} style={styles.docCard}>
                <Text style={styles.docTitle}>{DOCS[t].label}</Text>
                <Text style={styles.docHint}>{DOCS[t].hint}</Text>
                {DOCS[t].number && (
                  <TextInput
                    style={styles.input}
                    value={numbers[t] ?? ''}
                    onChangeText={(v) => setNumbers((n) => ({ ...n, [t]: v }))}
                    placeholder={DOCS[t].number}
                    placeholderTextColor={foodColors.textMuted}
                    keyboardType="number-pad"
                    maxLength={20}
                  />
                )}
                {photos[t] ? (
                  <View>
                    <Image source={{ uri: photos[t] }} style={styles.preview} resizeMode="cover" />
                    <TouchableOpacity onPress={() => setPhotos((p) => { const n = { ...p }; delete n[t]; return n; })}>
                      <Text style={styles.change}>Remove and choose again</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.pickRow}>
                    <TouchableOpacity style={styles.pickBtn} onPress={() => pick(t, true)} activeOpacity={0.85}>
                      <Feather name="camera" size={ms(15)} color={foodColors.primary} />
                      <Text style={styles.pickText}>Take photo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.pickBtn} onPress={() => pick(t, false)} activeOpacity={0.85}>
                      <Feather name="image" size={ms(15)} color={foodColors.primary} />
                      <Text style={styles.pickText}>Choose photo</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))}

            <TouchableOpacity style={[styles.submit, sending && { opacity: 0.6 }]} onPress={submit} disabled={sending} activeOpacity={0.85}>
              {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Send documents</Text>}
            </TouchableOpacity>
          </>
        )}
        {!showForm && <Text style={styles.footer}>Questions? Contact Hemera support from your Profile.</Text>}
      </ScrollView>

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

function StatusCard({ icon, color, bg, title, text }: { icon: any; color: string; bg: string; title: string; text: string }) {
  return (
    <View style={[styles.statusCard, { backgroundColor: bg }]}>
      <Feather name={icon} size={ms(26)} color={color} />
      <Text style={[styles.statusTitle, { color }]}>{title}</Text>
      <Text style={styles.statusText}>{text}</Text>
    </View>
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
  change: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.primary, marginTop: ms(8) },
  submit: { backgroundColor: foodColors.primary, borderRadius: ms(14), paddingVertical: ms(15), alignItems: 'center', marginTop: ms(6) },
  submitText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  footer: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, textAlign: 'center', marginTop: ms(8) },
});
