import { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator, Platform, RefreshControl, KeyboardAvoidingView, Image,
} from 'react-native';
import { KeyboardAwareScrollView as ScrollView } from '../../src/components/KeyboardAwareScrollView';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../../src/constants/foodColors';
import { fonts } from '../../src/constants/typography';
import { ms } from '../../src/utils/responsive';
import { useAuth } from '../../src/context/AuthContext';
import { useVendorAccess } from '../../src/hooks/useVendorAccess';
import { VendorDialog, type VendorDialogConfig } from '../../src/components/VendorDialog';
import { HoursEditor } from '../../src/components/store/HoursEditor';
import { CUISINES, MAX_CUISINES, PRICE_LEVELS } from '../../src/constants/cuisines';
import { StoreOnboardingCarousel } from '../../src/components/store/StoreOnboardingCarousel';
import { LiveOpenStatus } from '../../src/components/store/LiveOpenStatus';
import { ReviewsSummaryLink } from '../../src/components/store/ReviewsSummaryLink';
import {
  DAYS, DESCRIPTION_MAX,
  createStore, updateStore, deleteStore, useMyStore, uploadStoreCover, uploadStoreLogo, isLocalImage,
  defaultSchedule, normalizeSchedule, validateSchedule, formatDayHours,
  hasSeenApprovedCarousel, markApprovedCarouselSeen,
  type Store, type WeeklySchedule, type DayKey,
} from '../../src/lib/store';

type Mode = 'view' | 'form';

