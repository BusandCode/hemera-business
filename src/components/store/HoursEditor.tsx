import { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, LayoutAnimation, Platform, UIManager } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { foodColors } from '../../constants/foodColors';
import { fonts } from '../../constants/typography';
import { ms } from '../../utils/responsive';
import {
  DAYS, formatDayHours, formatTime, isOvernight,
  type DayKey, type WeeklySchedule,
} from '../../lib/store';
import { TimePickerSheet } from './TimePickerSheet';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Props = {
  value: WeeklySchedule;
  onChange: (next: WeeklySchedule) => void;
  errors?: Partial<Record<DayKey | 'all', string>>;
};

/** One expandable row per weekday: Open/Closed, then opening and closing times. */
export function HoursEditor({ value, onChange, errors = {} }: Props) {
  const [expanded, setExpanded] = useState<DayKey | null>(null);
  const [picker, setPicker] = useState<{ day: DayKey; field: 'from' | 'to' } | null>(null);

  const toggle = (day: DayKey) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((cur) => (cur === day ? null : day));
  };

  const setDay = (day: DayKey, patch: Partial<WeeklySchedule[DayKey]>) =>
    onChange({ ...value, [day]: { ...value[day], ...patch } });

  const copyToOpenDays = (day: DayKey) => {
    const src = value[day];
    const next = { ...value };
    for (const d of DAYS) if (next[d.key].open) next[d.key] = { ...next[d.key], from: src.from, to: src.to };
    onChange(next);
  };

  const pickerDay = picker ? DAYS.find((d) => d.key === picker.day)! : null;

  return (
    <View style={styles.card}>
      {DAYS.map((d, i) => {
        const h = value[d.key];
        const isOpen = expanded === d.key;
        const err = errors[d.key];
        return (
          <View key={d.key} style={[styles.dayWrap, i > 0 && styles.divider]}>
            <TouchableOpacity style={styles.dayRow} onPress={() => toggle(d.key)} activeOpacity={0.7}>
              <Text style={styles.dayLabel}>{d.label}</Text>
              <Text style={[styles.daySummary, !h.open && styles.closedText, !!err && styles.errorText]} numberOfLines={1}>
                {formatDayHours(h)}
              </Text>
              <Feather name={isOpen ? 'chevron-up' : 'chevron-down'} size={ms(16)} color={foodColors.textMuted} />
            </TouchableOpacity>

            {isOpen && (
              <View style={styles.body}>
                <View style={styles.segment}>
                  {[true, false].map((open) => (
                    <TouchableOpacity
                      key={String(open)}
                      style={[styles.segBtn, h.open === open && styles.segBtnOn]}
                      onPress={() => setDay(d.key, { open })}
                    >
                      <Text style={[styles.segText, h.open === open && styles.segTextOn]}>{open ? 'Open' : 'Closed'}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {h.open && (
                  <>
                    <View style={styles.timesRow}>
                      <TimeField label="Opens" value={formatTime(h.from)} onPress={() => setPicker({ day: d.key, field: 'from' })} />
                      <Feather name="arrow-right" size={ms(14)} color={foodColors.textMuted} style={styles.arrow} />
                      <TimeField label="Closes" value={formatTime(h.to)} onPress={() => setPicker({ day: d.key, field: 'to' })} />
                    </View>
                    {isOvernight(h) && !err && (
                      <Text style={styles.note}>Closes after midnight (next day).</Text>
                    )}
                    <TouchableOpacity onPress={() => copyToOpenDays(d.key)} style={styles.copyBtn}>
                      <Feather name="copy" size={ms(12)} color={foodColors.primary} />
                      <Text style={styles.copyText}>Use these hours for all open days</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )}
            {!!err && <Text style={styles.errorLine}>{err}</Text>}
          </View>
        );
      })}
      {!!errors.all && <Text style={[styles.errorLine, styles.errorAll]}>{errors.all}</Text>}

      <TimePickerSheet
        visible={!!picker}
        title={picker && pickerDay ? `${pickerDay.label} · ${picker.field === 'from' ? 'Opening time' : 'Closing time'}` : ''}
        value={picker ? value[picker.day][picker.field] : '08:00'}
        onClose={() => setPicker(null)}
        onSave={(t) => {
          if (picker) setDay(picker.day, { [picker.field]: t } as any);
          setPicker(null);
        }}
      />
    </View>
  );
}

function TimeField({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.timeField} onPress={onPress} activeOpacity={0.8}>
      <Text style={styles.timeLabel}>{label}</Text>
      <View style={styles.timeValueRow}>
        <Feather name="clock" size={ms(13)} color={foodColors.textMuted} />
        <Text style={styles.timeValue}>{value}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: foodColors.surface, borderRadius: ms(14), borderWidth: 1, borderColor: foodColors.border, overflow: 'hidden' },
  dayWrap: { paddingHorizontal: ms(14) },
  divider: { borderTopWidth: 1, borderTopColor: 'rgba(0,0,0,0.05)' },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: ms(10), paddingVertical: ms(13) },
  dayLabel: { width: ms(92), fontSize: ms(13), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  daySummary: { flex: 1, fontSize: ms(12), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, textAlign: 'right' },
  closedText: { color: foodColors.textMuted },
  errorText: { color: foodColors.error },
  body: { paddingBottom: ms(14) },
  segment: { flexDirection: 'row', backgroundColor: foodColors.background, borderRadius: ms(12), padding: ms(3) },
  segBtn: { flex: 1, paddingVertical: ms(8), borderRadius: ms(10), alignItems: 'center' },
  segBtnOn: { backgroundColor: foodColors.primary },
  segText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textSecondary },
  segTextOn: { color: '#fff' },
  timesRow: { flexDirection: 'row', alignItems: 'center', marginTop: ms(12) },
  arrow: { marginHorizontal: ms(8), marginTop: ms(16) },
  timeField: { flex: 1, backgroundColor: foodColors.background, borderRadius: ms(12), paddingHorizontal: ms(12), paddingVertical: ms(9), borderWidth: 1, borderColor: foodColors.border },
  timeLabel: { fontSize: ms(10.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textMuted },
  timeValueRow: { flexDirection: 'row', alignItems: 'center', gap: ms(6), marginTop: ms(2) },
  timeValue: { fontSize: ms(14), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  note: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.badgeBlue, marginTop: ms(8) },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: ms(6), marginTop: ms(10), alignSelf: 'flex-start' },
  copyText: { fontSize: ms(11.5), fontFamily: fonts.poppins.semiBold, color: foodColors.primary },
  errorLine: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.error, paddingBottom: ms(10) },
  errorAll: { paddingHorizontal: ms(14), paddingTop: ms(10) },
});
