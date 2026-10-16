import { useEffect, useRef } from 'react';
import {
  Modal, View, Text, StyleSheet, TouchableOpacity, Animated,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { foodColors } from '../constants/foodColors';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';

export type VendorDialogTone = 'error' | 'success' | 'info' | 'confirm';

export type VendorDialogConfig = {
  tone: VendorDialogTone;
  title?: string;
  message?: string;
  hideIcon?: boolean;
  primaryLabel?: string;
  onPrimary?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
};

const TONES: Record<VendorDialogTone, {
  icon: keyof typeof Feather.glyphMap;
  bg: string;
  accent: string;
}> = {
  error:   { icon: 'alert-triangle', bg: 'rgba(226,58,46,0.10)', accent: foodColors.primary },
  success: { icon: 'check',          bg: 'rgba(52,199,89,0.12)', accent: foodColors.success },
  info:    { icon: 'info',           bg: 'rgba(37,93,222,0.10)', accent: foodColors.badgeBlue },
  confirm: { icon: 'help-circle',    bg: 'rgba(226,58,46,0.10)', accent: foodColors.primary },
};

export function VendorDialog({
  visible, config, onClose,
}: {
  visible: boolean;
  config: VendorDialogConfig | null;
  onClose: () => void;
}) {
  const tone = config?.tone ?? 'error';
  const t = TONES[tone];
  const scale = useRef(new Animated.Value(0.9)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  const showIcon = !config?.hideIcon;
  const hasTitle = !!config?.title;
  // When there's no icon and no title, the message is the headline.
  const messageOnly = !showIcon && !hasTitle;

  useEffect(() => {
    if (!visible) return;
    scale.setValue(0.9);
    opacity.setValue(0);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 8, tension: 100, useNativeDriver: true }),
    ]).start();
  }, [visible]);

  const handlePrimary = () => {
    const fn = config?.onPrimary;
    onClose();
    fn?.();
  };

  const handleSecondary = () => {
    const fn = config?.onSecondary;
    onClose();
    fn?.();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={handleSecondary}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={handleSecondary} />

        <Animated.View style={[styles.card, { opacity, transform: [{ scale }] }]}>
          {showIcon && (
            <View style={[styles.iconRing, { backgroundColor: t.bg }]}>
              <View style={[styles.iconCircle, { backgroundColor: t.accent }]}>
                <Feather name={t.icon} size={ms(24)} color="#fff" />
              </View>
            </View>
          )}

          {hasTitle && <Text style={styles.title}>{config?.title}</Text>}

          {!!config?.message && (
            <Text
              style={[
                styles.message,
                !hasTitle && styles.messageNoTitle,
                messageOnly && styles.messageProminent,
              ]}
            >
              {config.message}
            </Text>
          )}

          {tone === 'confirm' ? (
            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={[styles.button, styles.buttonGhost]}
                onPress={handleSecondary}
                activeOpacity={0.8}
              >
                <Text style={styles.buttonGhostText}>{config?.secondaryLabel ?? 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, { backgroundColor: t.accent }]}
                onPress={handlePrimary}
                activeOpacity={0.85}
              >
                <Text style={styles.buttonText}>{config?.primaryLabel ?? 'Confirm'}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.button, styles.buttonSingle, { backgroundColor: t.accent }]}
              onPress={handlePrimary}
              activeOpacity={0.85}
            >
              <Text style={styles.buttonText}>{config?.primaryLabel ?? 'OK'}</Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(10,16,32,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: ms(28),
  },
  card: {
    width: '100%',
    maxWidth: ms(340),
    backgroundColor: foodColors.surface,
    borderRadius: ms(24),
    paddingHorizontal: ms(24),
    paddingTop: ms(28),
    paddingBottom: ms(20),
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  iconRing: {
    width: ms(80),
    height: ms(80),
    borderRadius: ms(40),
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: ms(16),
  },
  iconCircle: {
    width: ms(54),
    height: ms(54),
    borderRadius: ms(27),
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: ms(18),
    fontFamily: fonts.poppins.bold,
    color: foodColors.textPrimary,
    textAlign: 'center',
  },
  message: {
    fontSize: ms(13),
    lineHeight: ms(20),
    fontFamily: fonts.poppins.regular,
    color: foodColors.textSecondary,
    textAlign: 'center',
    marginTop: ms(8),
  },
  messageNoTitle: {
    marginTop: 0,
  },
  messageProminent: {
    fontSize: ms(15),
    lineHeight: ms(22),
    fontFamily: fonts.poppins.semiBold,
    color: foodColors.textPrimary,
    paddingHorizontal: ms(4),
  },
  buttonRow: {
    flexDirection: 'row',
    gap: ms(10),
    alignSelf: 'stretch',
    marginTop: ms(22),
  },
  button: {
    flex: 1,
    height: ms(50),
    borderRadius: ms(25),
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonSingle: {
    flex: 0,
    alignSelf: 'stretch',
    marginTop: ms(22),
  },
  buttonGhost: {
    backgroundColor: foodColors.background,
  },
  buttonText: {
    fontSize: ms(14),
    fontFamily: fonts.poppins.bold,
    color: '#fff',
  },
  buttonGhostText: {
    fontSize: ms(14),
    fontFamily: fonts.poppins.semiBold,
    color: foodColors.textSecondary,
  },
});