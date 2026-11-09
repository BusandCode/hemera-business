// Promotional cards for E-Chop partners (Services screen). Three slides that move by themselves
// every few seconds; swipe to move by hand. Each card opens the screen it talks about.
import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { foodColors } from '../constants/foodColors';
import { fonts } from '../constants/typography';
import { ms } from '../utils/responsive';

const BLUE = '#255DDE';
const RED = foodColors.primary;
const AUTO_MS = 4000;

type Slide = { key: string; tag: string; title: string; text: string; cta: string; href: string; icon: keyof typeof Feather.glyphMap; bg: string; accent: string };

const SLIDES: Slide[] = [
  { key: 'thrud', tag: 'NEW · THRUD', title: 'Show off your food', text: 'Add a 15-second video when you add or edit a meal. Customers near you watch, like and order it.',
    cta: 'Add a video', href: '/products', icon: 'film', bg: RED, accent: '#fff' },
  { key: 'menu', tag: 'GROW YOUR SALES', title: 'Great photos sell more', text: 'Keep your menu fresh: clear photos, the right prices and what’s in stock today.',
    cta: 'Update menu', href: '/products', icon: 'camera', bg: BLUE, accent: '#fff' },
  { key: 'reviews', tag: 'CUSTOMER LOVE', title: 'Reply to your reviews', text: 'Thank happy customers and answer concerns — good replies bring people back.',
    cta: 'See reviews', href: '/reviews', icon: 'star', bg: foodColors.primaryDark, accent: '#fff' },
];

export function PromoSlider() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const cardW = Math.min(width - ms(40), 600);
  const listRef = useRef<FlatList<Slide>>(null);
  const [index, setIndex] = useState(0);
  const touching = useRef(false);

  useEffect(() => {
    const t = setInterval(() => {
      if (touching.current) return;
      setIndex((i) => {
        const next = (i + 1) % SLIDES.length;
        listRef.current?.scrollToOffset({ offset: next * cardW, animated: true });
        return next;
      });
    }, AUTO_MS);
    return () => clearInterval(t);
  }, [cardW]);

  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    touching.current = false;
    setIndex(Math.max(0, Math.min(SLIDES.length - 1, Math.round(e.nativeEvent.contentOffset.x / cardW))));
  };

  return (
    <View style={{ width: cardW, alignSelf: 'center' }}>
      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(s) => s.key}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: cardW, offset: cardW * i, index: i })}
        onScrollBeginDrag={() => { touching.current = true; }}
        onMomentumScrollEnd={onEnd}
        renderItem={({ item: s }) => (
          <TouchableOpacity activeOpacity={0.9} onPress={() => router.push(s.href as any)} style={[styles.card, { width: cardW, backgroundColor: s.bg }]}>
            <View style={styles.circleBig} />
            <View style={styles.circleSmall} />
            <View style={{ flex: 1, paddingRight: ms(64) }}>
              <Text style={styles.tag}>{s.tag}</Text>
              <Text style={styles.title} numberOfLines={1}>{s.title}</Text>
              <Text style={styles.text} numberOfLines={3}>{s.text}</Text>
              <View style={styles.cta}>
                <Text style={[styles.ctaText, { color: s.bg }]}>{s.cta}</Text>
                <Feather name="arrow-right" size={ms(13)} color={s.bg} />
              </View>
            </View>
            <View style={styles.iconWrap}><Feather name={s.icon} size={ms(26)} color={s.accent} /></View>
          </TouchableOpacity>
        )}
      />
      <View style={styles.dots}>
        {SLIDES.map((s, i) => <View key={s.key} style={[styles.dot, i === index && styles.dotOn]} />)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: ms(18), padding: ms(16), minHeight: ms(150), overflow: 'hidden', flexDirection: 'row' },
  circleBig: { position: 'absolute', right: -ms(40), top: -ms(40), width: ms(150), height: ms(150), borderRadius: ms(75), backgroundColor: 'rgba(255,255,255,0.10)' },
  circleSmall: { position: 'absolute', right: ms(30), bottom: -ms(30), width: ms(80), height: ms(80), borderRadius: ms(40), backgroundColor: 'rgba(255,255,255,0.08)' },
  tag: { fontFamily: fonts.poppins.bold, fontSize: ms(10), letterSpacing: 0.8, color: 'rgba(255,255,255,0.8)' },
  title: { fontFamily: fonts.poppins.bold, fontSize: ms(17), color: '#fff', marginTop: ms(4) },
  text: { fontFamily: fonts.poppins.regular, fontSize: ms(12), color: 'rgba(255,255,255,0.92)', marginTop: ms(4), lineHeight: ms(17) },
  cta: { flexDirection: 'row', alignItems: 'center', gap: ms(5), alignSelf: 'flex-start', backgroundColor: '#fff', borderRadius: ms(16), paddingHorizontal: ms(12), paddingVertical: ms(6), marginTop: ms(10) },
  ctaText: { fontFamily: fonts.poppins.semiBold, fontSize: ms(12) },
  iconWrap: { position: 'absolute', right: ms(16), top: ms(16), width: ms(52), height: ms(52), borderRadius: ms(26), backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: ms(6), marginTop: ms(10) },
  dot: { width: ms(6), height: ms(6), borderRadius: ms(3), backgroundColor: foodColors.border },
  dotOn: { width: ms(18), backgroundColor: RED },
});
