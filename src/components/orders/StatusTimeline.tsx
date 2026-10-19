import { View, Text, StyleSheet } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { foodColors } from '../../constants/foodColors';
import { fonts } from '../../constants/typography';
import { ms } from '../../utils/responsive';
import { flowFor, metaFor, type VendorStage } from './statusFlow';

/** Steps for this order: E-Chop (food) and E-Wash (laundry) have different steps. */
export function StatusTimeline({
  currentStage,
  orderType,
}: {
  currentStage: VendorStage;
  orderType?: string | null;
}) {
  const flow = flowFor(orderType);
  const cancelled = currentStage === 'cancelled';
  const currentIndex = cancelled ? -1 : flow.indexOf(currentStage);

  return (
    <View style={styles.wrap}>
      {flow.map((stage, index) => {
        const reached = currentIndex >= index;
        const isCurrent = currentIndex === index;
        const isLast = index === flow.length - 1;
        const meta = metaFor(stage, orderType);
        return (
          <View key={stage} style={styles.row}>
            <View style={styles.rail}>
              <View
                style={[
                  styles.circle,
                  reached && styles.circleReached,
                  isCurrent && styles.circleCurrent,
                ]}
              >
                {meta.library === 'mci' ? (
                  <MaterialCommunityIcons
                    name={meta.icon as any}
                    size={ms(15)}
                    color={reached ? '#fff' : foodColors.textMuted}
                  />
                ) : (
                  <Feather
                    name={meta.icon as any}
                    size={ms(15)}
                    color={reached ? '#fff' : foodColors.textMuted}
                  />
                )}
              </View>
              {!isLast && (
                <View
                  style={[
                    styles.line,
                    currentIndex > index && styles.lineReached,
                  ]}
                />
              )}
            </View>

            <View style={[styles.body, !isLast && styles.bodySpacing]}>
              <Text style={[styles.title, reached && styles.titleReached]}>
                {meta.label}
              </Text>
              <Text style={styles.desc}>{meta.description}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: ms(4) },
  row: { flexDirection: 'row', gap: ms(12) },
  rail: { width: ms(30), alignItems: 'center' },
  circle: {
    width: ms(30),
    height: ms(30),
    borderRadius: ms(15),
    borderWidth: 1.5,
    borderColor: foodColors.border,
    backgroundColor: foodColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleReached: {
    backgroundColor: foodColors.primary,
    borderColor: foodColors.primary,
  },
  circleCurrent: {
    shadowColor: foodColors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  line: { width: 2, flex: 1, backgroundColor: foodColors.border, marginTop: ms(2) },
  lineReached: { backgroundColor: foodColors.primary },
  body: { flex: 1, paddingTop: ms(4) },
  bodySpacing: { paddingBottom: ms(20) },
  title: {
    fontSize: ms(13.5),
    fontFamily: fonts.poppins.semiBold,
    color: foodColors.textMuted,
  },
  titleReached: { color: foodColors.textPrimary },
  desc: {
    fontSize: ms(11.5),
    fontFamily: fonts.poppins.regular,
    color: foodColors.textSecondary,
    marginTop: ms(2),
    lineHeight: ms(16),
  },
});
