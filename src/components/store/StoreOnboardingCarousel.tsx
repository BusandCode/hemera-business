import { useEffect, useRef, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity,
  type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import { Feather } from '@expo/vector-icons';

import { foodColors } from '../../constants/foodColors';
import { fonts } from '../../constants/typography';
import { ms } from '../../utils/responsive';

const SLIDES = [
  {
    icon: 'check-circle' as const,
    title: 'Your store is approved',
    text: 'Hemera reviewed your store. Customers in your area can now find it on E-Chop.',
  },
  {
    icon: 'grid' as const,
    title: 'List your products',
    text: 'Add dishes with a photo, price and category. Only products marked In stock are shown to customers.',
  },
  {
    icon: 'shopping-bag' as const,
    title: 'Manage your orders',
    text: 'New orders appear in the Orders tab. Move each one from accepted to delivered as you go.',
  },
];

const INTERVAL_MS = 4000;
const RESUME_AFTER_MS = 6000;

type Props = { onAddProducts: () => void; onDismiss: () => void };

/** Three auto-advancing slides, shown once after the store is approved. */
export function StoreOnboardingCarousel({ onAddProducts, onDismiss }: Props) {
  const scrollRef = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-advance
  useEffect(() => {
    if (!width || paused) return;
    const id = setInterval(() => {
      setIndex((i) => {
        const next = (i + 1) % SLIDES.length;
        scrollRef.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, INTERVAL_MS);
    return () => clearInterval(id);
  }, [width, paused]);

  useEffect(() => () => { if (resumeTimer.current) clearTimeout(resumeTimer.current); }, []);

  const pause = () => {
    setPaused(true);
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
  };
  const resumeLater = () => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => setPaused(false), RESUME_AFTER_MS);
  };

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
    resumeLater();
  };
  const goTo = (i: number) => {
    pause();
    setIndex(i);
    scrollRef.current?.scrollTo({ x: i * width, animated: true });
    resumeLater();
  };

  return (
    <View style={styles.card}>
      <View style={styles.glow} />
      <View onLayout={onLayout}>
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScrollBeginDrag={pause}
          onMomentumScrollEnd={onMomentumEnd}
          scrollEventThrottle={16}
        >
          {SLIDES.map((s) => (
            <View key={s.title} style={[styles.slide, { width: width || 1 }]}>
              <View style={styles.iconWrap}>
                <Feather name={s.icon} size={ms(20)} color="#fff" />
              </View>
              <Text style={styles.title}>{s.title}</Text>
              <Text style={styles.text}>{s.text}</Text>
            </View>
          ))}
        </ScrollView>
      </View>

      <View style={styles.dots}>
        {SLIDES.map((s, i) => (
          <TouchableOpacity key={s.title} onPress={() => goTo(i)} hitSlop={8}>
            <View style={[styles.dot, i === index && styles.dotOn]} />
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.actions}>
        <TouchableOpacity style={styles.primary} onPress={onAddProducts} activeOpacity={0.9}>
          <Text style={styles.primaryText}>Add products</Text>
          <Feather name="arrow-right" size={ms(15)} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onDismiss}>
          <Text style={styles.secondaryText}>Got it</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: foodColors.primaryDark, borderRadius: ms(24), paddingVertical: ms(20), marginBottom: ms(12), overflow: 'hidden' },
  glow: { position: 'absolute', top: -ms(70), right: -ms(50), width: ms(200), height: ms(200), borderRadius: ms(100), backgroundColor: 'rgba(226,58,46,0.35)' },
  slide: { paddingHorizontal: ms(20) },
  iconWrap: { width: ms(42), height: ms(42), borderRadius: ms(14), backgroundColor: foodColors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: ms(12) },
  title: { fontSize: ms(16), lineHeight: ms(22), fontFamily: fonts.poppins.bold, color: '#fff' },
  text: { fontSize: ms(11.5), lineHeight: ms(17), fontFamily: fonts.poppins.regular, color: 'rgba(255,255,255,0.75)', marginTop: ms(4), minHeight: ms(51) },
  dots: { flexDirection: 'row', gap: ms(6), paddingHorizontal: ms(20), marginTop: ms(12) },
  dot: { width: ms(6), height: ms(6), borderRadius: ms(3), backgroundColor: 'rgba(255,255,255,0.3)' },
  dotOn: { width: ms(18), backgroundColor: '#fff' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: ms(10), paddingHorizontal: ms(20), marginTop: ms(16) },
  primary: { flex: 1, height: ms(44), borderRadius: ms(14), backgroundColor: foodColors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(8) },
  primaryText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },
  secondary: { height: ms(44), paddingHorizontal: ms(16), borderRadius: ms(14), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  secondaryText: { fontSize: ms(12.5), fontFamily: fonts.poppins.semiBold, color: '#fff' },
});