export default function StoreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { vendor } = useAuth();
  const access = useVendorAccess();
  const { store, setStore, loading, reload } = useMyStore(vendor?.id);

  const [mode, setMode] = useState<Mode>('view');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);
  const [showCarousel, setShowCarousel] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [schedule, setSchedule] = useState<WeeklySchedule>(defaultSchedule());
  const [scheduleErrors, setScheduleErrors] = useState<Partial<Record<DayKey | 'all', string>>>({});
  const [nameError, setNameError] = useState('');
  const [coverUri, setCoverUri] = useState<string | null>(null); // local photo or saved URL
  const [logoUri, setLogoUri] = useState<string | null>(null); // local photo or saved URL
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [priceLevel, setPriceLevel] = useState<string>('₦');

  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  // Show the approved carousel once per store.
  useEffect(() => {
    let cancelled = false;
    if (store?.status === 'approved') {
      hasSeenApprovedCarousel(store.id).then((seen) => { if (!cancelled) setShowCarousel(!seen); });
    } else {
      setShowCarousel(false);
    }
    return () => { cancelled = true; };
  }, [store?.id, store?.status]);

  const fillForm = (s: Store | null) => {
    setName(s?.name ?? vendor?.business_name ?? '');
    setDescription((s?.description ?? '').slice(0, DESCRIPTION_MAX));
    setAddress(s?.address ?? vendor?.address ?? '');
    setSchedule(normalizeSchedule(s?.hours_schedule));
    setCoverUri(s?.cover_url ?? null);
    setLogoUri(s?.logo_url ?? null);
    setCuisines(s?.cuisines ?? []);
    setPriceLevel(s?.price_level ?? '₦');
    setScheduleErrors({});
    setNameError('');
  };

  // No store yet → straight into the create form.
  useEffect(() => {
    if (!loading && !store) { fillForm(null); setMode('form'); }
    if (!loading && store && mode === 'form' && !saving) { /* keep editing */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, store?.id]);

  const onRefresh = async () => { setRefreshing(true); await reload(); setRefreshing(false); };

  const startEdit = () => { fillForm(store); setMode('form'); };

  const pickPhoto = async (aspect: [number, number], onPicked: (uri: string) => void) => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setDialog({
        tone: 'error',
        title: 'Photos permission needed',
        message: 'Allow access to your photos to add a photo of your store.',
      });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect,
      quality: 0.7,
    });
    if (!result.canceled && result.assets?.[0]?.uri) onPicked(result.assets[0].uri);
  };
  const pickCover = () => pickPhoto([16, 9], setCoverUri);
  const pickLogo = () => pickPhoto([1, 1], setLogoUri);

  const toggleCuisine = (c: string) => {
    setCuisines((cur) => {
      if (cur.includes(c)) return cur.filter((x) => x !== c);
      if (cur.length >= MAX_CUISINES) return cur;
      return [...cur, c];
    });
  };

  const submit = async () => {
    if (!vendor || saving) return;
    const errs = validateSchedule(schedule);
    setScheduleErrors(errs);
    const nErr = name.trim() ? '' : 'Enter a name for your store.';
    setNameError(nErr);
    if (nErr || Object.keys(errs).length) return;

    setSaving(true);
    try {
      let coverUrl: string | null = coverUri;
      if (coverUri && isLocalImage(coverUri)) {
        try {
          coverUrl = await uploadStoreCover(vendor.id, coverUri);
        } catch (e: any) {
          setDialog({ tone: 'error', title: "Couldn't upload cover photo", message: e?.message ?? 'Please try again.' });
          return;
        }
      }
      let logoUrl: string | null = logoUri;
      if (logoUri && isLocalImage(logoUri)) {
        try {
          logoUrl = await uploadStoreLogo(vendor.id, logoUri);
        } catch (e: any) {
          setDialog({ tone: 'error', title: "Couldn't upload logo", message: e?.message ?? 'Please try again.' });
          return;
        }
      }
      const input = { name, description, address, schedule, coverUrl, logoUrl, cuisines, priceLevel };
      const wasRejected = store?.status === 'rejected';
      const saved = store ? await updateStore(store.id, input) : await createStore(vendor.id, input);
      setStore(saved);
      setMode('view');
      setDialog({
        tone: 'success',
        title: !store ? 'Store submitted' : wasRejected ? 'Store resubmitted' : 'Store updated',
        message: !store || wasRejected
          ? 'Your store details were submitted successfully. Hemera will review them and notify you.'
          : 'Your changes are saved.',
      });
    } catch (e: any) {
      setDialog({ tone: 'error', title: "Couldn't save your store", message: e?.message ?? 'Please try again.' });
      reload();
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = () => {
    if (!store) return;
    setDialog({
      tone: 'confirm',
      title: 'Delete this store?',
      message:
        'Customers will no longer see it and its products are removed from E-Chop. Your past orders and earnings are kept. You can create a new store afterwards.',
      primaryLabel: 'Delete store',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setSaving(true);
        try {
          await deleteStore(store.id);
          setStore(null);
          fillForm(null);
          setMode('form');
          setDialog({ tone: 'success', title: 'Store deleted', message: 'You can create a new store whenever you are ready.' });
        } catch (e: any) {
          setDialog({ tone: 'error', title: "Couldn't delete store", message: e?.message ?? 'Please try again.' });
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const dismissCarousel = () => {
    if (store) markApprovedCarouselSeen(store.id);
    setShowCarousel(false);
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={foodColors.primary} />
      </View>
    );
  }

  const title = mode === 'form' ? (store ? 'Edit store' : 'Create your store') : 'My store';

  return (
    <KeyboardAvoidingView style={styles.container} behavior="padding">
      <StatusBar style="dark" />

      <View style={[styles.header, { paddingTop: insets.top + ms(8) }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => (mode === 'form' && store ? setMode('view') : router.back())}
        >
          <Feather name={mode === 'form' && store ? 'x' : 'arrow-left'} size={ms(22)} color={foodColors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{title}</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + ms(28) }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={mode === 'view' ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
      >
        {!access.approved && (
          <View style={[styles.banner, styles.bannerAmber]}>
            <Feather name="clock" size={ms(15)} color="#B45309" />
            <Text style={[styles.bannerText, { color: '#B45309' }]}>
              Your business account is awaiting approval. You can create your store once Hemera approves your account.
            </Text>
          </View>
        )}

        {mode === 'view' && store ? (
          <StoreView
            store={store}
            showCarousel={showCarousel}
            onDismissCarousel={dismissCarousel}
            onAddProducts={() => { dismissCarousel(); router.push('/products' as any); }}
            onEdit={startEdit}
            onDelete={confirmDelete}
            busy={saving}
          />
        ) : (
          <>
            {store?.status === 'rejected' && store.rejection_reason ? (
              <View style={[styles.banner, styles.bannerRed]}>
                <Feather name="alert-circle" size={ms(15)} color={foodColors.error} />
                <Text style={[styles.bannerText, { color: foodColors.error }]}>
                  Fix this and resubmit: {store.rejection_reason}
                </Text>
              </View>
            ) : null}
            {!store && (
              <Text style={styles.intro}>
                Tell customers about your store. Hemera reviews every new store before it goes live.
              </Text>
            )}

            <Text style={styles.label}>Cover photo</Text>
            <Text style={styles.hint}>Shown at the top of your store page in the Hemera app. A wide photo works best.</Text>
            <TouchableOpacity style={styles.coverPicker} onPress={pickCover} activeOpacity={0.85} disabled={saving}>
              {coverUri ? (
                <Image source={{ uri: coverUri }} style={styles.coverImage} resizeMode="cover" />
              ) : (
                <View style={styles.coverEmpty}>
                  <Feather name="image" size={ms(26)} color={foodColors.textMuted} />
                  <Text style={styles.coverEmptyText}>Add a cover photo</Text>
                </View>
              )}
            </TouchableOpacity>
            {coverUri ? (
              <View style={styles.coverActions}>
                <TouchableOpacity onPress={pickCover} disabled={saving}>
                  <Text style={styles.coverActionText}>Change photo</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setCoverUri(null)} disabled={saving}>
                  <Text style={[styles.coverActionText, { color: foodColors.error }]}>Remove</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <Text style={styles.label}>Logo</Text>
            <View style={styles.logoRow}>
              <TouchableOpacity style={styles.logoPicker} onPress={pickLogo} activeOpacity={0.85} disabled={saving}>
                {logoUri ? (
                  <Image source={{ uri: logoUri }} style={styles.logoImage} resizeMode="cover" />
                ) : (
                  <Feather name="camera" size={ms(20)} color={foodColors.textMuted} />
                )}
              </TouchableOpacity>
              <View style={styles.logoTextCol}>
                <Text style={styles.hint}>Shown in a circle on your store page. A square image works best.</Text>
                <View style={styles.logoActionRow}>
                  <TouchableOpacity onPress={pickLogo} disabled={saving}>
                    <Text style={styles.coverActionText}>{logoUri ? 'Change logo' : 'Add logo'}</Text>
                  </TouchableOpacity>
                  {logoUri ? (
                    <TouchableOpacity onPress={() => setLogoUri(null)} disabled={saving}>
                      <Text style={[styles.coverActionText, { color: foodColors.error }]}>Remove</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            </View>

            <Text style={styles.label}>Store name</Text>
            <TextInput
              style={[styles.input, !!nameError && styles.inputError]}
              value={name}
              onChangeText={(t) => { setName(t); if (nameError) setNameError(''); }}
              placeholder="e.g. Mama's Kitchen"
              placeholderTextColor={foodColors.textMuted}
              maxLength={60}
            />
            {!!nameError && <Text style={styles.fieldError}>{nameError}</Text>}

            <View style={styles.labelRow}>
              <Text style={styles.label}>Short description</Text>
              <Text style={[styles.counter, description.length >= DESCRIPTION_MAX && styles.counterFull]}>
                {description.length}/{DESCRIPTION_MAX}
              </Text>
            </View>
            <TextInput
              style={styles.input}
              value={description}
              onChangeText={(t) => setDescription(t.replace(/\n/g, ' ').slice(0, DESCRIPTION_MAX))}
              placeholder="e.g. Home-style jollof, soups and grills"
              placeholderTextColor={foodColors.textMuted}
              maxLength={DESCRIPTION_MAX}
              numberOfLines={1}
              returnKeyType="next"
            />

            <Text style={styles.label}>Address</Text>
            <TextInput
              style={styles.input}
              value={address}
              onChangeText={setAddress}
              placeholder="Street address"
              placeholderTextColor={foodColors.textMuted}
            />

            <View style={styles.labelRow}>
              <Text style={styles.label}>Cuisine</Text>
              <Text style={styles.counter}>{cuisines.length}/{MAX_CUISINES}</Text>
            </View>
            <Text style={styles.hint}>Pick up to {MAX_CUISINES}. Customers see them as e.g. "Nigerian · Rice · Grills".</Text>
            <View style={styles.chipWrap}>
              {CUISINES.map((c) => {
                const on = cuisines.includes(c);
                const full = !on && cuisines.length >= MAX_CUISINES;
                return (
                  <TouchableOpacity
                    key={c}
                    style={[styles.chip, on && styles.chipOn, full && styles.chipDisabled]}
                    onPress={() => toggleCuisine(c)}
                    disabled={full || saving}
                    activeOpacity={0.8}
                  >
                    {/* {on && <Feather name="check" size={ms(12)} color="#fff" />} */}
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{c}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>Price range</Text>
            <View style={styles.segment}>
              {PRICE_LEVELS.map((p) => {
                const on = priceLevel === p.value;
                return (
                  <TouchableOpacity
                    key={p.value}
                    style={[styles.segmentItem, on && styles.segmentItemOn]}
                    onPress={() => setPriceLevel(p.value)}
                    disabled={saving}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.segmentValue, on && styles.segmentTextOn]}>{p.value}</Text>
                    <Text style={[styles.segmentLabel, on && styles.segmentTextOn]}>{p.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>Opening hours</Text>
            <Text style={styles.hint}>Tap a day to set it open or closed and choose times.</Text>
            <HoursEditor value={schedule} onChange={(s) => { setSchedule(s); setScheduleErrors({}); }} errors={scheduleErrors} />

            <TouchableOpacity
              style={[styles.primaryBtn, (saving || !access.approved) && styles.btnDisabled]}
              onPress={submit}
              disabled={saving || !access.approved}
              activeOpacity={0.85}
            >
              {saving ? <ActivityIndicator color="#fff" /> : (
                <Text style={styles.primaryBtnText}>
                  {!store ? 'Submit for review' : store.status === 'rejected' ? 'Resubmit for review' : 'Save changes'}
                </Text>
              )}
            </TouchableOpacity>
            {store && (
              <TouchableOpacity style={styles.textBtn} onPress={() => setMode('view')} disabled={saving}>
                <Text style={styles.textBtnText}>Cancel</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </ScrollView>

      <VendorDialog visible={!!dialog} config={dialog} onClose={() => setDialog(null)} />
    </KeyboardAvoidingView>
  );
}

function StoreView({
  store, showCarousel, onDismissCarousel, onAddProducts, onEdit, onDelete, busy,
}: {
  store: Store;
  showCarousel: boolean;
  onDismissCarousel: () => void;
  onAddProducts: () => void;
  onEdit: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const schedule = normalizeSchedule(store.hours_schedule);
  const status = STATUS_UI[store.status] ?? STATUS_UI.pending;

  return (
    <>
      {store.status === 'approved' && showCarousel ? (
        <StoreOnboardingCarousel onAddProducts={onAddProducts} onDismiss={onDismissCarousel} />
      ) : (
        <View style={[styles.statusCard, { borderColor: status.border }]}>
          <View style={[styles.statusPill, { backgroundColor: status.bg }]}>
            <Feather name={status.icon} size={ms(12)} color={status.color} />
            <Text style={[styles.statusText, { color: status.color }]}>{status.label}</Text>
          </View>
          <Text style={styles.statusTitle}>{status.title}</Text>
          <Text style={styles.statusBody}>{status.body}</Text>

          {store.status === 'rejected' && (
            <View style={styles.reasonBox}>
              <Text style={styles.reasonLabel}>Reason</Text>
              <Text style={styles.reasonText}>{store.rejection_reason || 'No reason was given.'}</Text>
            </View>
          )}

          {store.status === 'approved' && (
            <TouchableOpacity style={styles.inlineBtn} onPress={onAddProducts}>
              <Text style={styles.inlineBtnText}>Manage products</Text>
              <Feather name="arrow-right" size={ms(14)} color={foodColors.primary} />
            </TouchableOpacity>
          )}
          {store.status === 'rejected' && (
            <TouchableOpacity style={styles.inlineBtn} onPress={onEdit}>
              <Text style={styles.inlineBtnText}>Edit and resubmit</Text>
              <Feather name="arrow-right" size={ms(14)} color={foodColors.primary} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {store.status === 'approved' && <LiveOpenStatus refreshKey={store.hours ?? ''} />}
      {store.status === 'approved' && <ReviewsSummaryLink storeId={store.id} />}

      <Text style={styles.sectionLabel}>COVER PHOTO</Text>
      {store.cover_url ? (
        <Image source={{ uri: store.cover_url }} style={[styles.coverImage, styles.coverView]} resizeMode="cover" />
      ) : (
        <TouchableOpacity style={[styles.coverPicker, styles.coverView]} onPress={onEdit} disabled={busy || store.status === 'suspended'} activeOpacity={0.85}>
          <View style={styles.coverEmpty}>
            <Feather name="image" size={ms(24)} color={foodColors.textMuted} />
            <Text style={styles.coverEmptyText}>No cover photo yet</Text>
            <Text style={styles.coverEmptyHint}>Add one so customers recognise your store.</Text>
          </View>
        </TouchableOpacity>
      )}

      <Text style={styles.sectionLabel}>STORE DETAILS</Text>
      <View style={styles.infoCard}>
        <InfoRow label="Name" value={store.name} />
        <InfoRow label="Description" value={store.description || '—'} singleLine />
        <InfoRow label="Address" value={store.address || '—'} />
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Logo</Text>
          {store.logo_url ? (
            <Image source={{ uri: store.logo_url }} style={[styles.logoImage, styles.logoView]} resizeMode="cover" />
          ) : (
            <Text style={styles.infoValue}>—</Text>
          )}
        </View>
        <InfoRow label="Cuisine" value={(store.cuisines ?? []).join(' · ') || '—'} />
        <InfoRow
          label="Price range"
          value={(() => {
            const p = PRICE_LEVELS.find((x) => x.value === (store.price_level ?? '₦'));
            return p ? `${p.value} · ${p.label}` : store.price_level || '—';
          })()}
        />
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Opening hours</Text>
          <View style={styles.hoursList}>
            {DAYS.map((d) => (
              <View key={d.key} style={styles.hoursRow}>
                <Text style={styles.hoursDay}>{d.short}</Text>
                <Text style={[styles.hoursValue, !schedule[d.key].open && styles.hoursClosed]}>
                  {formatDayHours(schedule[d.key])}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </View>

      {store.status !== 'suspended' && (
        <TouchableOpacity style={[styles.secondaryBtn, busy && styles.btnDisabled]} onPress={onEdit} disabled={busy} activeOpacity={0.85}>
          <Feather name="edit-2" size={ms(14)} color={foodColors.textPrimary} />
          <Text style={styles.secondaryBtnText}>Edit store details</Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity style={[styles.dangerBtn, busy && styles.btnDisabled]} onPress={onDelete} disabled={busy} activeOpacity={0.85}>
        <Feather name="trash-2" size={ms(14)} color={foodColors.error} />
        <Text style={styles.dangerBtnText}>Delete store</Text>
      </TouchableOpacity>
    </>
  );
}

function InfoRow({ label, value, singleLine }: { label: string; value: string; singleLine?: boolean }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={singleLine ? 1 : undefined}>{value}</Text>
    </View>
  );
}

const STATUS_UI: Record<string, {
  label: string; title: string; body: string; icon: any; color: string; bg: string; border: string;
}> = {
  pending: {
    label: 'PENDING APPROVAL', icon: 'clock', color: '#B45309', bg: 'rgba(245,158,11,0.14)', border: 'rgba(245,158,11,0.35)',
    title: 'Submitted for review',
    body: 'Your store details were submitted successfully. Hemera will review them and notify you. You can still edit or delete your store.',
  },
  approved: {
    label: 'APPROVED', icon: 'check-circle', color: '#1B7A38', bg: 'rgba(52,199,89,0.14)', border: 'rgba(52,199,89,0.35)',
    title: 'Your store is live',
    body: 'Customers can find your store on E-Chop. Keep your products in stock to receive orders.',
  },
  rejected: {
    label: 'CHANGES NEEDED', icon: 'alert-circle', color: foodColors.error, bg: 'rgba(255,59,48,0.10)', border: 'rgba(255,59,48,0.30)',
    title: 'Your store was not approved',
    body: 'Update your store using the reason below, then resubmit it for review.',
  },
  suspended: {
    label: 'SUSPENDED', icon: 'slash', color: foodColors.error, bg: 'rgba(255,59,48,0.10)', border: 'rgba(255,59,48,0.30)',
    title: 'Your store is suspended',
    body: 'It is hidden from customers. Contact Hemera support to restore it.',
  },
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: foodColors.background },
  centered: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: ms(20), paddingBottom: ms(12),
  },
  backBtn: { width: ms(36), height: ms(36), alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: ms(16), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  content: { paddingHorizontal: ms(20) },

  intro: { fontSize: ms(12), lineHeight: ms(18), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginBottom: ms(4) },
  banner: { flexDirection: 'row', gap: ms(8), alignItems: 'flex-start', borderRadius: ms(12), padding: ms(12), marginBottom: ms(12) },
  bannerAmber: { backgroundColor: 'rgba(245,158,11,0.12)' },
  bannerRed: { backgroundColor: 'rgba(255,59,48,0.08)' },
  bannerText: { flex: 1, fontSize: ms(11.5), lineHeight: ms(17), fontFamily: fonts.poppins.medium ?? fonts.poppins.regular },

  label: { fontSize: ms(12), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary, marginTop: ms(14), marginBottom: ms(6) },
  labelRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  counter: { fontSize: ms(11), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted, marginBottom: ms(6) },
  counterFull: { color: foodColors.primary },
  hint: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, marginTop: -ms(2), marginBottom: ms(8) },
  input: {
    backgroundColor: foodColors.surface, borderRadius: ms(12),
    paddingHorizontal: ms(14),
    paddingVertical: Platform.OS === 'ios' ? ms(13) : ms(10),
    fontSize: ms(13.5), fontFamily: fonts.poppins.regular,
    color: foodColors.textPrimary, borderWidth: 1, borderColor: foodColors.border,
  },
  inputError: { borderColor: foodColors.error },
  fieldError: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.error, marginTop: ms(4) },

  statusCard: { backgroundColor: foodColors.surface, borderRadius: ms(18), padding: ms(16), borderWidth: 1, marginBottom: ms(8) },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: ms(6), alignSelf: 'flex-start', paddingHorizontal: ms(10), paddingVertical: ms(5), borderRadius: ms(12) },
  statusText: { fontSize: ms(10.5), fontFamily: fonts.poppins.bold, letterSpacing: 0.4 },
  statusTitle: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, marginTop: ms(10) },
  statusBody: { fontSize: ms(11.5), lineHeight: ms(17), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(4) },
  reasonBox: { backgroundColor: 'rgba(255,59,48,0.06)', borderRadius: ms(12), padding: ms(12), marginTop: ms(12) },
  reasonLabel: { fontSize: ms(10.5), fontFamily: fonts.poppins.bold, color: foodColors.error, letterSpacing: 0.4 },
  reasonText: { fontSize: ms(12.5), lineHeight: ms(18), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, marginTop: ms(2) },
  inlineBtn: { flexDirection: 'row', alignItems: 'center', gap: ms(6), marginTop: ms(12), alignSelf: 'flex-start' },
  inlineBtnText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },

  sectionLabel: { fontSize: ms(10.5), fontFamily: fonts.poppins.bold, color: foodColors.textMuted, letterSpacing: 0.8, marginTop: ms(16), marginBottom: ms(8) },
  infoCard: { backgroundColor: foodColors.surface, borderRadius: ms(16), borderWidth: 1, borderColor: foodColors.border, paddingHorizontal: ms(14) },
  infoRow: { paddingVertical: ms(12), borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)' },
  infoLabel: { fontSize: ms(11), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted },
  infoValue: { fontSize: ms(13.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary, marginTop: ms(2) },
  hoursList: { marginTop: ms(6), gap: ms(4) },
  hoursRow: { flexDirection: 'row', justifyContent: 'space-between' },
  hoursDay: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary, width: ms(44) },
  hoursValue: { flex: 1, textAlign: 'right', fontSize: ms(12.5), fontFamily: fonts.poppins.regular, color: foodColors.textPrimary },
  hoursClosed: { color: foodColors.textMuted },

  primaryBtn: { backgroundColor: foodColors.primary, paddingVertical: ms(15), borderRadius: ms(26), alignItems: 'center', marginTop: ms(24) },
  primaryBtnText: { fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },
  textBtn: { alignItems: 'center', paddingVertical: ms(14) },
  textBtnText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  secondaryBtn: { flexDirection: 'row', gap: ms(8), justifyContent: 'center', alignItems: 'center', paddingVertical: ms(14), borderRadius: ms(26), marginTop: ms(20), borderWidth: 1, borderColor: foodColors.border, backgroundColor: foodColors.surface },
  secondaryBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  dangerBtn: { flexDirection: 'row', gap: ms(6), justifyContent: 'center', alignItems: 'center', paddingVertical: ms(14), marginTop: ms(8) },
  dangerBtnText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.error },
  btnDisabled: { opacity: 0.6 },

  coverPicker: {
    borderRadius: ms(14), overflow: 'hidden', backgroundColor: foodColors.surface,
    borderWidth: 1, borderColor: foodColors.border, borderStyle: 'dashed',
  },
  coverImage: { width: '100%', aspectRatio: 16 / 9, borderRadius: ms(14), backgroundColor: foodColors.surface },
  coverEmpty: { width: '100%', aspectRatio: 16 / 9, alignItems: 'center', justifyContent: 'center', gap: ms(6), paddingHorizontal: ms(16) },
  coverEmptyText: { fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  coverEmptyHint: { fontSize: ms(11.5), fontFamily: fonts.poppins.regular, color: foodColors.textMuted, textAlign: 'center' },
  coverActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: ms(18), marginTop: ms(8) },
  coverActionText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  coverView: { marginBottom: ms(4) },

  logoRow: { flexDirection: 'row', alignItems: 'center', gap: ms(14) },
  logoPicker: {
    width: ms(72), height: ms(72), borderRadius: ms(36), overflow: 'hidden',
    backgroundColor: foodColors.surface, borderWidth: 1, borderColor: foodColors.border, borderStyle: 'dashed',
    alignItems: 'center', justifyContent: 'center',
  },
  logoImage: { width: ms(72), height: ms(72), borderRadius: ms(36) },
  logoView: { width: ms(52), height: ms(52), borderRadius: ms(26), marginTop: ms(6) },
  logoTextCol: { flex: 1 },
  logoActionRow: { flexDirection: 'row', gap: ms(18), marginTop: ms(4) },

  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: ms(8) },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: ms(4),
    paddingHorizontal: ms(12), paddingVertical: ms(8), borderRadius: ms(18),
    backgroundColor: foodColors.surface, borderWidth: 1, borderColor: foodColors.border,
  },
  chipOn: { backgroundColor: foodColors.primary, borderColor: foodColors.primary },
  chipDisabled: { opacity: 0.4 },
  chipText: { fontSize: ms(12.5), fontFamily: fonts.poppins.medium ?? fonts.poppins.regular, color: foodColors.textPrimary },
  chipTextOn: { color: '#fff' },

  segment: { flexDirection: 'row', gap: ms(8) },
  segmentItem: {
    flex: 1, alignItems: 'center', paddingVertical: ms(10), borderRadius: ms(12),
    backgroundColor: foodColors.surface, borderWidth: 1, borderColor: foodColors.border,
  },
  segmentItemOn: { backgroundColor: foodColors.primary, borderColor: foodColors.primary },
  segmentValue: { fontSize: ms(15), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  segmentLabel: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },
  segmentTextOn: { color: '#fff' },
});
