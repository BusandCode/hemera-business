import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { foodColors } from '../../constants/foodColors';
import { fonts } from '../../constants/typography';
import { ms } from '../../utils/responsive';
import { formatTime } from '../../lib/store';

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1); // 1..12
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5); // 0..55
const ROW = ms(44);

type Props = {
  visible: boolean;
  title: string;
  value: string; // 'HH:MM' 24h
  onClose: () => void;
  onSave: (value: string) => void;
};

function split(v: string) {
  const h24 = Number(v.slice(0, 2));
  const m = Number(v.slice(3, 5));
  return { h12: h24 % 12 === 0 ? 12 : h24 % 12, m: Math.round(m / 5) * 5 % 60, pm: h24 >= 12 };
}

function join(h12: number, m: number, pm: boolean) {
  const h24 = (h12 % 12) + (pm ? 12 : 0);
  return `${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Hour / minute / AM-PM picker for a recurring weekly time (no calendar date). */
export function TimePickerSheet({ visible, title, value, onClose, onSave }: Props) {
  const insets = useSafeAreaInsets();
  const init = useMemo(() => split(value), [value]);
  const [h12, setH12] = useState(init.h12);
  const [m, setM] = useState(init.m);
  const [pm, setPm] = useState(init.pm);
  const hourRef = useRef<ScrollView>(null);
  const minRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (!visible) return;
    setH12(init.h12); setM(init.m); setPm(init.pm);
    // Bring the current values into view.
    const t = setTimeout(() => {
      hourRef.current?.scrollTo({ y: Math.max(0, (init.h12 - 2) * ROW), animated: false });
      minRef.current?.scrollTo({ y: Math.max(0, (init.m / 5 - 1) * ROW), animated: false });
    }, 50);
    return () => clearTimeout(t);
  }, [visible, init]);

  const preview = formatTime(join(h12, m, pm));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.root} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + ms(16) }]} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.preview}>{preview}</Text>

          <View style={styles.columns}>
            <ScrollView ref={hourRef} style={styles.col} showsVerticalScrollIndicator={false}>
              {HOURS.map((h) => (
                <TouchableOpacity key={h} style={[styles.cell, h === h12 && styles.cellOn]} onPress={() => setH12(h)}>
                  <Text style={[styles.cellText, h === h12 && styles.cellTextOn]}>{h}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <Text style={styles.colon}>:</Text>
            <ScrollView ref={minRef} style={styles.col} showsVerticalScrollIndicator={false}>
              {MINUTES.map((x) => (
                <TouchableOpacity key={x} style={[styles.cell, x === m && styles.cellOn]} onPress={() => setM(x)}>
                  <Text style={[styles.cellText, x === m && styles.cellTextOn]}>{String(x).padStart(2, '0')}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <View style={styles.ampm}>
              {[false, true].map((isPm) => (
                <TouchableOpacity key={String(isPm)} style={[styles.cell, styles.ampmCell, pm === isPm && styles.cellOn]} onPress={() => setPm(isPm)}>
                  <Text style={[styles.cellText, pm === isPm && styles.cellTextOn]}>{isPm ? 'PM' : 'AM'}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancel} onPress={onClose}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.save} onPress={() => onSave(join(h12, m, pm))}>
              <Text style={styles.saveText}>Set {preview}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: foodColors.surface, borderTopLeftRadius: ms(22), borderTopRightRadius: ms(22), paddingTop: ms(10), paddingHorizontal: ms(20) },
  handle: { alignSelf: 'center', width: ms(40), height: 4, borderRadius: ms(2), backgroundColor: foodColors.border, marginBottom: ms(10) },
  title: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary, textAlign: 'center' },
  preview: { fontSize: ms(26), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary, textAlign: 'center', marginTop: ms(2), marginBottom: ms(12) },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: ms(8), height: ROW * 4.5 },
  col: { flex: 1, borderRadius: ms(14), backgroundColor: foodColors.background },
  colon: { fontSize: ms(22), fontFamily: fonts.poppins.bold, color: foodColors.textMuted, alignSelf: 'center' },
  ampm: { flex: 1, gap: ms(8) },
  cell: { height: ROW, alignItems: 'center', justifyContent: 'center', borderRadius: ms(12) },
  ampmCell: { backgroundColor: foodColors.background },
  cellOn: { backgroundColor: foodColors.primary },
  cellText: { fontSize: ms(16), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  cellTextOn: { color: '#fff' },
  actions: { flexDirection: 'row', gap: ms(10), marginTop: ms(16) },
  cancel: { flex: 1, paddingVertical: ms(14), borderRadius: ms(24), alignItems: 'center', borderWidth: 1, borderColor: foodColors.border },
  cancelText: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  save: { flex: 2, paddingVertical: ms(14), borderRadius: ms(24), alignItems: 'center', backgroundColor: foodColors.primary },
  saveText: { fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: '#fff' },
});
