// src/components/SplashScreenView.tsx
// The Hemera Business opening screen: logo, "BUSINESS" and a small loading animation.
// SplashOverlay keeps it on top of the app for a few seconds when the app starts.
import { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing, Platform } from 'react-native';

const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' });

// When the app's code started running, so the 5 seconds count from launch, not from
// when the overlay first appears (fonts load first).
const APP_START = Date.now();

export function SplashScreenView() {
  const logoScale = useRef(new Animated.Value(0.85)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const dotAnims = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(logoOpacity, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.spring(logoScale, {
        toValue: 1,
        friction: 6,
        tension: 60,
        useNativeDriver: true,
      }),
      Animated.timing(taglineOpacity, {
        toValue: 1,
        duration: 600,
        delay: 300,
        useNativeDriver: true,
      }),
    ]).start();

    // Loading dots
    const loop = Animated.loop(
      Animated.stagger(
        150,
        dotAnims.map((anim) =>
          Animated.sequence([
            Animated.timing(anim, { toValue: 1, duration: 400, useNativeDriver: true }),
            Animated.timing(anim, { toValue: 0.3, duration: 400, useNativeDriver: true }),
          ])
        )
      )
    );
    loop.start();
    return () => loop.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.container}>
      <Animated.View style={{ opacity: logoOpacity, transform: [{ scale: logoScale }] }}>
        <Text style={styles.logo}>
          Hem<Text style={styles.logoAccent}>era</Text>
        </Text>
      </Animated.View>
      <Animated.Text style={[styles.tagline, { opacity: taglineOpacity }]}>BUSINESS</Animated.Text>

      <View style={styles.dotsRow}>
        {dotAnims.map((anim, i) => (
          <Animated.View key={i} style={[styles.dot, { opacity: anim }]} />
        ))}
      </View>
    </View>
  );
}

/**
 * Covers the app with the opening screen until `minMs` has passed since launch
 * (and `ready` is true), then fades out. Put it last inside the root view.
 */
export function SplashOverlay({ minMs = 5000, ready = true }: { minMs?: number; ready?: boolean }) {
  const [elapsed, setElapsed] = useState(() => Date.now() - APP_START >= minMs);
  const [hidden, setHidden] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (elapsed) return;
    const t = setTimeout(() => setElapsed(true), Math.max(0, minMs - (Date.now() - APP_START)));
    return () => clearTimeout(t);
  }, [elapsed, minMs]);

  useEffect(() => {
    if (!elapsed || !ready || hidden) return;
    Animated.timing(opacity, {
      toValue: 0,
      duration: 350,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    }).start(() => setHidden(true));
  }, [elapsed, ready, hidden, opacity]);

  if (hidden) return null;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.overlay, { opacity }]}>
      <SplashScreenView />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    zIndex: 1000,
    elevation: 1000,
  },
  container: {
    flex: 1,
    backgroundColor: '#0B1020',
    justifyContent: 'center',
    alignItems: 'center',
  },
  logo: {
    fontFamily: serif,
    fontWeight: '700',
    fontSize: 44,
    color: '#fff',
  },
  logoAccent: {
    color: '#E23A2E',
    fontStyle: 'italic',
  },
  tagline: {
    marginTop: 10,
    fontSize: 12,
    color: 'rgba(255,255,255,0.6)',
    letterSpacing: 4,
    textTransform: 'uppercase',
  },
  dotsRow: {
    position: 'absolute',
    bottom: 70,
    flexDirection: 'row',
    gap: 8,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#E23A2E',
  },
});
